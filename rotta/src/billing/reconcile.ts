import type { PaymentStatus, PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import { audit } from '../services/audit.js';
import { clientFor, loadPaymentSettings } from './config.js';
import { addMonths } from './quote.js';
import { getDispute, getOrder, RevolutError } from './revolut.js';

/**
 * Сверката (SPEC инв. 66): кое е вярно решава поръчката в Revolut, не известието и не връщането от страницата.
 * Платено = `completed` + точно нашата сума + EUR + нашият reference; иначе нищо не се дава. Периодът се дава с
 * условен запис под заключен ред на фирмата — двоен webhook, сверката и връщането дават един период.
 */

export interface BillingDeps {
  db: PrismaClient;
  config: AppConfig;
  logger?: Logger;
}

const DAY = 86_400_000;

async function grant(deps: BillingDeps, paymentId: string, now: Date): Promise<PaymentStatus> {
  return deps.db.$transaction(async (tx) => {
    const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (p.status !== 'PENDING') return p.status;
    if (!p.companyId) {
      await tx.payment.update({
        where: { id: p.id },
        data: { status: 'TO_REVIEW', reviewReason: 'NO_COMPANY' },
      });
      return 'TO_REVIEW';
    }
    await tx.$executeRaw`SELECT 1 FROM "Company" WHERE "id" = ${p.companyId}::uuid FOR UPDATE`;
    const c = await tx.company.findUniqueOrThrow({
      where: { id: p.companyId },
      select: { trialUntil: true, paidUntil: true, closureScheduledFor: true },
    });
    if (c.closureScheduledFor) {
      await tx.payment.update({
        where: { id: p.id },
        data: { status: 'TO_REVIEW', reviewReason: 'CLOSING' },
      });
      return 'TO_REVIEW';
    }
    const from = [c.trialUntil, c.paidUntil, now]
      .filter((d): d is Date => d !== null)
      .reduce((a, b) => (a > b ? a : b));
    const to = addMonths(from, p.months);
    const done = await tx.payment.updateMany({
      where: { id: p.id, status: 'PENDING' },
      data: { status: 'COMPLETED', completedAt: now, periodFrom: from, periodTo: to },
    });
    if (done.count !== 1) return 'COMPLETED';
    await tx.company.update({
      where: { id: p.companyId },
      data: { paidUntil: to, maxDrivers: p.maxDrivers },
    });
    await audit(tx, {
      companyId: p.companyId,
      action: 'billing.payment.completed',
      entity: 'Payment',
      entityId: p.id,
      actorUserId: p.createdById,
      meta: { months: p.months, maxDrivers: p.maxDrivers, totalCents: p.totalCents },
    });
    return 'COMPLETED';
  });
}

const mark = (
  deps: BillingDeps,
  id: string,
  status: PaymentStatus,
  reviewReason: string | null = null,
) =>
  deps.db.payment.updateMany({ where: { id, status: 'PENDING' }, data: { status, reviewReason } });

/** Една сверка; грешка на мрежата се хвърля — webhook-ът отговаря 409, сверката опитва пак. */
export async function reconcile(
  deps: BillingDeps,
  paymentId: string,
  now = new Date(),
): Promise<PaymentStatus | null> {
  const p = await deps.db.payment.findUnique({ where: { id: paymentId } });
  if (!p) return null;
  if (p.status !== 'PENDING' || !p.revolutOrderId) return p.status;
  const client = clientFor(
    deps.config,
    await loadPaymentSettings(deps.db, deps.config),
    p.environment,
  );
  if (!client) return p.status;
  const order = await getOrder(client, p.revolutOrderId);
  if (order.state === 'completed') {
    const exact =
      order.amount === p.totalCents &&
      order.currency === 'EUR' &&
      order.merchant_order_data?.reference === p.id;
    if (!exact) {
      await mark(deps, p.id, 'TO_REVIEW', 'ORDER_MISMATCH');
      deps.logger?.error({ paymentId: p.id }, 'revolut: платената поръчка не е точно нашата');
      return 'TO_REVIEW';
    }
    return grant(deps, p.id, now);
  }
  if (order.state === 'failed') await mark(deps, p.id, 'FAILED');
  if (order.state === 'cancelled') await mark(deps, p.id, 'CANCELLED');
  return (await deps.db.payment.findUniqueOrThrow({ where: { id: p.id } })).status;
}

/**
 * Worker-ът: висящите от последните 7 дни (изгубен webhook, човек, който не се е върнал); по-старите — изтекли
 * само ако Revolut каже „неплатена“; непрочетени 30 дни — за мастъра.
 */
export async function reconcilePending(deps: BillingDeps, now = new Date()): Promise<number> {
  const recent = await deps.db.payment.findMany({
    where: {
      status: 'PENDING',
      revolutOrderId: { not: null },
      createdAt: {
        gte: new Date(now.getTime() - 7 * DAY),
        lt: new Date(now.getTime() - 2 * 60_000),
      },
    },
    orderBy: { createdAt: 'asc' },
    take: 50,
    select: { id: true },
  });
  for (const r of recent) await reconcile(deps, r.id, now).catch(() => null);
  const old = await deps.db.payment.findMany({
    where: { status: 'PENDING', createdAt: { lt: new Date(now.getTime() - 7 * DAY) } },
    orderBy: { createdAt: 'asc' },
    take: 50,
    select: { id: true, createdAt: true },
  });
  for (const o of old) {
    const status = await reconcile(deps, o.id, now).catch(() => 'UNREAD' as const);
    if (status === 'PENDING') await mark(deps, o.id, 'EXPIRED');
    else if (status === 'UNREAD' && o.createdAt.getTime() < now.getTime() - 30 * DAY) {
      await mark(deps, o.id, 'TO_REVIEW', 'UNREAD');
    }
  }
  return recent.length + old.length;
}

/** Спор: записва се със срока; нищо не се отнема — решава човек. Само в Production. */
export async function recordDispute(deps: BillingDeps, disputeId: string): Promise<void> {
  const s = await loadPaymentSettings(deps.db, deps.config);
  const client = s.environment === 'PRODUCTION' ? clientFor(deps.config, s) : null;
  if (!client) return;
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
}

export { RevolutError };
