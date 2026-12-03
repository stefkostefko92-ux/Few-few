import type { Feature, Point } from 'geojson';
import type { LiveItem } from '@/api/schemas';
import { COLORS } from './features';

export type { LiveItem };

/**
 * Шофьорите на картата на живо и пътят на курса (SPEC инв. 80) — чиста логика, без карта.
 * „Стара“ позиция е по-стара от 2 × честотата + 2 мин — същото правило като в телефона (TrackingService).
 */
export const GREY = '#77767B';
const WHITE = '#FFFFFF';
const STALE_GRACE_MS = 120_000;

export type DriverState = 'break' | 'waiting' | 'stale' | 'fresh';

export function driverState(
  item: Pick<LiveItem, 'onBreak' | 'position'>,
  now: number,
  samplingSeconds: number,
): DriverState {
  if (item.onBreak) return 'break';
  if (!item.position) return 'waiting';
  const age = now - Date.parse(item.position.recordedAt);
  return age > 2 * samplingSeconds * 1000 + STALE_GRACE_MS ? 'stale' : 'fresh';
}

export const driverName = (d: LiveItem['driver']): string => `${d.firstName} ${d.lastName}`;

/** Точка за всеки шофьор с позиция: цветът на курса му от деня (иначе сив), сива сърцевина, ако е стара. */
export function driverFeatures(
  live: LiveItem[],
  tripIds: string[],
  now: number,
  samplingSeconds: number,
): Feature<Point>[] {
  const out: Feature<Point>[] = [];
  for (const item of live) {
    const p = item.position;
    if (!p) continue;
    const index = tripIds.indexOf(item.tripId);
    out.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      properties: {
        id: item.sessionId,
        name: driverName(item.driver),
        color: index >= 0 ? COLORS[index % COLORS.length]! : GREY,
        fill: driverState(item, now, samplingSeconds) === 'stale' ? GREY : WHITE,
      },
    });
  }
  return out;
}

export interface TrackPoint {
  recordedAt: string;
  lat: number;
  lng: number;
  accuracyM: number | null;
}

const EARTH_KM = 6371.0088;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Разстояние по права (хаверсинус) — пътят по шосе е по-дълъг, затова в уеба пише „около“. */
export function straightKm(a: TrackPoint, b: TrackPoint): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function trackSummary(points: TrackPoint[]): {
  count: number;
  from: string | null;
  to: string | null;
  km: number;
} {
  let km = 0;
  for (let i = 1; i < points.length; i += 1) km += straightKm(points[i - 1]!, points[i]!);
  return {
    count: points.length,
    from: points[0]?.recordedAt ?? null,
    to: points.at(-1)?.recordedAt ?? null,
    km,
  };
}
