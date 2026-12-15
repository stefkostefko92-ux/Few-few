/**
 * Срокът, който обещаваме (собственикът, 28.11.2026): решение до 1 работен ден (понеделник–петък, по
 * софийско време; празниците не се броят отделно). Заявка, подадена в петък следобед, е в срок до края на
 * понеделник; подадена в събота или неделя — до края на понеделник.
 */
const SOFIA = 'Europe/Sofia';

function sofiaParts(date: Date): { day: number; ymd: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SOFIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day: weekday, ymd: `${get('year')}-${get('month')}-${get('day')}` };
}

/** Последният ден (YYYY-MM-DD, софийско време), до чийто край заявката е в срок. */
export function dueDay(submittedAt: Date): string {
  let cursor = new Date(submittedAt.getTime());
  // Следващият работен ден след деня на подаването.
  for (let i = 0; i < 7; i++) {
    cursor = new Date(cursor.getTime() + 24 * 3600 * 1000);
    const { day } = sofiaParts(cursor);
    if (day >= 1 && day <= 5) return sofiaParts(cursor).ymd;
  }
  return sofiaParts(cursor).ymd;
}

/** Просрочена ли е: днешният софийски ден е след деня от `dueDay`. */
export function overdueSince(submittedAt: Date, now: Date): boolean {
  return sofiaParts(now).ymd > dueDay(submittedAt);
}
