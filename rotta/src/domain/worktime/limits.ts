import { romeDate } from '../deadlines.js';
import { minutesOf, overlapMin, romeInstant } from './time.js';
import type { Interval, Warning } from './types.js';

/**
 * Сигналите по D.Lgs. 234/2007 (SPEC инв. 91) — само „indicativo“, без автоматично действие
 * (чл. 1-bis D.Lgs. 152/1997). Решава човек.
 */

/** Прекъсване под 15 мин не е почивка (чл. 5 D.Lgs. 234/2007 — части от поне 15 мин). */
export const MIN_BREAK_PART = 15;
/** Прекъсване от 3 ч и повече е почивка между смени, не пауза в смяната. */
export const REST_GAP = 180;
export const MAX_CONTINUOUS = 360;
export const WEEK_MAX = 3600;
export const AVG_MAX = 2880;
export const OVERTIME_YEAR_MAX = 165 * 60;
/** Нощният труд по D.Lgs. 234/2007, чл. 3: 00:00–07:00. */
const NIGHT_LAW_TO = 420;
const NIGHT_LAW_DAY_MAX = 600;

const sorted = (xs: readonly Interval[]): Interval[] =>
  [...xs].sort((a, b) => a.start.getTime() - b.start.getTime());

/** Прекъсванията между работните интервали на деня, по-кратки от почивката между смени. */
export function gapsOf(work: readonly Interval[]): number[] {
  const xs = sorted(work);
  const out: number[] = [];
  for (let i = 1; i < xs.length; i++) {
    const prev = xs[i - 1] as Interval;
    const cur = xs[i] as Interval;
    const g = (cur.start.getTime() - prev.end.getTime()) / 60_000;
    if (g > 0 && g < REST_GAP) out.push(g);
  }
  return out;
}

/** SHORT_BREAK и NIGHT_OVER_10H за един ден (по действителните интервали, без поправките). */
export function dayWarnings(date: string, work: readonly Interval[]): Warning[] {
  const out: Warning[] = [];
  const total = work.reduce((s, x) => s + minutesOf(x), 0);
  const pause = gapsOf(work)
    .filter((g) => g >= MIN_BREAK_PART)
    .reduce((s, g) => s + g, 0);
  if ((total > 540 && pause < 45) || (total > MAX_CONTINUOUS && pause < 30))
    out.push('SHORT_BREAK');
  const night: Interval = { start: romeInstant(date, 0), end: romeInstant(date, NIGHT_LAW_TO) };
  if (total > NIGHT_LAW_DAY_MAX && work.some((x) => overlapMin(x, night) > 0))
    out.push('NIGHT_OVER_10H');
  return out;
}

/** Датите, в които свършва отрязък от над 6 ч работа без прекъсване от поне 15 мин (и през полунощ). */
export function noBreakDates(work: readonly Interval[]): Set<string> {
  const out = new Set<string>();
  let cur: Interval | null = null;
  const flush = (x: Interval | null): void => {
    if (x && minutesOf(x) > MAX_CONTINUOUS) out.add(romeDate(new Date(x.end.getTime() - 1)));
  };
  for (const x of sorted(work)) {
    if (cur && (x.start.getTime() - cur.end.getTime()) / 60_000 < MIN_BREAK_PART) {
      if (x.end > cur.end) cur = { start: cur.start, end: x.end };
    } else {
      flush(cur);
      cur = { ...x };
    }
  }
  flush(cur);
  return out;
}
