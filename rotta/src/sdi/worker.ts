import type { Prisma, PrismaClient, SdiAccount, SdiSubmission } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import {
  classifySend,
  nextCheckDelayMs,
  rejectedStatus,
  sdiErrors,
  sendRetryDelayMs,
  statusOfState,
  type SdiError,
} from '../domain/sdi.js';
import { audit } from '../services/audit.js';
import { clientOf } from './account.js';
import {
  SdiResponseError,
  findSendByFileName,
  getSend,
  listUpdates,
  sendInvoice,
  type SdiClient,
  type SendState,
} from './invoicetronic.js';

export { purgeSdiInbox, syncSdiInbox } from './inbox.js';

/**
 * Активният цикъл на SdI (SPEC инв. 106): взима дошлите опити със `SKIP LOCKED` и ги наема за 2 минути (паднал
 * работник → опитът тръгва пак със същия Idempotency-Key — Invoicetronic не го дублира 24 h). `QUEUED` се
 * праща, `SENT` се проверява. Само фирмите с включен модул и ключ. В лога — id на опита и видът, нищо друго.
 */

export interface SdiDeps {
  db: PrismaClient;
  config: AppConfig;
  logger: Logger;
}

const BATCH = 20;
const LEASE_MS = 2 * 60_000;

async function claim(db: PrismaClient, now: Date): Promise<string[]> {
  // Колоните са TIMESTAMP(3) в UTC: времето минава като ISO текст, без зависимост от зоната на сесията.
  const at = now.toISOString();
  const lease = new Date(now.getTime() + LEASE_MS).toISOString();
  const rows = await db.$queryRaw<{ id: string }[]>`
    UPDATE "SdiSubmission" SET "nextAttemptAt" = (${lease}::timestamptz AT TIME ZONE 'UTC')
    WHERE "id" IN (
      SELECT s."id" FROM "SdiSubmission" s
      WHERE s."status" IN ('QUEUED', 'SENT')
        AND s."nextAttemptAt" <= (${at}::timestamptz AT TIME ZONE 'UTC')
        AND EXISTS (SELECT 1 FROM "ModuleConsent" m WHERE m."companyId" = s."companyId" AND m."module" = 'SDI')
        AND EXISTS (SELECT 1 FROM "SdiAccount" a WHERE a."companyId" = s."companyId")
      ORDER BY s."nextAttemptAt"
      LIMIT ${BATCH}
      FOR UPDATE OF s SKIP LOCKED
    )
    RETURNING "id"`;
  return rows.map((r) => r.id);
}

const later = (now: Date, ms: number) => new Date(now.getTime() + ms);

/** Изход, различен от „приет“, се пише само ако опитът още чака (изключен модул или махнат ключ го спира). */
async function settleQueued(
  db: PrismaClient,
  id: string,
  data: Prisma.SdiSubmissionUpdateManyMutationInput,
): Promise<void> {
  await db.sdiSubmission.updateMany({ where: { id, status: 'QUEUED' }, data });
}

/** Приет от Invoicetronic — това е истината, дори модулът да е изключен междувременно. */
async function markSent(db: PrismaClient, sub: SdiSubmission, remoteId: number, now: Date) {
  await db.sdiSubmission.update({
    where: { id: sub.id },
    data: {
      status: 'SENT',
      remoteId,
      sentAt: now,
      tries: { increment: 1 },
      error: null,
      nextAttemptAt: later(now, nextCheckDelayMs(0) ?? 0),
    },
  });
}

async function send(deps: SdiDeps, sub: SdiSubmission, c: SdiClient, now: Date): Promise<void> {
  const raw = await sendInvoice(c, {
    idempotencyKey: sub.id,
    fileName: sub.fileName,
    xml: sub.xml,
  });
  const out =
    raw === 'network' ? classifySend('network', null) : classifySend(raw.status, raw.body);
  if (out.kind === 'sent') return markSent(deps.db, sub, out.remoteId, now);
  if (out.kind === 'invalid') {
    deps.logger.info({ submission: sub.id, error: 'INVALID' }, 'sdi: проверката отказа файла');
    return settleQueued(deps.db, sub.id, {
      status: 'INVALID',
      errors: out.errors as unknown as Prisma.InputJsonValue,
      tries: { increment: 1 },
      nextAttemptAt: null,
    });
  }
  if (out.kind === 'failed') {
    deps.logger.warn({ submission: sub.id, error: out.error }, 'sdi: изпращането не мина');
    return settleQueued(deps.db, sub.id, {
      status: 'FAILED',
      error: out.error,
      tries: { increment: 1 },
      nextAttemptAt: null,
    });
  }
  const tries = sub.tries + 1;
  const delay = sendRetryDelayMs(tries);
  deps.logger.warn({ submission: sub.id, error: out.error, tries }, 'sdi: нов опит');
  if (delay !== null) {
    return settleQueued(deps.db, sub.id, {
      tries,
      error: out.error,
      nextAttemptAt: later(now, delay),
    });
  }
  // Повторите са изчерпани (ключът за идемпотентност вече не важи): дали файлът все пак е стигнал.
  const found = await findSendByFileName(c, sub.fileName).catch(() => null);
  if (found) return markSent(deps.db, sub, found.id, now);
  return settleQueued(deps.db, sub.id, {
    status: 'FAILED',
    tries,
    error: out.error === 'CONFLICT' ? 'NAME_TAKEN' : 'UNREACHABLE',
    nextAttemptAt: null,
  });
}

