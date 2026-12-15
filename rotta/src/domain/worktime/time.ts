import { addDays, romeDate } from '../deadlines.js';
import { monthRange, romeInstant, shiftMonth } from '../month.js';
import type { Interval } from './types.js';

/** Времето по Europe/Rome за сметката на часовете (SPEC инв. 91): дни, седмици, стенен час. */

/** Полунощ в Рим. Смяната на часа е в 2–3 ч., никога в полунощ. */
export const romeDayStart = (date: string): Date => romeInstant(date, 0);

export const minutesOf = (iv: Interval): number => (iv.end.getTime() - iv.start.getTime()) / 60_000;

/** Минутите на деня в Рим: 1440, а в деня на смяната на часа 1380 (март) или 1500 (октомври). */
export const dayLengthMin = (date: string): number =>
  minutesOf({ start: romeDayStart(date), end: romeDayStart(addDays(date, 1)) });

export function overlapMin(a: Interval, b: Interval): number {
  const s = Math.max(a.start.getTime(), b.start.getTime());
  const e = Math.min(a.end.getTime(), b.end.getTime());
  return e > s ? (e - s) / 60_000 : 0;
}

/** Интервалът, нарязан по полунощ в Рим. */
export function splitByRomeDay(iv: Interval): Array<Interval & { date: string }> {
  const out: Array<Interval & { date: string }> = [];
  let date = romeDate(iv.start);
  let cur = iv.start;
  while (cur < iv.end) {
    const next = romeDayStart(addDays(date, 1));
    const end = next < iv.end ? next : iv.end;
    if (end > cur) out.push({ date, start: cur, end });
    cur = next;
    date = addDays(date, 1);
  }
  return out;
}

/** 0 — неделя, 1 — понеделник … 6 — събота. */
export const weekdayOf = (date: string): number => new Date(`${date}T12:00:00Z`).getUTCDay();

export const mondayOf = (date: string): string => addDays(date, -((weekdayOf(date) + 6) % 7));

export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export const lastDayOf = (month: string): string => addDays(`${shiftMonth(month, 1)}-01`, -1);

/**
 * Понеделниците на седмиците, които завършват в месеца (неделята е в него): за тях шофьорът обявява часовете при
 * друг работодател. Всяка седмица принадлежи на един месец и е цяла, когато той се затвори.
 */
export function monthMondays(month: string): string[] {
  const out: string[] = [];
  const last = lastDayOf(month);
  for (let d = mondayOf(`${month}-01`); addDays(d, 6) <= last; d = addDays(d, 7)) out.push(d);
  return out;
}

/** Колона `@db.Date` в Prisma: датата е полунощ UTC — и обратно. */
export const dbDate = (date: string): Date => new Date(`${date}T00:00:00Z`);
export const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

/** Дните от `from` до края на месеца (включително) за колона `@db.Date`. */
export const dbDatesUntilMonthEnd = (month: string, from = `${month}-01`) => ({
  gte: dbDate(from),
  lte: dbDate(lastDayOf(month)),
});

/**
 * Данните, нужни за месеца: от понеделника преди 1-во число три месеца назад (средното за 48 ч и първата
 * седмица на месеца) до края на месеца.
 */
export function worktimeRange(month: string): { from: Date; to: Date; fromDate: string } {
  const fromDate = mondayOf(`${shiftMonth(month, -3)}-01`);
  return { from: romeDayStart(fromDate), to: monthRange(month).to, fromDate };
}
