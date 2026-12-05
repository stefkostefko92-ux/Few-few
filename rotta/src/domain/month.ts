import { z } from 'zod';
import { romeDate } from './deadlines.js';

/** Календарният месец по Europe/Rome (SPEC инв. 78): границите са полунощ в Италия. */

export const MonthParam = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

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

/** С колко милисекунди Рим е пред UTC в този момент (един или два часа). */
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

/** Моментът на стенния час `minuteOfDay` в Рим на датата `YYYY-MM-DD` (и в дните със смяна на часа). */
export function romeInstant(date: string, minuteOfDay: number): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d) + minuteOfDay * 60_000;
  const guess = wall - offsetAt(new Date(wall));
  return new Date(wall - offsetAt(new Date(guess)));
}

/** Полунощ в Рим на първо число. */
const romeMonthStart = (month: string): Date => romeInstant(`${month}-01`, 0);

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** От (включително) до (без) — за `completedAt >= from AND completedAt < to`. */
export function monthRange(month: string): { from: Date; to: Date } {
  return { from: romeMonthStart(month), to: romeMonthStart(shiftMonth(month, 1)) };
}

/** Месецът на момента в Италия, YYYY-MM. */
export const romeMonth = (at: Date): string => romeDate(at).slice(0, 7);
