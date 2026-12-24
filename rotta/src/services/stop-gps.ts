import type { Prisma, PrismaClient } from '@prisma/client';
import { computeEta, etaChain, isFreshSample, isNear } from '../domain/eta.js';
import type { Tx } from '../http/deps.js';
import { enqueueOnce } from '../jobs/queue.js';
import { osrmLegs } from '../routing/osrm.js';
import type { RoutingSettings } from '../settings/service.js';
import { isModuleOn } from './modules.js';

/**
 * ETA от приетите позиции и пристигането в зоната (SPEC инв. 107). Изведеното е в `StopGps`, никога в `Stop`:
 * досегашните изгледи, телефонът и уебхуците не го виждат. Записът става само при включен модул GPS_ETA и
 * съответния флаг, проверени под заключване — изключването чака записа, а запис след него не става.
 */

export interface AcceptedSample {
  recordedAt: Date;
  lat: number;
  lng: number;
  accuracyM: number | null;
  purgeAt: Date;
}

interface GpsFlags {
  etaFromPositions: boolean;
  arrivalDetection: boolean;
  arrivalRadiusM: number;
}

/**
 * Модулът и профилът под споделено заключване, в този ред (модул → профил) — същият като при изключването и при
 * записа на профила, за да няма взаимно чакане. Изключен модул → null.
 */
async function lockFlags(tx: Tx, companyId: string): Promise<GpsFlags | null> {
  const on = await tx.$queryRaw<{ ok: number }[]>`
    SELECT 1 AS "ok" FROM "ModuleConsent"
    WHERE "companyId" = ${companyId}::uuid AND "module" = 'GPS_ETA'::"AppModule" FOR SHARE`;
  if (!on.length) return null;
  const rows = await tx.$queryRaw<GpsFlags[]>`
    SELECT "etaFromPositions", "arrivalDetection", "arrivalRadiusM" FROM "ComplianceProfile"
    WHERE "companyId" = ${companyId}::uuid FOR SHARE`;
  return rows[0] ?? null;
}

/** Курсът под заключване (първото в реда); приключен или отменен → false и нищо не се пише. */
async function lockOpenTrip(tx: Tx, tripId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ status: string }[]>`
    SELECT "status"::text AS "status" FROM "Trip" WHERE "id" = ${tripId}::uuid FOR NO KEY UPDATE`;
  const status = rows[0]?.status;
  return status === 'PLANNED' || status === 'IN_PROGRESS';
}

/**
 * Пристигането в зоната при самото приемане: първата приета позиция до радиуса от точката на чакаща спирка (без
 * „Rientro in sede“), с точност до радиуса. `nearAt` се пише веднъж; срокът на реда не се удължава.
 */
export async function noteArrivals(
  db: PrismaClient,
  companyId: string,
  tripId: string,
  samples: readonly AcceptedSample[],
): Promise<number> {
  if (!samples.length) return 0;
  const ordered = [...samples].sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
  return db.$transaction(async (tx) => {
    // Същият ред на заключванията като в computeTripEta: курс → модул → профил.
    if (!(await lockOpenTrip(tx, tripId))) return 0;
    const flags = await lockFlags(tx, companyId);
    if (!flags?.arrivalDetection) return 0;
    const stops = await tx.stop.findMany({
      where: {
        companyId,
        tripId,
        status: 'PENDING',
        kind: { not: 'RETURN' },
        lat: { not: null },
        lng: { not: null },
        OR: [{ gps: { is: null } }, { gps: { is: { nearAt: null } } }],
      },
      orderBy: { seq: 'asc' },
      select: { id: true, lat: true, lng: true },
    });
    let noted = 0;
    for (const s of stops) {
      if (s.lat === null || s.lng === null) continue;
      const point = { lat: s.lat, lng: s.lng };
      const hit = ordered.find((x) => isNear(x, point, flags.arrivalRadiusM));
      if (!hit) continue;
      const made = await tx.stopGps.createMany({
        data: [{ stopId: s.id, companyId, tripId, nearAt: hit.recordedAt, purgeAt: hit.purgeAt }],
        skipDuplicates: true,
      });
      if (!made.count) {
        await tx.stopGps.updateMany({
          where: { stopId: s.id, nearAt: null },
          data: { nearAt: hit.recordedAt },
        });
      }
      noted += 1;
    }
    return noted;
  });
}

/** Задачата ETA_TRIP след приети позиции — най-много една чакаща на курс; без OSRM или без флага — нищо. */
export async function queueTripEta(
  db: PrismaClient,
  routing: RoutingSettings,
  companyId: string,
  tripId: string,
): Promise<boolean> {
  if (!routing.osrmUrl) return false;
  const p = await db.complianceProfile.findUnique({
    where: { companyId },
    select: { etaFromPositions: true },
  });
  if (!p?.etaFromPositions || !(await isModuleOn(db, companyId, 'GPS_ETA'))) return false;
  return enqueueOnce(db, 'ETA_TRIP', 'tripId', tripId);
}

