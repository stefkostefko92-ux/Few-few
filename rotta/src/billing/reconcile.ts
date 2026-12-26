import type { PaymentStatus, PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import { audit } from '../services/audit.js';
import { clientFor, loadPaymentSettings } from './config.js';
import { addMonths } from './quote.js';
import { getDispute, getOrder, RevolutError, type RevolutOrder } from './revolut.js';

/**
 * Сверката (SPEC инв. 66): кое е вярно решава поръчката в Revolut, не известието и не връщането от страницата.
 * Платено = `completed` + точно нашата сума + EUR + нашият reference; иначе нищо не се дава. Периодът се дава с
 * условен запис под заключен ред на фирмата — двоен webhook, сверката и връщането дават един период. Състояние,
 * което не е прочетено в Revolut, никога не става „изтекло“.
 */

export interface BillingNotify {
  /** Периодът е даден — потвърждение до собственика. */
  paid?: (paymentId: string) => Promise<void>;
  /** Нов или променен спор — до мастъра, със срока. */
  dispute?: (disputeId: string) => Promise<void>;
}

export interface BillingDeps {
  db: PrismaClient;
  config: AppConfig;
  logger?: Logger;
  notify?: BillingNotify;
}

const DAY = 86_400_000;
const HOUR = 3_600_000;
/** Плащания, по които парите вече не могат да дойдат по нашия ред; платено след тях — за мастъра. */
const CLOSED = new Set<PaymentStatus>(['EXPIRED', 'FAILED', 'CANCELLED']);
const kind = (e: unknown) => (e instanceof Error ? e.name : typeof e);

async function grant(deps: BillingDeps, paymentId: string, now: Date): Promise<PaymentStatus> {
  const out = await deps.db.$transaction(async (tx) => {
    const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (p.status !== 'PENDING') return { status: p.status, granted: false };
    if (!p.companyId) {
      await tx.payment.update({
        where: { id: p.id },
        data: { status: 'TO_REVIEW', reviewReason: 'NO_COMPANY', completedAt: now },
      });
      return { status: 'TO_REVIEW' as const, granted: false };
    }
    await tx.$executeRaw`SELECT 1 FROM "Company" WHERE "id" = ${p.companyId}::uuid FOR UPDATE`;
    const c = await tx.company.findUniqueOrThrow({
      where: { id: p.companyId },
      select: { trialUntil: true, paidUntil: true, closureScheduledFor: true },
    });
    if (c.closureScheduledFor) {
      await tx.payment.update({
        where: { id: p.id },
        data: { status: 'TO_REVIEW', reviewReason: 'CLOSING', completedAt: now },
      });
      return { status: 'TO_REVIEW' as const, granted: false };
    }
    const from = [c.trialUntil, c.paidUntil, now]
      .filter((d): d is Date => d !== null)
      .reduce((a, b) => (a > b ? a : b));
    const to = addMonths(from, p.months);
    const done = await tx.payment.updateMany({
      where: { id: p.id, status: 'PENDING' },
      data: { status: 'COMPLETED', completedAt: now, periodFrom: from, periodTo: to },
    });
    if (done.count !== 1) return { status: 'COMPLETED' as const, granted: false };
    // Лимитът на шофьорите се чете от периода, който тече (cap.ts) — тук не се пипа.
    await tx.company.update({ where: { id: p.companyId }, data: { paidUntil: to } });
    await audit(tx, {
      companyId: p.companyId,
      action: 'billing.payment.completed',
      entity: 'Payment',
      entityId: p.id,
      actorUserId: p.createdById,
      meta: { months: p.months, maxDrivers: p.maxDrivers, totalCents: p.totalCents },
    });
    return { status: 'COMPLETED' as const, granted: true };
  });
  if (out.granted && deps.notify?.paid) {
    await deps.notify
      .paid(paymentId)
      .catch((e: unknown) =>
        deps.logger?.warn({ kind: kind(e), paymentId }, 'потвърждението за плащането не тръгна'),
      );
  }
  return out.status;
}

const mark = (
  deps: BillingDeps,
  id: string,
  from: PaymentStatus,
  status: PaymentStatus,
  reviewReason: string | null = null,
  paidAt: Date | null = null,
) =>
  deps.db.payment.updateMany({
    where: { id, status: from },
    // Парите са дошли (за проверка): моментът влиза в срока за фактурата (чл. 113, ал. 4 ЗДДС).
    data: { status, reviewReason, ...(paidAt ? { completedAt: paidAt } : {}) },
  });

/** Резултатът на една сверка: състоянието и какво каза Revolut (null — не е питан или не отговори). */
export interface Settled {
  status: PaymentStatus;
  order: RevolutOrder['state'] | null;
}

/**
 * Една сверка. `recheckClosed` — известие „платено“ за плащане, което вече е изтекло/отказано: поръчката се чете
 * пак и ако е платена, плащането отива при мастъра (`PAID_AFTER_CLOSE`), без автоматичен период. Грешка на
 * Revolut се хвърля — webhook-ът отговаря 409, сверката опитва пак.
 */
export async function settle(
  deps: BillingDeps,
  paymentId: string,
  now = new Date(),
  opts: { recheckClosed?: boolean } = {},
): Promise<Settled | null> {
  const p = await deps.db.payment.findUnique({ where: { id: paymentId } });
  if (!p) return null;
  const closed = CLOSED.has(p.status);
  if (!p.revolutOrderId || (p.status !== 'PENDING' && !(closed && opts.recheckClosed))) {
    return { status: p.status, order: null };
  }
  const client = clientFor(
    deps.config,
    await loadPaymentSettings(deps.db, deps.config),
    p.environment,
  );
  // Без ключ за средата на плащането поръчката не може да се прочете — състоянието остава, каквото е.
  if (!client) return { status: p.status, order: null };
  const order = await getOrder(client, p.revolutOrderId);
  if (order.state === 'completed') {
    if (closed) {
      await mark(deps, p.id, p.status, 'TO_REVIEW', 'PAID_AFTER_CLOSE', now);
      deps.logger?.error({ paymentId: p.id }, 'revolut: платено след затваряне — решава мастърът');
      return { status: 'TO_REVIEW', order: order.state };
    }
    const exact =
      order.amount === p.totalCents &&
      order.currency === 'EUR' &&
      order.merchant_order_data?.reference === p.id;
    if (!exact) {
      await mark(deps, p.id, 'PENDING', 'TO_REVIEW', 'ORDER_MISMATCH', now);
      deps.logger?.error({ paymentId: p.id }, 'revolut: платената поръчка не е точно нашата');
      return { status: 'TO_REVIEW', order: order.state };
    }
    return { status: await grant(deps, p.id, now), order: order.state };
  }
  if (!closed) {
    if (order.state === 'failed') await mark(deps, p.id, 'PENDING', 'FAILED');
    if (order.state === 'cancelled') await mark(deps, p.id, 'PENDING', 'CANCELLED');
  }
  const after = await deps.db.payment.findUniqueOrThrow({ where: { id: p.id } });
  return { status: after.status, order: order.state };
}

export async function reconcile(
  deps: BillingDeps,
  paymentId: string,
  now = new Date(),
  opts: { recheckClosed?: boolean } = {},
): Promise<PaymentStatus | null> {
  return (await settle(deps, paymentId, now, opts))?.status ?? null;
}

/**
 * Worker-ът: висящите плащания, които най-отдавна не са проверявани (`checkedAt`), до краен срок на такта.
 * - Поръчката изтича след 1 ч.: още `pending` след 2 ч. → изтекла (линкът вече не плаща).
 * - По-стари от 7 дни: изтекли само ако Revolut каже „неплатена“; непрочетени 30 дни → за мастъра.
 */
export async function reconcilePending(
  deps: BillingDeps,
  now = new Date(),
  opts: { budgetMs?: number } = {},
): Promise<number> {
  const deadline = Date.now() + (opts.budgetMs ?? 60_000);
  const rows = await deps.db.payment.findMany({
    where: {
      status: 'PENDING',
      revolutOrderId: { not: null },
      createdAt: { lt: new Date(now.getTime() - 2 * 60_000) },
    },
    orderBy: [{ checkedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }],
    take: 100,
    select: { id: true, createdAt: true },
  });
  let read = 0;
  for (const r of rows) {
    if (Date.now() > deadline) break;
    const s = await settle(deps, r.id, now).catch((e: unknown): Settled => {
      deps.logger?.warn(
        { kind: kind(e), paymentId: r.id },
        'revolut: сверката не прочете поръчката',
      );
      return { status: 'PENDING', order: null };
    });
    await deps.db.payment.update({ where: { id: r.id }, data: { checkedAt: now } });
    read += 1;
    if (s?.status !== 'PENDING') continue;
    const age = now.getTime() - r.createdAt.getTime();
    if (s.order === 'pending' && age > 2 * HOUR) {
      await mark(deps, r.id, 'PENDING', 'EXPIRED');
    } else if (s.order === null && age > 30 * DAY) {
      await mark(deps, r.id, 'PENDING', 'TO_REVIEW', 'UNREAD');
    }
  }
  return read;
}

/** Спор: записва се със срока и мастърът се известява; нищо не се отнема — решава човек. Само в Production. */
export async function recordDispute(deps: BillingDeps, disputeId: string): Promise<void> {
  const s = await loadPaymentSettings(deps.db, deps.config);
  const client = s.environment === 'PRODUCTION' ? clientFor(deps.config, s) : null;
  if (!client) {
    deps.logger?.warn('revolut: спор, но средата не е Production — провери в Revolut Business');
    return;
  }
  const d = await getDispute(client, disputeId);
  const payment = d.order_id
    ? await deps.db.payment.findUnique({
        where: { revolutOrderId: d.order_id },
        select: { id: true },
      })
    : null;
  const due = d.due_at ? new Date(d.due_at) : null;
  const data = {
    state: d.state,
    reason: d.reason ?? null,
    amountCents: d.amount ?? null,
    dueAt: due && !Number.isNaN(due.getTime()) ? due : null,
    paymentId: payment?.id ?? null,
  };
  await deps.db.dispute.upsert({
    where: { revolutDisputeId: d.id },
    create: { revolutDisputeId: d.id, ...data },
    update: data,
  });
  deps.logger?.warn({ disputeId: d.id, state: d.state }, 'revolut: спор — решава мастърът');
  if (deps.notify?.dispute) {
    await deps.notify
      .dispute(d.id)
      .catch((e: unknown) => deps.logger?.warn({ kind: kind(e) }, 'известието за спора не тръгна'));
  }
}

export { RevolutError };
