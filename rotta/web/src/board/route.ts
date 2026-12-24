import type { BoardStop, BoardTrip } from '@/api/schemas';

/** Логиката на лентата: коя спирка е следващата, коя закъснява, какъв е всеки отрязък от линията. Без React. */

export type NodeState = 'done' | 'failed' | 'next' | 'late' | 'pending';
export type Segment = 'done' | 'active' | 'planned';

export const deadlineOf = (s: BoardStop): string | null => s.requiredAt ?? s.windowTo;

export function isLate(s: BoardStop, now: number): boolean {
  const d = deadlineOf(s);
  if (s.status !== 'PENDING' || d === null) return false;
  // The driver already said it will be after the deadline: late now, not when the deadline passes (inv. 57).
  if (s.delay && Date.parse(s.delay.etaAt) > Date.parse(d)) return true;
  return Date.parse(d) < now;
}

/** Първата незатворена спирка на курс в ход. */
export function nextStopIndex(trip: BoardTrip): number {
  if (trip.status !== 'IN_PROGRESS' && !(trip.session && trip.session.startedAt)) return -1;
  return trip.stops.findIndex((s) => s.status === 'PENDING');
}

export function nodeStates(trip: BoardTrip, now: number): NodeState[] {
  const next = nextStopIndex(trip);
  return trip.stops.map((s, i) => {
    if (s.status === 'DONE') return 'done';
    if (s.status === 'FAILED') return 'failed';
    if (isLate(s, now)) return 'late';
    return i === next ? 'next' : 'pending';
  });
}

/** Отрязъкът между спирка i и i+1. */
export function segments(states: NodeState[]): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i + 1 < states.length; i++) {
    const to = states[i + 1]!;
    if (to === 'done' || to === 'failed') out.push('done');
    else if (to === 'next' || (to === 'late' && (states[i] === 'done' || states[i] === 'failed')))
      out.push('active');
    else out.push('planned');
  }
  return out;
}

export interface DaySummary {
  closed: number;
  total: number;
  late: number;
  failed: number;
  onRoad: number;
}

export function summarize(trips: BoardTrip[], now: number): DaySummary {
  const live = trips.filter((t) => t.status !== 'CANCELLED');
  const stops = live.flatMap((t) => t.stops);
  return {
    closed: stops.filter((s) => s.status !== 'PENDING').length,
    total: stops.length,
    late: stops.filter((s) => isLate(s, now)).length,
    failed: stops.filter((s) => s.status === 'FAILED').length,
    onRoad: live.filter((t) => t.session?.startedAt).length,
  };
}

const ORDER: Record<BoardTrip['status'], number> = {
  IN_PROGRESS: 0,
  PLANNED: 1,
  COMPLETED: 2,
  CANCELLED: 3,
};

/** Първо курсовете в ход, после планираните, после приключените; вътре — по шофьор. */
export function sortTrips(trips: BoardTrip[]): BoardTrip[] {
  const name = (t: BoardTrip) => (t.driver ? `${t.driver.lastName} ${t.driver.firstName}` : '￿');
  return [...trips].sort(
    (a, b) => ORDER[a.status] - ORDER[b.status] || name(a).localeCompare(name(b)),
  );
}