const stopSelect = {
  id: true,
  seq: true,
  kind: true,
  status: true,
  lat: true,
  lng: true,
  windowFrom: true,
} satisfies Prisma.StopSelect;

/**
 * ETA на чакащите спирки от последната приета позиция на курса, ако е пресна. Пише само за спирки, които още
 * чакат; ако курсът е приключил или спирките или последната позиция са се сменили, докато OSRM е смятал, не пише
 * нищо — следващата задача ще смята.
 */
export async function computeTripEta(
  db: PrismaClient,
  routing: RoutingSettings,
  tripId: string,
  now: Date,
): Promise<number> {
  const url = routing.osrmUrl;
  if (!url) return 0;
  const trip = await db.trip.findFirst({
    where: { id: tripId, status: { in: ['PLANNED', 'IN_PROGRESS'] } },
    select: { companyId: true, company: { select: { compliance: true } } },
  });
  const profile = trip?.company.compliance;
  if (!trip || !profile?.etaFromPositions) return 0;
  const companyId = trip.companyId;
  const last = await db.positionSample.findFirst({
    where: { companyId, tripId },
    orderBy: { recordedAt: 'desc' },
    select: { recordedAt: true, lat: true, lng: true, purgeAt: true },
  });
  if (!last || !isFreshSample(last.recordedAt, profile.samplingSeconds, now)) return 0;
  const read = (c: PrismaClient | Tx) =>
    c.stop.findMany({ where: { companyId, tripId }, orderBy: { seq: 'asc' }, select: stopSelect });
  const stops = await read(db);
  const chain = etaChain(stops);
  const legs = chain.length ? await osrmLegs(url, [last, ...chain]) : [];
  const etas = computeEta({
    basisAt: last.recordedAt,
    now,
    chain,
    legSeconds: legs.map((l) => l.durationS),
  });
  return db.$transaction(async (tx) => {
    // Докато OSRM е смятал, курсът може да е приключил, а позициите и спирките — да са се сменили.
    if (!(await lockOpenTrip(tx, tripId))) return 0;
    const flags = await lockFlags(tx, companyId);
    if (!flags?.etaFromPositions) return 0;
    const newest = await tx.positionSample.findFirst({
      where: { companyId, tripId },
      orderBy: { recordedAt: 'desc' },
      select: { recordedAt: true },
    });
    if (newest?.recordedAt.getTime() !== last.recordedAt.getTime()) return 0;
    if (JSON.stringify(await read(tx)) !== JSON.stringify(stops)) return 0;
    // Спирка извън веригата (след спирка без точка) няма ETA — старото не остава.
    await tx.stopGps.updateMany({
      where: { companyId, tripId, stopId: { notIn: etas.map((e) => e.stopId) } },
      data: { etaAt: null, etaBasisAt: null },
    });
    for (const e of etas) {
      await tx.stopGps.upsert({
        where: { stopId: e.stopId },
        create: {
          stopId: e.stopId,
          companyId,
          tripId,
          etaAt: e.etaAt,
          etaBasisAt: last.recordedAt,
          purgeAt: last.purgeAt,
        },
        update: { etaAt: e.etaAt, etaBasisAt: last.recordedAt },
      });
    }
    return etas.length;
  });
}

/** Свален флаг трие своята част; ред без нищо в него не остава (инв. 107). */
export async function dropStopGps(
  tx: Tx,
  companyId: string,
  keep: { eta: boolean; near: boolean },
): Promise<void> {
  if (!keep.eta) {
    await tx.stopGps.updateMany({ where: { companyId }, data: { etaAt: null, etaBasisAt: null } });
  }
  if (!keep.near) await tx.stopGps.updateMany({ where: { companyId }, data: { nearAt: null } });
  await tx.stopGps.deleteMany({ where: { companyId, etaAt: null, nearAt: null } });
}

/** Спирка, която вече не чака, курс, който е приключил или е отменен, и изтекъл срок. */
export function stopGpsExpired(now: Date): Prisma.StopGpsWhereInput {
  return {
    OR: [
      { purgeAt: { lt: now } },
      { stop: { status: { not: 'PENDING' } } },
      { trip: { status: { in: ['COMPLETED', 'CANCELLED'] } } },
    ],
  };
}

export async function purgeStopGps(db: PrismaClient, now: Date): Promise<number> {
  return (await db.stopGps.deleteMany({ where: stopGpsExpired(now) })).count;
}
