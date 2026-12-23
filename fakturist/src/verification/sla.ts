/**
 * Срокът, който обещаваме (собственикът, 28.11.2026): решение до 1 работен ден (по софийско време; без
 * съботите, неделите и официалните празници с почивните дни по чл. 154, ал. 2 КТ — holidays.ts). Заявка,
 * подадена в петък следобед, е в срок до края на понеделник; подадена на Бъдни вечер 2026 — до края на 29.12.
 */
import { isWorkingDay } from './holidays.js';

const SOFIA = 'Europe/Sofia';

function sofiaParts(date: Date): { ymd: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SOFIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { ymd: `${get('year')}-${get('month')}-${get('day')}` };
}

/** Последният ден (YYYY-MM-DD, софийско време), до чийто край заявката е в срок. */
export function dueDay(submittedAt: Date): string {
  let cursor = new Date(submittedAt.getTime());
  // Следващият работен ден след деня на подаването (най-дългата поредица почивни дни е под 10).
  for (let i = 0; i < 14; i++) {
    cursor = new Date(cursor.getTime() + 24 * 3600 * 1000);
    const { ymd } = sofiaParts(cursor);
    if (isWorkingDay(ymd)) return ymd;
  }
  return sofiaParts(cursor).ymd;
}

/** Просрочена ли е: днешният софийски ден е след деня от `dueDay`. */
export function overdueSince(submittedAt: Date, now: Date): boolean {
  return sofiaParts(now).ymd > dueDay(submittedAt);
}
