import type { Prisma, PrismaClient, SdiAccount, SdiSubmission } from '@prisma/client';
import {
  nextCheckDelayMs,
  rejectedStatus,
  sdiErrors,
  statusOfState,
  type SdiError,
} from '../domain/sdi.js';
import { audit } from '../services/audit.js';
import { clientOf } from './account.js';
import {
  SdiResponseError,
  getSend,
  listUpdates,
  type SdiClient,
  type SendState,
} from './invoicetronic.js';
import { later, send, settleQueued, type SdiDeps } from './send.js';

export { purgeSdiInbox, syncSdiInbox } from './inbox.js';

/**
 * Активният цикъл на SdI (SPEC инв. 106): взима дошлите опити със `SKIP LOCKED` и ги наема за 2 минути (паднал
 * работник → опитът тръгва пак със същия Idempotency-Key — Invoicetronic не го дублира 24 h). `QUEUED` се
 * праща, `SENT` се проверява. Само фирмите с включен модул и ключ. В лога — id на опита и видът, нищо друго.
 */

export type { SdiDeps } from './send.js';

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

const dateOr = (raw: string | null, fallback: Date): Date => {
  const d = raw ? new Date(raw) : null;
  return d && !Number.isNaN(d.getTime()) ? d : fallback;
};

/** Грешките на отказа — от последната промяна „Scartato“. Грешка при четенето се хвърля: отказът не се решава. */
async function rejectionErrors(c: SdiClient, remoteId: number): Promise<SdiError[]> {
  const updates = await listUpdates(c, remoteId);
  const hit = updates.find((u) => u.state === 'Scartato' && u.errors) ?? updates[0];
  return hit ? sdiErrors(hit.errors) : [];
}

/** Следващата проверка по възрастта на изпращането; след 15 дни — спира (`SENT` остава). */
async function recheck(db: PrismaClient, sub: SdiSubmission, now: Date): Promise<void> {
  const delay = nextCheckDelayMs(now.getTime() - (sub.sentAt ?? now).getTime());
  await db.sdiSubmission.update({
    where: { id: sub.id },
    data: { nextAttemptAt: delay === null ? null : later(now, delay) },
  });
}

async function poll(deps: SdiDeps, sub: SdiSubmission, c: SdiClient, now: Date): Promise<void> {
  if (sub.remoteId === null) return;
  let st: SendState;
  try {
    st = await getSend(c, sub.remoteId);
  } catch (e) {
    const status = e instanceof SdiResponseError ? e.status : 0;
    // 403 може да е временният таван на плана (`usage_limit_exceeded`) — само 401 и 404 спират.
    if (status === 401 || status === 404) {
      // Ключът е отнет или е на друг акаунт: проверката спира, опитът остава „изпратен“; нов ключ я подновява.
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
    return recheck(deps.db, sub, now);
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
  let errors: SdiError[] | null = null;
  if (status === 'REJECTED') {
    try {
      errors = await rejectionErrors(c, sub.remoteId);
    } catch {
      // Без историята 00404 не се различава от отказ: не се решава, проверката идва пак.
      return recheck(deps.db, sub, now);
    }
  }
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
