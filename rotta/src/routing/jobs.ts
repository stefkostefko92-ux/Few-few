import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { RoutingSettings } from '../settings/service.js';
import type { Tx } from '../http/deps.js';
import { enqueue, waitingJob, type JobKind } from '../jobs/queue.js';
import { geocode } from './geocode.js';
import { osrmLegs } from './osrm.js';

/** Геокодиране и отсечки (SPEC инв. 59) — задачите и кога се създават. */

const PLACE = ['address', 'city', 'postalCode', 'province', 'country'] as const;
type PlaceKey = (typeof PLACE)[number];
type PlaceInput = Partial<Record<PlaceKey, string | null>> & {
  lat?: number | null;
  lng?: number | null;
};
type PlaceBefore = Record<PlaceKey, string | null> & { geoSource: string | null };

/**
 * Какво пише офисът за мястото: карфица (lat и lng) — PIN, тя има предимство; нов адрес без карфица —
 * старата геокодирана точка пада, за да се геокодира отново.
 */
/** Само полетата на мястото, които се сменят — подходящо и за create, и за update. */
export interface PlaceData {
  lat?: null;
  lng?: null;
  geoSource?: 'PIN' | null;
  geocodedAt?: null;
}

export function placeData(input: PlaceInput, before?: PlaceBefore): PlaceData {
  if (input.lat != null && input.lng != null) return { geoSource: 'PIN', geocodedAt: null };
  if (input.lat === null || input.lng === null) return { lat: null, lng: null, geoSource: null };
  if (before && before.geoSource !== 'PIN') {
    const moved = PLACE.some((k) => input[k] !== undefined && (input[k] ?? null) !== before[k]);
    if (moved) return { lat: null, lng: null, geoSource: null, geocodedAt: null };
  }
  return {};
}

/** Нова задача, освен ако една още чака — задача в ход или паднала 5 пъти не замества новото планиране. */
async function enqueueOnce(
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

/** Спирка, търсена в последните 24 ч, не се търси наново — ключът на OpenCage е общ за всички фирми (инв. 80). */
export const REGEOCODE_PAUSE_MS = 24 * 3_600_000;
/** Датата е до 31 дни назад или напред от днес (Рим): старата история не се обхожда. */
export const REGEOCODE_MAX_DAYS = 31;

/**
 * Повторно геокодиране от „Mappa“ (SPEC инв. 80): всяка спирка без координати на курсовете на фирмата от датата,
 * каквото и да е състоянието ѝ (адресът е известен), без търсените в последните 24 ч. Карфиците имат координати
 * и не влизат. Без геокодер — null.
 */
export async function regeocodeDay(
  db: PrismaClient,
  routing: RoutingSettings,
  companyId: string,
  date: string,
  now: Date,
): Promise<number | null> {
  if (!routing.geocoder) return null;
  const missing = await db.stop.findMany({
    where: {
      companyId,
      lat: null,
      trip: { companyId, date: new Date(`${date}T00:00:00Z`) },
    },
    select: { id: true },
  });
  if (!missing.length) return 0;
  const recent = await db.job.findMany({
    where: {
      kind: 'GEOCODE_STOP',
      createdAt: { gt: new Date(now.getTime() - REGEOCODE_PAUSE_MS) },
      OR: missing.map((s) => ({ payload: { path: ['stopId'], equals: s.id } })),
    },
    select: { payload: true },
  });
  const tried = new Set(
    recent.flatMap((j) =>
      typeof j.payload === 'object' && j.payload !== null && 'stopId' in j.payload
        ? [String(j.payload.stopId)]
        : [],
    ),
  );
  let queued = 0;
  for (const s of missing) {
    if (tried.has(s.id)) continue;
    if (await enqueueOnce(db, 'GEOCODE_STOP', 'stopId', s.id)) queued += 1;
  }
  return queued;
}

/** След запис на курс или спирка: геокодиране за спирките без точка и нови отсечки. */
export async function scheduleRouting(
  db: PrismaClient | Tx,
  routing: RoutingSettings,
  tripId: string,
) {
  if (routing.geocoder) {
    const missing = await db.stop.findMany({
      where: { tripId, lat: null, status: 'PENDING' },
      select: { id: true },
    });
    for (const s of missing) await enqueueOnce(db, 'GEOCODE_STOP', 'stopId', s.id);
  }
  if (routing.osrmUrl) await enqueueOnce(db, 'ROUTE_TRIP', 'tripId', tripId);
}

export async function geocodeStop(
  db: PrismaClient,
  routing: RoutingSettings,
  stopId: string,
  logger?: Logger,
): Promise<void> {
  const cfg = routing.geocoder;
  if (!cfg) return;
  const stop = await db.stop.findUnique({
    where: { id: stopId },
    select: {
      tripId: true,
      lat: true,
      address: true,
      city: true,
      postalCode: true,
      province: true,
      country: true,
    },
  });
  if (!stop || stop.lat !== null) return;
  const got = await geocode(cfg, stop);
  if (got === 'STOP') {
    logger?.warn({ jobKind: 'GEOCODE_STOP' }, 'геокодирането е спряно (квота или ключ)');
    return;
  }
  if (got === 'NOT_FOUND') return;
  // Само ако междувременно офисът не е сложил карфица и не е сменил адреса — точката е за прочетения адрес.
  const { tripId, lat: _lat, ...place } = stop;
  const written = await db.stop.updateMany({
    where: { id: stopId, lat: null, ...place },
    data: { lat: got.lat, lng: got.lng, geoSource: 'GEOCODER', geocodedAt: new Date() },
  });
  if (written.count === 1 && routing.osrmUrl) {
    await enqueueOnce(db, 'ROUTE_TRIP', 'tripId', tripId);
  }
}

export async function routeTrip(
  db: PrismaClient,
  routing: RoutingSettings,
  tripId: string,
): Promise<void> {
  const url = routing.osrmUrl;
  if (!url) return;
  const read = (c: PrismaClient | Tx) =>
    c.stop.findMany({
      where: { tripId },
      orderBy: { seq: 'asc' },
      select: { id: true, lat: true, lng: true },
    });
  const stops = await read(db);
  const placed = stops.filter(
    (s): s is { id: string; lat: number; lng: number } => s.lat !== null && s.lng !== null,
  );
  const legs = await osrmLegs(url, placed);
  const byStop = new Map(placed.slice(1).map((s, i) => [s.id, legs[i]!]));
  await db.$transaction(async (tx) => {
    // Две задачи за един курс пишат една след друга; ако точките са се сменили, докато OSRM смяташе,
    // отсечките са за старите — новата задача ще ги смята.
    await tx.$executeRaw`SELECT 1 FROM "Trip" WHERE "id" = ${tripId}::uuid FOR UPDATE`;
    if (JSON.stringify(await read(tx)) !== JSON.stringify(stops)) return;
    for (const s of stops) {
      await tx.stop.update({
        where: { id: s.id },
        data: {
          legDistanceM: byStop.get(s.id)?.distanceM ?? null,
          legDurationS: byStop.get(s.id)?.durationS ?? null,
        },
      });
    }
  });
}
