import { addDays, romeDate } from '../deadlines.js';
import { romeInstant } from '../month.js';
import { minutesOf, mondayOf, overlapMin } from './time.js';
import type { Interval, Warning, WeekRow } from './types.js';

/**
 * Сигналите по D.Lgs. 234/2007 (SPEC инв. 91) — само „indicativo“, без автоматично действие
 * (чл. 1-bis D.Lgs. 152/1997). Решава човек.
 */

/** Прекъсване под 15 мин не е почивка (чл. 5 D.Lgs. 234/2007 — части от поне 15 мин). */
const MIN_BREAK_PART = 15;
/** Прекъсване от 3 ч и повече е почивка между смени, не пауза в смяната. */
const REST_GAP = 180;
const MAX_CONTINUOUS = 360;
const WEEK_MAX = 3600;
/** Таванът на обявените часове при друг работодател за седмица (70 ч; CHECK в базата). */
export const WEEK_OTHER_MAX = 4200;
const AVG_MAX = 2880;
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

/**
 * Седмиците, които докосват месеца, и средното за целия обхват. Часовете при друг работодател се добавят само
 * тук (60 ч седмично, 48 ч средно): заплатата е от работата в Rotta.
 */
export function weekLimits(
  rows: ReadonlyArray<{ date: string; workMin: number }>,
  first: string,
  last: string,
  other: Readonly<Record<string, number>>,
): { weeks: WeekRow[]; avgOver: boolean } {
  const byWeek = new Map<string, number>();
  for (const r of rows)
    byWeek.set(mondayOf(r.date), (byWeek.get(mondayOf(r.date)) ?? 0) + r.workMin);
  const total = (monday: string, workMin: number) => workMin + (other[monday] ?? 0);
  const weeks = [...byWeek]
    .filter(([monday]) => monday <= last && addDays(monday, 6) >= first)
    .map(([monday, workMin]) => ({
      monday,
      workMin,
      otherMin: other[monday] ?? 0,
      warnings: total(monday, workMin) > WEEK_MAX ? (['WEEK_OVER_60'] as Warning[]) : [],
    }));
  const all = [...byWeek].reduce((s, [monday, workMin]) => s + total(monday, workMin), 0);
  return { weeks, avgOver: byWeek.size > 0 && all / byWeek.size > AVG_MAX };
}

/** Седмиците на затворен месец с часовете при друг работодател, обявени след затварянето (само за показване). */
export function withOtherWeeks(
  weeks: readonly WeekRow[],
  other: Readonly<Record<string, number>>,
): WeekRow[] {
  return weeks.map((w) => {
    const otherMin = other[w.monday] ?? w.otherMin;
    const over = w.workMin + otherMin > WEEK_MAX && !w.warnings.includes('WEEK_OVER_60');
    return { ...w, otherMin, warnings: over ? [...w.warnings, 'WEEK_OVER_60'] : w.warnings };
  });
}
