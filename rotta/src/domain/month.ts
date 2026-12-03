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

/** Колко минути е Рим пред UTC в този момент (60 или 120). */
function romeOffsetMs(at: Date): number {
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

/** Полунощ в Рим на първо число. Смяната на часа е в неделя в 2–3 ч., никога в полунощ на 1-во. */
function romeMonthStart(month: string): Date {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const utcMidnight = Date.UTC(y, m - 1, 1);
  return new Date(utcMidnight - romeOffsetMs(new Date(utcMidnight)));
}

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
