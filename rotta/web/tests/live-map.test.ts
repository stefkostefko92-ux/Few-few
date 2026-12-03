import { expect, test } from 'vitest';
import { COLORS } from '@/map/features';
import { GREY, driverFeatures, driverState, trackSummary, type LiveItem } from '@/map/live';

/** Drivers on the live map and the GPS track of a trip (SPEC inv. 80). */
const NOW = Date.parse('2026-12-03T10:00:00Z');
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();

const item = (over: Partial<LiveItem> = {}): LiveItem => ({
  sessionId: 's1',
  tripId: 't1',
  reference: 'BO-1',
  plate: 'FX123AB',
  driver: { id: 'd1', firstName: 'Mario', lastName: 'Rossi' },
  onBreak: false,
  startedAt: ago(3600),
  position: { recordedAt: ago(60), lat: 44.5, lng: 11.3, accuracyM: 10 },
  ...over,
});

test('a position older than twice the interval plus two minutes is stale, as on the phone', () => {
  expect(driverState(item(), NOW, 600)).toBe('fresh');
  const edge = item({
    position: { recordedAt: ago(2 * 600 + 120), lat: 1, lng: 1, accuracyM: null },
  });
  expect(driverState(edge, NOW, 600)).toBe('fresh');
  const old = item({
    position: { recordedAt: ago(2 * 600 + 121), lat: 1, lng: 1, accuracyM: null },
  });
  expect(driverState(old, NOW, 600)).toBe('stale');
  expect(driverState(item({ position: null }), NOW, 600)).toBe('waiting');
  expect(driverState(item({ onBreak: true }), NOW, 600)).toBe('break');
});

test('each driver takes the colour of their trip; a trip from another day is grey', () => {
  const live = [
    item(),
    item({
      sessionId: 's2',
      tripId: 't9',
      driver: { id: 'd2', firstName: 'Ana', lastName: 'Pop' },
    }),
    item({ sessionId: 's3', tripId: 't2', position: null }),
    item({
      sessionId: 's4',
      tripId: 't2',
      position: { recordedAt: ago(5000), lat: 45, lng: 9, accuracyM: null },
    }),
  ];
  const f = driverFeatures(live, ['t0', 't1', 't2'], NOW, 600);
  expect(f.map((x) => x.properties?.id)).toEqual(['s1', 's2', 's4']);
  expect(f[0]!.geometry.coordinates).toEqual([11.3, 44.5]);
  expect(f[0]!.properties).toMatchObject({
    color: COLORS[1],
    name: 'Mario Rossi',
    fill: '#FFFFFF',
  });
  expect(f[1]!.properties?.color).toBe(GREY);
  expect(f[2]!.properties).toMatchObject({ color: COLORS[2], fill: GREY });
});

test('the track summary counts samples, first and last time and straight-line km', () => {
  expect(trackSummary([])).toEqual({ count: 0, from: null, to: null, km: 0 });
  const s = trackSummary([
    { recordedAt: ago(1200), lat: 44.0, lng: 11.0, accuracyM: 10 },
    { recordedAt: ago(600), lat: 44.0, lng: 11.1, accuracyM: 10 },
    { recordedAt: ago(0), lat: 44.1, lng: 11.1, accuracyM: null },
  ]);
  expect(s.count).toBe(3);
  expect(s.from).toBe(ago(1200));
  expect(s.to).toBe(ago(0));
  // 0.1° of longitude at 44° N ≈ 8.0 km, 0.1° of latitude ≈ 11.1 km.
  expect(s.km).toBeGreaterThan(18.8);
  expect(s.km).toBeLessThan(19.5);
});
