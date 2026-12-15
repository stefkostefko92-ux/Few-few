import type { Prisma, PrismaClient, SdiSubmission } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import {
  SEND_TRIES,
  classifySend,
  nextCheckDelayMs,
  searchRetryDelayMs,
  sendRetryDelayMs,
} from '../domain/sdi.js';
import {
  SdiNetworkError,
  SdiResponseError,
  findSendByFileName,
  sendInvoice,
  type SdiClient,
} from './invoicetronic.js';

/**
 * Изпращането на опит (SPEC инв. 106): `POST /send` с Idempotency-Key, повтори 1 min…6 h, после само търсене по
 * името на файла. Изходът, различен от „приет“, се пише само ако опитът още чака.
 */

export interface SdiDeps {
  db: PrismaClient;
  config: AppConfig;
  logger: Logger;
}

export const later = (now: Date, ms: number) => new Date(now.getTime() + ms);

/** Изход, различен от „приет“, се пише само ако опитът още чака (изключен модул или махнат ключ го спира). */
export async function settleQueued(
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

/** Временна грешка на Invoicetronic: мрежа, 429 или 5xx — не е отговор „няма го“. */
const temporary = (e: unknown): boolean =>
  e instanceof SdiNetworkError ||
  (e instanceof SdiResponseError && (e.status === 429 || e.status >= 500));

/**
 * Повторите са изчерпани (ключът за идемпотентност вече не важи): файлът не тръгва пак, само се търси по името.
 * Временна грешка при търсенето не значи „не стигна“ — до 4 търсения през 6 h (ревюто на Кодаджията).
 */
async function search(
  deps: SdiDeps,
  sub: SdiSubmission,
  c: SdiClient,
  now: Date,
  tries: number,
  lastError: string | null,
): Promise<void> {
  let found;
  try {
    found = await findSendByFileName(c, sub.fileName);
  } catch (e) {
    const delay = temporary(e) ? searchRetryDelayMs(tries + 1) : null;
    if (delay !== null) {
      deps.logger.warn({ submission: sub.id, error: 'SEARCH', tries }, 'sdi: търсенето чака');
      return settleQueued(deps.db, sub.id, {
        tries: tries + 1,
        error: lastError,
        nextAttemptAt: later(now, delay),
      });
    }
    found = null;
  }
  if (found) return markSent(deps.db, sub, found.id, now);
  return settleQueued(deps.db, sub.id, {
    status: 'FAILED',
    tries,
    error: lastError === 'CONFLICT' ? 'NAME_TAKEN' : 'UNREACHABLE',
    nextAttemptAt: null,
  });
}

export async function send(
  deps: SdiDeps,
  sub: SdiSubmission,
  c: SdiClient,
  now: Date,
): Promise<void> {
  if (sub.tries >= SEND_TRIES) return search(deps, sub, c, now, sub.tries, sub.error);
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
  return search(deps, sub, c, now, tries, out.error);
}
