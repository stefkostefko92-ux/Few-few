import type { Prisma, PrismaClient } from '@prisma/client';
import type { Tx } from '../http/deps.js';

/** Опашка в PostgreSQL: SELECT … FOR UPDATE SKIP LOCKED — няколко worker-а не взимат една задача. */

export type JobKind =
  | 'EXPORT'
  | 'ERASE_COMPANY'
  | 'PUSH_SYNC'
  | 'POD_EMAIL'
  | 'GEOCODE_STOP'
  | 'ROUTE_TRIP'
  /** ETA от позициите (SPEC инв. 107). */
  | 'ETA_TRIP'
  /** Писмата за нова версия на договора (SPEC инв. 110). */
  | 'CONTRACT_NOTICE';
export const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 10;

export async function enqueue(
  db: PrismaClient | Tx,
  kind: JobKind,
  payload: Prisma.InputJsonObject,
  runAt?: Date,
): Promise<void> {
  await db.job.create({ data: { kind, payload, ...(runAt ? { runAt } : {}) } });
}

export interface ClaimedJob {
  id: bigint;
  kind: string;
  payload: Prisma.JsonValue;
}

export async function claimNext(db: PrismaClient): Promise<ClaimedJob | null> {
  const rows = await db.$queryRaw<ClaimedJob[]>`
    UPDATE "Job" SET "lockedAt" = now(), "attempts" = "attempts" + 1
    WHERE "id" = (
      SELECT "id" FROM "Job"
      WHERE "doneAt" IS NULL
        AND "runAt" <= now()
        AND "attempts" < ${MAX_ATTEMPTS}::int
        AND ("lockedAt" IS NULL OR "lockedAt" < now() - make_interval(mins => ${LOCK_MINUTES}::int))
      -- Сигналът към телефона не чака износа и маршрутите (SPEC инв. 87).
      ORDER BY ("kind" = 'PUSH_SYNC') DESC, "id"
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING "id", "kind", "payload"`;
  return rows[0] ?? null;
}

/**
 * Чакащите PUSH_SYNC на тези шофьори — за пращане веднага след записа (SPEC инв. 87). Условният запис
 * (`lockedAt IS NULL`) ги заключва: една задача взима или API процесът, или worker-ът, никога и двамата.
 */
export async function claimPushJobs(
  db: PrismaClient,
  driverIds: readonly string[],
): Promise<ClaimedJob[]> {
  if (!driverIds.length) return [];
  return db.$queryRaw<ClaimedJob[]>`
    UPDATE "Job" SET "lockedAt" = now(), "attempts" = "attempts" + 1
    WHERE "kind" = 'PUSH_SYNC'
      AND "doneAt" IS NULL
      AND "lockedAt" IS NULL
      AND "runAt" <= now()
      AND "attempts" < ${MAX_ATTEMPTS}::int
      AND "payload"->>'driverId' = ANY(${[...driverIds]}::text[])
    RETURNING "id", "kind", "payload"`;
}

export async function finish(db: PrismaClient, id: bigint, error: string | null): Promise<void> {
  await db.job.update({
    where: { id },
    data: error
      ? { lastError: error, lockedAt: null, runAt: new Date(Date.now() + 60_000) }
      : { doneAt: new Date(), lastError: null },
  });
}

/**
 * Задача, която още ще тръгне или върви в момента. Паднала 5 пъти остава с `doneAt` празно завинаги — тя не
 * се брои, иначе би заключила повторното действие (ревюто на Кодаджията).
 */
export function liveJob(
  kind: JobKind,
  key: string,
  value: string,
  now: Date,
): Prisma.JobWhereInput {
  return {
    kind,
    doneAt: null,
    payload: { path: [key], equals: value },
    OR: [
      { attempts: { lt: MAX_ATTEMPTS } },
      { lockedAt: { gt: new Date(now.getTime() - LOCK_MINUTES * 60_000) } },
    ],
  };
}

/** Задача, която още не е тръгнала: взетата вече е прочела старите данни и не замества нова. */
export function waitingJob(kind: JobKind, key: string, value: string): Prisma.JobWhereInput {
  return {
    kind,
    doneAt: null,
    lockedAt: null,
    attempts: { lt: MAX_ATTEMPTS },
    payload: { path: [key], equals: value },
  };
}

/** Нова задача, освен ако една още чака — задача в ход или паднала 5 пъти не замества новото планиране. */
export async function enqueueOnce(
  db: PrismaClient | Tx,
  kind: JobKind,
  key: string,
  value: string,
): Promise<boolean> {
  const pending = await db.job.count({ where: waitingJob(kind, key, value) });
  if (pending) return false;
  await enqueue(db, kind, { [key]: value });
  return true;
}
