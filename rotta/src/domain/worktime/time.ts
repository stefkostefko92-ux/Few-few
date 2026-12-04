import { addDays, romeDate } from '../deadlines.js';
import { monthRange, shiftMonth } from '../month.js';
import type { Interval } from './types.js';

/** Времето по Europe/Rome за сметката на часовете (SPEC инв. 91): дни, седмици, стенен час. */

const PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Rome',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** С колко милисекунди Рим е пред UTC в този момент. */
function offsetAt(at: Date): number {
  const p = Object.fromEntries(PARTS.formatToParts(at).map((x) => [x.type, x.value]));
  const wall = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return wall - Math.floor(at.getTime() / 1000) * 1000;
}

/** Моментът на стенния час `minuteOfDay` в Рим на датата (и в дните със смяна на часа). */
export function romeInstant(date: string, minuteOfDay: number): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d) + minuteOfDay * 60_000;
  const guess = wall - offsetAt(new Date(wall));
  return new Date(wall - offsetAt(new Date(guess)));
}

/** Полунощ в Рим. Смяната на часа е в 2–3 ч., никога в полунощ. */
export const romeDayStart = (date: string): Date => romeInstant(date, 0);

export const minutesOf = (iv: Interval): number => (iv.end.getTime() - iv.start.getTime()) / 60_000;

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
 * Данните, нужни за месеца: от понеделника преди 1-во число три месеца назад (средното за 48 ч и първата
 * седмица на месеца) до края на месеца.
 */
export function worktimeRange(month: string): { from: Date; to: Date; fromDate: string } {
  const fromDate = mondayOf(`${shiftMonth(month, -3)}-01`);
  return { from: romeDayStart(fromDate), to: monthRange(month).to, fromDate };
}
