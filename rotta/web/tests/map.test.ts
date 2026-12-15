import { expect, test } from 'vitest';
import { COLORS, featuresOf } from '@/map/features';
import type { MapTrip } from '@/api/map';

/** Map features (SPEC inv. 75): only stops with coordinates, in order, one colour per trip. */
const stop = (
  seq: number,
  lat: number | null,
  lng: number | null,
  status: 'PENDING' | 'DONE' = 'PENDING',
) =>
  ({
    id: `s${seq}`,
    seq,
    kind: 'DELIVERY',
    name: `S${seq}`,
    lat,
    lng,
    status,
  }) as MapTrip['stops'][number];

test('stops without coordinates are skipped; a line needs two points', () => {
  const trips = [
    { id: 'a', stops: [stop(1, 44.5, 11.3, 'DONE'), stop(2, null, null), stop(3, 44.6, 10.9)] },
    { id: 'b', stops: [stop(1, 45.4, 9.2)] },
  ] as unknown as MapTrip[];
  const { points, lines } = featuresOf(trips);
  expect(points.map((p) => p.geometry.coordinates)).toEqual([
    [11.3, 44.5],
    [10.9, 44.6],
    [9.2, 45.4],
  ]);
  expect(points[0]!.properties).toMatchObject({ seq: '1', fill: '#26A269', color: COLORS[0] });
  expect(points[2]!.properties?.color).toBe(COLORS[1]);
  expect(lines).toHaveLength(1);
  expect(lines[0]!.geometry.coordinates).toEqual([
    [11.3, 44.5],
    [10.9, 44.6],
  ]);
});
