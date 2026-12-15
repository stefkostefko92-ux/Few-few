import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient, ReportKind } from '@prisma/client';
import { z } from 'zod';
import type { Tx } from '../http/deps.js';
import { audit } from './audit.js';

/**
 * Сигналите на шофьора в офиса — „Segnalazioni“ (SPEC инв. 81). Записва ги синхронизацията в своята транзакция;
 * в базата са само кодове, числа и бележката на шофьора — имената се четат при показване, с обхвата на фирмата.
 */

export const REPORT_NOTE_MAX = 500;

export interface NewReport {
  companyId: string;
  driverId: string;
  tripId: string;
  stopId: string | null;
  kind: ReportKind;
  /** DELAY:<устройство>:<opId>, CHECKLIST:<попълване>, STOP_FAILED:<спирка> — пази от двоен запис. */
  sourceKey: string;
  meta: Prisma.InputJsonObject;
  note: string | null;
  reportedAt: Date;
}

/** Нов сигнал или нищо, ако източникът вече има сигнал (ON CONFLICT DO NOTHING — транзакцията не пада). */
export async function recordReport(tx: Tx, r: NewReport): Promise<string | null> {
  const id = randomUUID();
  const note = r.note?.trim().slice(0, REPORT_NOTE_MAX) || null;
  const out = await tx.report.createMany({ data: [{ ...r, id, note }], skipDuplicates: true });
  return out.count === 1 ? id : null;
}

export const ReportQuery = z.strictObject({
  status: z.enum(['open', 'taken']).default('open'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
});
export type ReportQuery = z.infer<typeof ReportQuery>;

interface Cursor {
  at: Date;
  id: string;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encodeCursor = (c: Cursor): string =>
  Buffer.from(`${c.at.toISOString()}|${c.id}`, 'utf8').toString('base64url');
/** Невалиден курсор → null (маршрутът връща 400). */
export function decodeCursor(raw: string): Cursor | null {
  const [iso, id, ...rest] = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  if (rest.length || !iso || !id || !UUID.test(id)) return null;
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) || at.toISOString() !== iso ? null : { at, id };
}

export interface ReportView {
  id: string;
  kind: ReportKind;
  driver: { id: string; name: string };
  trip: {
    id: string;
    reference: string | null;
    date: string;
    /** Камионът на курса — за „Crea intervento“ (инв. 94). */
    vehicle: { id: string; plate: string } | null;
  };
  stop: { id: string; name: string; city: string | null } | null;
  meta: Prisma.JsonValue;
  note: string | null;
  failedItems?: { text: string; critical: boolean; note: string | null }[];
  reportedAt: string;
  takenAt: string | null;
  takenBy: string | null;
}

/** Най-новите първи, страници с курсор по (createdAt, id). */
export async function listReports(
  db: PrismaClient,
  companyId: string,
  q: ReportQuery,
  cursor: Cursor | null,
): Promise<{ reports: ReportView[]; next: string | null }> {
  const rows = await db.report.findMany({
    where: {
      companyId,
      takenAt: q.status === 'open' ? null : { not: null },
      ...(cursor
        ? {
            OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }],
          }
        : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: q.limit + 1,
    include: {
      driver: { select: { id: true, firstName: true, lastName: true } },
      trip: {
        select: {
          id: true,
          reference: true,
          date: true,
          vehicle: { select: { id: true, plate: true } },
        },
      },
      stop: { select: { id: true, name: true, city: true } },
      takenBy: { select: { name: true } },
      maintenance: { select: { id: true } },
    },
  });
  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  // Отговорите „no“ на проверката — от попълването на курса (едно на курс), с обхвата на фирмата.
  const checkTrips = page.filter((r) => r.kind === 'CHECKLIST').map((r) => r.tripId);
  const runs = checkTrips.length
    ? await db.checklistRun.findMany({
        where: { companyId, tripId: { in: checkTrips } },
        select: {
          tripId: true,
          answers: {
            where: { ok: false },
            select: { note: true, item: { select: { text: true, critical: true, seq: true } } },
          },
        },
      })
    : [];
  const failed = new Map(
    runs.map((run) => [
      run.tripId,
      [...run.answers]
        .sort((a, b) => a.item.seq - b.item.seq)
        .map((a) => ({ text: a.item.text, critical: a.item.critical, note: a.note })),
    ]),
  );
  return {
    reports: page.map((r) => ({
      id: r.id,
      kind: r.kind,
      driver: { id: r.driver.id, name: `${r.driver.firstName} ${r.driver.lastName}`.trim() },
      trip: {
        id: r.trip.id,
        reference: r.trip.reference,
        date: r.trip.date.toISOString().slice(0, 10),
        vehicle: r.trip.vehicle,
      },
      maintenanceId: r.maintenance?.id ?? null,
      stop: r.stop,
      meta: r.meta,
      note: r.note,
      ...(r.kind === 'CHECKLIST' ? { failedItems: failed.get(r.tripId) ?? [] } : {}),
      reportedAt: r.reportedAt.toISOString(),
      takenAt: r.takenAt?.toISOString() ?? null,
      takenBy: r.takenBy?.name ?? null,
    })),
    next: rows.length > q.limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
  };
}

export const openReports = (db: PrismaClient, companyId: string): Promise<number> =>
  db.report.count({ where: { companyId, takenAt: null } });

export type TakeResult = 'TAKEN' | 'NOT_FOUND' | 'ALREADY_TAKEN';

/** „Prendo in carico“: атомарно, веднъж; кой и кога — в сигнала и в одита. */
export async function takeReport(
  db: PrismaClient,
  companyId: string,
  reportId: string,
  userId: string,
  now: Date,
): Promise<TakeResult> {
  return db.$transaction(async (tx) => {
    const r = await tx.report.findFirst({
      where: { id: reportId, companyId },
      select: { id: true, driverId: true, kind: true },
    });
    if (!r) return 'NOT_FOUND';
    const done = await tx.report.updateMany({
      where: { id: r.id, companyId, takenAt: null },
      data: { takenAt: now, takenById: userId },
    });
    if (done.count !== 1) return 'ALREADY_TAKEN';
    await audit(tx, {
      companyId,
      action: 'report.take',
      entity: 'Report',
      entityId: r.id,
      actorUserId: userId,
      subjectDriverId: r.driverId,
      meta: { kind: r.kind },
    });
    return 'TAKEN';
  });
}
