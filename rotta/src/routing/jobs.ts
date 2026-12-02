import type { Prisma, PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import type { Tx } from '../http/deps.js';
import { enqueue, type JobKind } from '../jobs/queue.js';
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

async function enqueueOnce(db: PrismaClient | Tx, kind: JobKind, payload: Prisma.InputJsonObject) {
  const [key, value] = Object.entries(payload)[0]!;
  const pending = await db.job.count({
    where: { kind, doneAt: null, payload: { path: [key], equals: value as string } },
  });
  if (!pending) await enqueue(db, kind, payload);
}

/** След запис на курс или спирка: геокодиране за спирките без точка и нови отсечки. */
export async function scheduleRouting(db: PrismaClient | Tx, config: AppConfig, tripId: string) {
  if (config.routing.geocoder) {
    const missing = await db.stop.findMany({
      where: { tripId, lat: null, status: 'PENDING' },
      select: { id: true },
    });
    for (const s of missing) await enqueueOnce(db, 'GEOCODE_STOP', { stopId: s.id });
  }
  if (config.routing.osrmUrl) await enqueueOnce(db, 'ROUTE_TRIP', { tripId });
}

export async function geocodeStop(
  db: PrismaClient,
  config: AppConfig,
  stopId: string,
  logger?: Logger,
): Promise<void> {
  const cfg = config.routing.geocoder;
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
  // Само ако междувременно офисът не е сложил карфица.
  await db.stop.updateMany({
    where: { id: stopId, lat: null },
    data: { lat: got.lat, lng: got.lng, geoSource: 'GEOCODER', geocodedAt: new Date() },
  });
  if (config.routing.osrmUrl) await enqueueOnce(db, 'ROUTE_TRIP', { tripId: stop.tripId });
}

export async function routeTrip(
  db: PrismaClient,
  config: AppConfig,
  tripId: string,
): Promise<void> {
  const url = config.routing.osrmUrl;
  if (!url) return;
  const stops = await db.stop.findMany({
    where: { tripId },
    orderBy: { seq: 'asc' },
    select: { id: true, lat: true, lng: true },
  });
  const placed = stops.filter(
    (s): s is { id: string; lat: number; lng: number } => s.lat !== null && s.lng !== null,
  );
  const legs = await osrmLegs(url, placed);
  const byStop = new Map(placed.slice(1).map((s, i) => [s.id, legs[i]!]));
  await db.$transaction(
    stops.map((s) =>
      db.stop.update({
        where: { id: s.id },
        data: {
          legDistanceM: byStop.get(s.id)?.distanceM ?? null,
          legDurationS: byStop.get(s.id)?.durationS ?? null,
        },
      }),
    ),
  );
}
