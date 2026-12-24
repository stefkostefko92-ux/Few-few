/**
 * Сумата и ДДС режимът на план (SPEC инв. 66) — без база и без мрежа. Продавачът е Carbon Stealth VCC (БГ).
 * Продава се само на фирми: с ДДС номер, валиден във VIES, или български с ЕИК:
 * - друга държава на ЕС → обратно начисляване (чл. 21, ал. 2 ЗДДС; чл. 44 и 196 от Дир. 2006/112/ЕО) — ДДС не се
 *   начислява и ставка не се посочва (чл. 114, ал. 4 ЗДДС);
 * - България → 20 % ДДС (чл. 66, ал. 1 ЗДДС); без ДДС регистрация — фактура с ЕИК (чл. 114, ал. 1, т. 8);
 * - всичко друго — не се продава онлайн. Не е данъчен съвет: режимите ги преглежда Данъчника.
 */

export const SELLER_VAT = 'BG208725180';
export const BG_VAT_PERCENT = 20;

/** Държавите на ЕС във VIES (Гърция е EL), без България. XI (Северна Ирландия) е в ЕС само за стоки. */
const EU = new Set([
  'AT',
  'BE',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'EL',
  'ES',
  'FI',
  'FR',
  'HR',
  'HU',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
]);

/**
 * Откъде е номерът. Българските фирми купуват и без ДДС регистрация — с ЕИК и 20 % (решение на собственика,
 * 02.12.2026): `BG` + 9–10 цифри или само ЕИК (9 цифри с вярна контролна цифра, или 13 за клон). Номерът на ЕС
 * минава само ако е валиден във VIES.
 */
export type VatRoute = 'BG' | 'EU' | 'UNSUPPORTED';

/**
 * Контролната цифра на ЕИК (БУЛСТАТ): тегла 1–8, остатък по 11; при 10 — тегла 3–10; при 10 пак — 0. Сверено с
 * реални номера (208725180, 000695406, 000694749). За 13-цифрения (клон) се проверяват първите 9.
 */
export function eikValid(eik: string): boolean {
  if (!/^(\d{9}|\d{13})$/.test(eik)) return false;
  const d = [...eik.slice(0, 9)].map(Number);
  let r = d.slice(0, 8).reduce((s, x, i) => s + x * (i + 1), 0) % 11;
  if (r === 10) r = d.slice(0, 8).reduce((s, x, i) => s + x * (i + 3), 0) % 11;
  if (r === 10) r = 0;
  return r === d[8];
}

/** Номерът, както го пише човекът: интервали, точки и тирета падат, буквите стават главни. */
export function normalizeVat(raw: string): string {
  return raw.replace(/[\s.\-]/g, '').toUpperCase();
}

export function vatRoute(vatNumber: string): VatRoute {
  if (/^\d+$/.test(vatNumber)) return eikValid(vatNumber) ? 'BG' : 'UNSUPPORTED';
  const m = /^([A-Z]{2})[0-9A-Z]{2,13}$/.exec(vatNumber);
  if (!m) return 'UNSUPPORTED';
  if (m[1] === 'BG') return /^BG\d{9,10}$/.test(vatNumber) ? 'BG' : 'UNSUPPORTED';
  return EU.has(m[1]!) ? 'EU' : 'UNSUPPORTED';
}

export interface Quote {
  netCents: number;
  vatCents: number;
  totalCents: number;
  regime: 'REVERSE_CHARGE' | 'BG_VAT';
}

/** Цели центове; 20 % се закръгля математически (половината нагоре), без float. */
export function quote(netCents: number, regime: Quote['regime']): Quote {
  if (!Number.isInteger(netCents) || netCents < 0) throw new Error('netCents');
  const vatCents = regime === 'BG_VAT' ? Math.floor((netCents * BG_VAT_PERCENT + 50) / 100) : 0;
  return { netCents, vatCents, totalCents: netCents + vatCents, regime };
}

/** Краят на нов период: `months` календарни месеца; 31 януари + 1 месец = 28/29 февруари. */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}
