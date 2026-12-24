import { expect, test } from 'vitest';
import type { BoardStop, BoardTrip } from '@/api/schemas';
import { isLate, nodeStates, segments, sortTrips, summarize } from '@/board/route';

const NOW = Date.parse('2026-12-02T10:00:00Z');
const stop = (seq: number, over: Partial<BoardStop> = {}): BoardStop => ({
  id: `s${seq}`,
  seq,
  kind: 'DELIVERY',
  name: `Cliente ${seq}`,
  city: 'Bologna',
  province: 'BO',
  status: 'PENDING',
  windowFrom: null,
  windowTo: null,
  requiredAt: null,
  completedAt: null,
  outcomeCode: null,
  expectedCents: null,
  collectedCents: null,
  parcels: { total: 0, scanned: 0 },
  proofs: 0,
  delay: null,
  ...over,
});
const trip = (stops: BoardStop[], over: Partial<BoardTrip> = {}): BoardTrip => ({
  id: 't1',
  reference: null,
  status: 'IN_PROGRESS',
  notes: null,
  driver: { id: 'd1', firstName: 'Mario', lastName: 'Rossi' },
  vehicle: { id: 'v1', plate: 'FX391EY' },
  trailer: null,
  stops,
  session: { startedAt: '2026-12-02T06:00:00Z', onBreak: false },
  checklist: null,
  ...over,
});

test('a pending stop past its time is late; a closed one never is', () => {
  expect(isLate(stop(1, { requiredAt: '2026-12-02T08:00:00Z' }), NOW)).toBe(true);
  expect(isLate(stop(1, { windowTo: '2026-12-02T12:00:00Z' }), NOW)).toBe(false);
  expect(isLate(stop(1, { requiredAt: '2026-12-02T08:00:00Z', status: 'DONE' }), NOW)).toBe(false);
});

test('the line: done stops in sky, the next one amber, the rest planned', () => {
  const t = trip([stop(1, { status: 'DONE' }), stop(2, { status: 'FAILED' }), stop(3), stop(4)]);
  const states = nodeStates(t, NOW);
  expect(states).toEqual(['done', 'failed', 'next', 'pending']);
  expect(segments(states)).toEqual(['done', 'active', 'planned']);
});

test('a planned trip has no "next" stop', () => {
  const t = trip([stop(1), stop(2)], {
    status: 'PLANNED',
    session: { startedAt: null, onBreak: false },
  });
  expect(nodeStates(t, NOW)).toEqual(['pending', 'pending']);
});

test('the day in numbers ignores cancelled trips', () => {
  const a = trip([stop(1, { status: 'DONE' }), stop(2, { requiredAt: '2026-12-02T09:00:00Z' })]);
  const b = trip([stop(3)], { id: 't2', status: 'CANCELLED', session: null });
  expect(summarize([a, b], NOW)).toEqual({ closed: 1, total: 2, late: 1, failed: 0, onRoad: 1 });
});

test('trips on the road first, then planned, completed, cancelled', () => {
  const order = sortTrips([
    trip([], { id: 'c', status: 'COMPLETED' }),
    trip([], { id: 'x', status: 'CANCELLED' }),
    trip([], { id: 'p', status: 'PLANNED' }),
    trip([], { id: 'r', status: 'IN_PROGRESS' }),
  ]).map((t) => t.id);
  expect(order).toEqual(['r', 'p', 'c', 'x']);
});

test('a delay signalled by the driver past the deadline makes the stop late before the deadline (SPEC inv. 57)', () => {
  const delay = (etaAt: string) => ({
    reason: 'TRAFFIC',
    note: null,
    at: '2026-12-02T09:50:00Z',
    etaAt,
  });
  expect(
    isLate(
      stop(1, { requiredAt: '2026-12-02T11:00:00Z', delay: delay('2026-12-02T11:30:00Z') }),
      NOW,
    ),
  ).toBe(true);
  expect(
    isLate(
      stop(1, { requiredAt: '2026-12-02T11:00:00Z', delay: delay('2026-12-02T10:40:00Z') }),
      NOW,
    ),
  ).toBe(false);
  expect(isLate(stop(1, { delay: delay('2026-12-02T10:40:00Z') }), NOW)).toBe(false);
});
