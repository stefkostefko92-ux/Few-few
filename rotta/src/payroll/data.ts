import type { WorkMonthStatus } from '@prisma/client';
import { z } from 'zod';
import type { Tx } from '../http/deps.js';
import { monthRange, shiftMonth } from '../domain/month.js';
import {
  computeWorktime,
  type WorktimeInput,
  type WorktimeResult,
} from '../domain/worktime/compute.js';
import { lastDayOf, worktimeRange } from '../domain/worktime/time.js';
import { WARNINGS } from '../domain/worktime/types.js';
import { worktimeConfigOf, type PayrollSettings } from './config.js';

/** Данните на месеца за сметката на часовете (SPEC инв. 91): тахограф, отметки, поправки, снимки. */

/** Краят на месеца + 5 години (решение на собственика от 04.12.2026; D.Lgs. 234/2007 иска поне 2). */
export const purgeAtOf = (month: string): Date => monthRange(shiftMonth(month, 60)).to;

const DAY_MS = 86_400_000;
const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

/** Входът на сметката за всеки шофьор; данните са само от фирмата (companyId във всяка заявка). */
export async function worktimeInputs(
  db: Tx,
  companyId: string,
  driverIds: readonly string[],
  month: string,
  settings: PayrollSettings,
  now: Date,
): Promise<Map<string, WorktimeInput>> {
  const range = worktimeRange(month);
  const ids = [...driverIds];
  const [tacho, punches, adjustments, prior] = await Promise.all([
    db.tachoActivity.findMany({
      where: { companyId, driverId: { in: ids }, start: { lt: range.to }, end: { gt: range.from } },
      select: { driverId: true, start: true, end: true, kind: true },
      orderBy: { start: 'asc' },
    }),
    // Ден по-рано: смяна, започнала преди обхвата, се реже, но редът на отметките остава верен.
    db.shiftPunch.findMany({
      where: {
        companyId,
        driverId: { in: ids },
        voidedAt: null,
        at: { gte: new Date(range.from.getTime() - DAY_MS), lt: range.to },
      },
      select: { driverId: true, kind: true, at: true },
      orderBy: [{ at: 'asc' }, { receivedAt: 'asc' }],
    }),
    db.workAdjustment.findMany({
      where: {
        companyId,
        driverId: { in: ids },
        voidedAt: null,
        date: {
          gte: new Date(`${range.fromDate}T00:00:00Z`),
          lte: new Date(`${lastDayOf(month)}T00:00:00Z`),
        },
      },
      select: { driverId: true, date: true, category: true, minutes: true },
    }),
    priorYearOvertime(db, companyId, ids, month),
  ]);
  const out = new Map<string, WorktimeInput>();
  for (const id of ids) {
    out.set(id, {
      month,
      config: worktimeConfigOf(settings),
      tacho: tacho.filter((t) => t.driverId === id),
      punches: punches.filter((p) => p.driverId === id),
      adjustments: adjustments
        .filter((a) => a.driverId === id)
        .map((a) => ({ date: isoDate(a.date), category: a.category, minutes: a.minutes })),
      now,
      priorYearOvertimeMin: prior.get(id) ?? 0,
    });
  }
  return out;
}

// ── Снимката ──

const DayRowSchema = z.object({
  date: z.string(),
  source: z.enum(['TACHO', 'APP', 'MIXED', 'OFFICE']).nullable(),
  drivingMin: z.number(),
  otherWorkMin: z.number(),
  availableMin: z.number(),
  breakMin: z.number(),
  adjustWorkMin: z.number(),
  adjustAvailableMin: z.number(),
  workMin: z.number(),
  ordinaryMin: z.number(),
  overtimeMin: z.number(),
  nightMin: z.number(),
  holidayMin: z.number(),
  sundayMin: z.number(),
  holiday: z.boolean(),
  warnings: z.array(z.enum(WARNINGS)),
});

export const SnapshotSchema = z.object({
  schema: z.literal(1),
  month: z.string(),
  version: z.number().int(),
  closedAt: z.string(),
  driver: z.object({
    id: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    payrollCode: z.string().nullable(),
  }),
  config: z.record(z.string(), z.unknown()),
  result: z.object({
    month: z.string(),
    days: z.array(DayRowSchema),
    weeks: z.array(
      z.object({ monday: z.string(), workMin: z.number(), warnings: z.array(z.enum(WARNINGS)) }),
    ),
    totals: z.object({
      drivingMin: z.number(),
      otherWorkMin: z.number(),
      availableMin: z.number(),
      breakMin: z.number(),
      workMin: z.number(),
      ordinaryMin: z.number(),
      overtimeMin: z.number(),
      nightMin: z.number(),
      holidayMin: z.number(),
      sundayMin: z.number(),
    }),
    warnings: z.array(z.enum(WARNINGS)),
  }),
});
export type Snapshot = z.infer<typeof SnapshotSchema>;

export function parseSnapshot(json: string): Snapshot {
  return SnapshotSchema.parse(JSON.parse(json));
}

/** Извънредният от затворените месеци на същата година преди този — от снимките, не наново. */
async function priorYearOvertime(
  db: Tx,
  companyId: string,
  driverIds: string[],
  month: string,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (month.endsWith('-01')) return out;
  const months = await db.workMonth.findMany({
    where: {
      companyId,
      driverId: { in: driverIds },
      month: { gte: `${month.slice(0, 4)}-01`, lt: month },
      status: { not: 'OPEN' },
    },
    select: { driverId: true, version: true, closes: { select: { version: true, json: true } } },
  });
  for (const m of months) {
    const last = m.closes.find((c) => c.version === m.version);
    if (!last) continue;
    const s = parseSnapshot(last.json);
    out.set(m.driverId, (out.get(m.driverId) ?? 0) + s.result.totals.overtimeMin);
  }
  return out;
}

export const computeFor = (input: WorktimeInput): WorktimeResult => computeWorktime(input);

// ── Месецът на шофьора ──

export interface LockedMonth {
  id: string;
  status: WorkMonthStatus;
  version: number;
}

/**
 * Редът на месеца, създаден при нужда и заключен до края на транзакцията. Затварянето и всеки запис в месеца
 * минават оттук — записът не се промъква между сметката и снимката.
 */
export async function lockMonth(
  tx: Tx,
  companyId: string,
  driverId: string,
  month: string,
): Promise<LockedMonth> {
  await tx.$executeRaw`
    INSERT INTO "WorkMonth" ("id", "companyId", "driverId", "month", "purgeAt")
    VALUES (gen_random_uuid(), ${companyId}::uuid, ${driverId}::uuid, ${month}, ${purgeAtOf(month)})
    ON CONFLICT ("driverId", "month") DO NOTHING`;
  const rows = await tx.$queryRaw<{ id: string; status: string; version: number }[]>`
    SELECT "id", "status"::text AS "status", "version" FROM "WorkMonth"
    WHERE "driverId" = ${driverId}::uuid AND "month" = ${month} AND "companyId" = ${companyId}::uuid
    FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new Error('WorkMonth не е създаден');
  const status = (['OPEN', 'CLOSED', 'CONFIRMED', 'DISPUTED'] as const).find(
    (s) => s === row.status,
  );
  if (!status) throw new Error(`непознато състояние ${row.status}`);
  return { id: row.id, status, version: row.version };
}

/** Записите на шофьора се подреждат един след друг: редът на отметките не се чупи от паралелни заявки. */
export async function lockDriver(tx: Tx, companyId: string, driverId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Driver" WHERE "id" = ${driverId}::uuid AND "companyId" = ${companyId}::uuid FOR UPDATE`;
  return rows.length === 1;
}