const dateOr = (raw: string | null, fallback: Date): Date => {
  const d = raw ? new Date(raw) : null;
  return d && !Number.isNaN(d.getTime()) ? d : fallback;
};

/** Грешките на отказа — от последната промяна „Scartato“; без отговор — празно (кодът се вижда в Invoicetronic). */
async function rejectionErrors(c: SdiClient, remoteId: number): Promise<SdiError[]> {
  try {
    const updates = await listUpdates(c, remoteId);
    const hit = updates.find((u) => u.state === 'Scartato' && u.errors) ?? updates[0];
    return hit ? sdiErrors(hit.errors) : [];
  } catch {
    return [];
  }
}

async function poll(deps: SdiDeps, sub: SdiSubmission, c: SdiClient, now: Date): Promise<void> {
  if (sub.remoteId === null) return;
  let st: SendState;
  try {
    st = await getSend(c, sub.remoteId);
  } catch (e) {
    const status = e instanceof SdiResponseError ? e.status : 0;
    if (status === 401 || status === 403 || status === 404) {
      // Ключът е сменен с друг акаунт или е отнет: проверката спира, опитът остава „изпратен“.
      deps.logger.warn(
        { submission: sub.id, error: 'POLL_' + status },
        'sdi: резултатът не се чете',
      );
      await deps.db.sdiSubmission.update({
        where: { id: sub.id },
        data: { error: status === 404 ? 'NOT_FOUND' : 'KEY', nextAttemptAt: null },
      });
      return;
    }
    const delay = nextCheckDelayMs(now.getTime() - (sub.sentAt ?? now).getTime());
    await deps.db.sdiSubmission.update({
      where: { id: sub.id },
      data: { nextAttemptAt: delay === null ? null : later(now, delay) },
    });
    return;
  }
  const status = statusOfState(st.latest_state);
  if (status === 'SENT') {
    const delay = nextCheckDelayMs(now.getTime() - (sub.sentAt ?? now).getTime());
    await deps.db.sdiSubmission.update({
      where: { id: sub.id },
      data: {
        sdiState: st.latest_state,
        identifier: st.identifier,
        nextAttemptAt: delay === null ? null : later(now, delay),
      },
    });
    return;
  }
  const errors = status === 'REJECTED' ? await rejectionErrors(c, sub.remoteId) : null;
  const final = errors ? rejectedStatus(errors) : status;
  const outcomeAt = dateOr(st.last_update, now);
  await deps.db.$transaction(async (tx) => {
    await tx.sdiSubmission.update({
      where: { id: sub.id },
      data: {
        status: final,
        sdiState: st.latest_state,
        identifier: st.identifier,
        ...(errors ? { errors: errors as unknown as Prisma.InputJsonValue } : {}),
        outcomeAt,
        nextAttemptAt: null,
      },
    });
    // Издадена е (Provv. AdE 89757/2018, т. 4.4): датата от SdI, ако няма отметка (инв. 71 пуска само sentAt).
    if (final === 'DELIVERED' || final === 'NOT_DELIVERABLE') {
      await tx.invoice.updateMany({
        where: { id: sub.invoiceId, sentAt: null },
        data: { sentAt: outcomeAt },
      });
    }
    await audit(tx, {
      companyId: sub.companyId,
      action: 'sdi.outcome',
      entity: 'Invoice',
      entityId: sub.invoiceId,
      meta: { attempt: sub.attempt, status: final },
    });
  });
}

async function process(deps: SdiDeps, id: string, accounts: Map<string, SdiAccount>, now: Date) {
  const sub = await deps.db.sdiSubmission.findUnique({ where: { id } });
  if (!sub) return;
  let account = accounts.get(sub.companyId);
  if (!account) {
    const row = await deps.db.sdiAccount.findUnique({ where: { companyId: sub.companyId } });
    if (!row) return;
    account = row;
    accounts.set(sub.companyId, row);
  }
  const c = clientOf(deps.config, account);
  // Сменена среда (пясъчник ↔ на живо): опитът не тръгва с другия ключ, проверката спира.
  if (!c || account.mode !== sub.mode) {
    const error = c ? 'KEY_CHANGED' : 'KEY';
    deps.logger.warn({ submission: sub.id, error }, 'sdi: ключът не става за опита');
    if (sub.status === 'QUEUED') {
      await settleQueued(deps.db, sub.id, { status: 'FAILED', error, nextAttemptAt: null });
    } else {
      await deps.db.sdiSubmission.update({
        where: { id: sub.id },
        data: { error, nextAttemptAt: null },
      });
    }
    return;
  }
  if (sub.status === 'QUEUED') await send(deps, sub, c, now);
  else if (sub.status === 'SENT') await poll(deps, sub, c, now);
}

/** Един такт: до 20 опита; грешка на един не спира другите. */
export async function runSdi(deps: SdiDeps, now: Date = new Date()): Promise<number> {
  const ids = await claim(deps.db, now);
  const accounts = new Map<string, SdiAccount>();
  for (const id of ids) {
    try {
      await process(deps, id, accounts, now);
    } catch {
      deps.logger.error({ submission: id }, 'sdi: опитът падна');
    }
  }
  return ids.length;
}
