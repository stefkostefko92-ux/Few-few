/**
 * Официалните празници в България — за срока „до 1 работен ден“ (sla.ts; Правният Разбирач, 16.12.2026:
 * обещанието се нарушава около Коледа и Нова година, ако празниците не се броят).
 *
 * Кодекс на труда, чл. 154, ал. 1 — празниците; ал. 2 (ДВ бр. 105/2016, в сила от 01.01.2017): когато празник
 * по ал. 1, без Великденските, се падне в събота и/или неделя, първият или първите два работни дни след него
 * са почивни. 1 ноември е неприсъствен само за учебните заведения — не се брои. Еднократните решения на
 * Министерския съвет (разместване, допълнителни почивни дни) не се изчисляват — вписват се в `DECREE_DAYS_OFF`
 * с източник.
 */
const FIXED: ReadonlyArray<string> = [
  '01-01', // Нова година
  '03-03', // Ден на Освобождението
  '05-01', // Ден на труда
  '05-06', // Гергьовден
  '05-24', // Ден на светите братя Кирил и Методий
  '09-06', // Ден на Съединението
  '09-22', // Ден на Независимостта
  '12-24', // Бъдни вечер
  '12-25', // Рождество Христово
  '12-26', // Рождество Христово
];

/** Решения на МС — само с източник. 02.01.2026: допълнителен почивен ден при въвеждането на еврото (mfa.bg). */
const DECREE_DAYS_OFF: ReadonlyArray<string> = ['2026-01-02'];

const DAY_MS = 24 * 3600 * 1000;
const ymd = (date: Date) => date.toISOString().slice(0, 10);
const utc = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day));

/** Православният Великден (Юлианският алгоритъм на Мийус + 13 дни към Григорианския календар; 1900–2099). */
export function orthodoxEaster(year: number): string {
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  const day = ((d + e + 114) % 31) + 1;
  return ymd(new Date(utc(year, month, day).getTime() + 13 * DAY_MS));
}

const cache = new Map<number, ReadonlySet<string>>();

/** Почивните дни заради празник (без съботите и неделите) за годината — YYYY-MM-DD. */
export function holidaysOf(year: number): ReadonlySet<string> {
  const hit = cache.get(year);
  if (hit) return hit;
  const days = new Set<string>();
  const easter = new Date(`${orthodoxEaster(year)}T00:00:00Z`).getTime();
  for (const offset of [-2, -1, 0, 1]) days.add(ymd(new Date(easter + offset * DAY_MS)));
  const fixed = FIXED.map((md) => `${year}-${md}`);
  for (const day of fixed) days.add(day);
  // Ал. 2: всеки празник в събота/неделя дава следващия работен ден, който още не е почивен.
  for (const day of fixed) {
    const date = new Date(`${day}T00:00:00Z`);
    const weekday = date.getUTCDay();
    if (weekday !== 0 && weekday !== 6) continue;
    let cursor = date.getTime();
    for (let i = 0; i < 10; i++) {
      cursor += DAY_MS;
      const next = new Date(cursor);
      const nextDay = next.getUTCDay();
      if (nextDay === 0 || nextDay === 6 || days.has(ymd(next))) continue;
      days.add(ymd(next));
      break;
    }
  }
  for (const day of DECREE_DAYS_OFF) if (day.startsWith(`${year}-`)) days.add(day);
  cache.set(year, days);
  return days;
}

/** Работен ден ли е датата (YYYY-MM-DD, календарна): понеделник–петък и не е почивен заради празник. */
export function isWorkingDay(day: string): boolean {
  const date = new Date(`${day}T00:00:00Z`);
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  return !holidaysOf(date.getUTCFullYear()).has(day);
}
