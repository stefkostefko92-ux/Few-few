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

/** Колко проби и от кога до кога; км идват от сървъра по отсечките (SPEC инв. 83). */
export function trackSummary(points: TrackPoint[]): {
  count: number;
  from: string | null;
  to: string | null;
} {
  return {
    count: points.length,
    from: points[0]?.recordedAt ?? null,
    to: points.at(-1)?.recordedAt ?? null,
  };
}
