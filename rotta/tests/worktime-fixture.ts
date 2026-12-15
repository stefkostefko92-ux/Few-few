import assert from 'node:assert/strict';
import { computeWorktime, type WorktimeInput } from '../src/domain/worktime/compute.js';
import { romeDayStart } from '../src/domain/worktime/time.js';
import { DEFAULT_WORKTIME } from '../src/domain/worktime/types.js';

/** Общите помощници на тестовете за работното време (SPEC инв. 91). */

/** Момент по римско време: „2026-11-10 06:00“ (CET +1 през зимата, CEST +2 през лятото). */
export function rome(s: string): Date {
  const [d, t] = s.split(' ') as [string, string];
  const start = romeDayStart(d);
  const [h, m] = t.split(':').map(Number) as [number, number];
  return new Date(start.getTime() + (h * 60 + m) * 60_000);
}

export const base = (over: Partial<WorktimeInput> = {}): WorktimeInput => ({
  month: '2026-11',
  config: { ...DEFAULT_WORKTIME },
  tacho: [],
  punches: [],
  adjustments: [],
  now: new Date('2027-01-15T12:00:00Z'),
  priorYearOvertimeMin: 0,
  ...over,
});

export const day = (r: ReturnType<typeof computeWorktime>, date: string) => {
  const d = r.days.find((x) => x.date === date);
  assert.ok(d, `ден ${date}`);
  return d;
};

export const shift = (date: string, from: string, to: string, breakAt?: [string, string]) => [
  { kind: 'START' as const, at: rome(`${date} ${from}`) },
  ...(breakAt
    ? [
        { kind: 'BREAK_START' as const, at: rome(`${date} ${breakAt[0]}`) },
        { kind: 'BREAK_END' as const, at: rome(`${date} ${breakAt[1]}`) },
      ]
    : []),
  { kind: 'END' as const, at: rome(`${date} ${to}`) },
];
