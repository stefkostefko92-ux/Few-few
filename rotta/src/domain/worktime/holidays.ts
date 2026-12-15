/**
 * Празниците в Италия за сметката на часовете (SPEC инв. 91): чл. 60 CCNL Logistica, L. 260/1949 и
 * 4 октомври от 2026 г. (L. 151/2025), плюс патронният празник от настройките.
 */

const FIXED = [
  '01-01',
  '01-06',
  '04-25',
  '05-01',
  '06-02',
  '08-15',
  '11-01',
  '12-08',
  '12-25',
  '12-26',
];

/** Великден по григорианския календар (алгоритъмът на Meeus/Jones/Butcher). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function easterMonday(year: number): string {
  const d = new Date(`${easterSunday(year)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function isHoliday(date: string, patronDay: string | null): boolean {
  const year = Number(date.slice(0, 4));
  const md = date.slice(5);
  if (FIXED.includes(md)) return true;
  if (md === '10-04' && year >= 2026) return true;
  if (patronDay !== null && md === patronDay) return true;
  return date === easterMonday(year);
}
