/**
 * Сумата и ДДС режимът на план (SPEC инв. 66) — без база и без мрежа. Продавачът е Carbon Stealth VCC (БГ).
 * Продава се само на фирми с валиден ДДС номер:
 * - друга държава на ЕС + валиден във VIES → обратно начисляване (чл. 196 от Дир. 2006/112/ЕО), 0 %;
 * - България → 20 % ДДС;
 * - всичко друго — не се продава онлайн. Не е данъчен съвет: режимите ги преглежда Данъчника.
 */

export const SELLER_VAT = 'BG208725180';
export const BG_VAT_PERCENT = 20;

/** Държавите в VIES (Гърция е EL, Северна Ирландия — XI), без България. */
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
  'XI',
]);

export type VatRoute = 'BG_VAT' | 'VIES' | 'UNSUPPORTED';

/** Номерът, както го пише човекът: интервали, точки и тирета падат, буквите стават главни. */
export function normalizeVat(raw: string): string {
  return raw.replace(/[\s.\-]/g, '').toUpperCase();
}

export function vatRoute(vatNumber: string): VatRoute {
  const m = /^([A-Z]{2})[0-9A-Z]{2,13}$/.exec(vatNumber);
  if (!m) return 'UNSUPPORTED';
  if (m[1] === 'BG') return /^BG\d{9,10}$/.test(vatNumber) ? 'BG_VAT' : 'UNSUPPORTED';
  return EU.has(m[1]!) ? 'VIES' : 'UNSUPPORTED';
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
