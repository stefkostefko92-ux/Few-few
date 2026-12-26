import { romeDate } from '../deadlines.js';
import type { WorktimeInput } from './compute.js';
import { MAX_SHIFT_MS, punchIntervals } from './punches.js';
import { minutesOf, splitByRomeDay } from './time.js';
import type { Interval } from './types.js';

/** Суровите минути по дни в Europe/Rome (SPEC инв. 91): тахограф, отметки и поправки, преди разпределението. */

export interface Bucket {
  driving: number;
  work: number;
  available: number;
  tachoWork: Interval[];
  appWork: Interval[];
  adjWork: number;
  adjAvailable: number;
  /** Тук е започнала незатворената смяна (`OPEN_SHIFT`). */
  open: boolean;
  /** Тук е започнала затворена смяна над 15 ч (`LONG_SHIFT`). */
  long: boolean;
}

export const emptyBucket = (): Bucket => ({
  driving: 0,
  work: 0,
  available: 0,
  tachoWork: [],
  appWork: [],
  adjWork: 0,
  adjAvailable: 0,
  open: false,
  long: false,
});

/** До минута: картата на тахографа е по минути, отметките — със секунди. */
const toMinute = (d: Date): Date => new Date(Math.floor(d.getTime() / 60_000) * 60_000);
export const sum = (xs: readonly Interval[]): number => xs.reduce((s, x) => s + minutesOf(x), 0);

export function collect(input: WorktimeInput, from: Date, to: Date): Map<string, Bucket> {
  const buckets = new Map<string, Bucket>();
  const at = (date: string): Bucket => {
    let b = buckets.get(date);
    if (!b) buckets.set(date, (b = emptyBucket()));
    return b;
  };
  const clip = (iv: Interval): Interval | null => {
    const start = iv.start < from ? from : iv.start;
    const end = iv.end > to ? to : iv.end;
    return end > start ? { start, end } : null;
  };
  const parts = (iv: Interval) => {
    const c = clip(iv);
    return c ? splitByRomeDay(c) : [];
  };

  for (const t of input.tacho) {
    if (t.kind !== 'DRIVING' && t.kind !== 'WORK' && t.kind !== 'AVAILABLE') continue;
    for (const p of parts({ start: toMinute(t.start), end: toMinute(t.end) })) {
      const b = at(p.date);
      const m = minutesOf(p);
      if (t.kind === 'AVAILABLE') b.available += m;
      else {
        if (t.kind === 'DRIVING') b.driving += m;
        else b.work += m;
        b.tachoWork.push({ start: p.start, end: p.end });
      }
    }
  }

  const punches = input.punches
    .map((p) => ({ kind: p.kind, at: toMinute(p.at) }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const now = toMinute(input.now);
  const first = punchIntervals(punches, now);
  const cap = first.shiftStart ? new Date(first.shiftStart.getTime() + MAX_SHIFT_MS) : null;
  const iv = cap && cap < now ? punchIntervals(punches, cap) : first;
  for (const w of iv.work)
    for (const p of parts(w)) at(p.date).appWork.push({ start: p.start, end: p.end });
  if (first.shiftStart) at(romeDate(first.shiftStart)).open = true;
  // Само в прозореца на месеца: смяна от предишния месец не носи сигнал в този.
  for (const s of first.longShiftStarts) if (s >= from && s < to) at(romeDate(s)).long = true;

  for (const a of input.adjustments) {
    const b = at(a.date);
    if (a.category === 'WORK') b.adjWork += a.minutes;
    else b.adjAvailable += a.minutes;
  }
  return buckets;
}
