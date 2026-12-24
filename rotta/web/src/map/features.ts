import type { Feature, LineString, Point } from 'geojson';
import type { MapTrip } from '@/api/map';

/** GeoJSON за картата (SPEC инв. 75): спирките с координати и линия по реда им, цвят по курс. */
export const COLORS = [
  '#1A5FB4',
  '#C64600',
  '#26A269',
  '#813D9C',
  '#A51D2D',
  '#986A44',
  '#1C71D8',
  '#5E5C64',
];
/** Цветът на пътя на курса и на легендата му (SPEC инв. 80, 83). */
export const TRACK_COLOR = COLORS[0]!;
export const STATUS = { PENDING: '#FFFFFF', DONE: '#26A269', FAILED: '#C01C28' } as const;

export function featuresOf(trips: MapTrip[]) {
  const points: Feature<Point>[] = [];
  const lines: Feature<LineString>[] = [];
  trips.forEach((t, i) => {
    const color = COLORS[i % COLORS.length]!;
    const located = t.stops.filter(
      (s): s is typeof s & { lat: number; lng: number } => s.lat !== null && s.lng !== null,
    );
    for (const s of located) {
      points.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
        properties: { seq: String(s.seq), color, fill: STATUS[s.status], name: s.name },
      });
    }
    if (located.length > 1) {
      lines.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: located.map((s) => [s.lng, s.lat]) },
        properties: { color },
      });
    }
  });
  return { points, lines };
}
