import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import type { DaySource, MonthStatus } from '@/api/payroll';
import type { MessageKey } from '@/i18n/it';
import { todayIso } from '@/lib/format';

/** Часове и месеци за Presenze (SPEC инв. 91): минутите от сървъра се показват като „7:30“. */

export const hm = (min: number): string =>
  min === 0
    ? ''
    : `${min < 0 ? '−' : ''}${Math.floor(Math.abs(min) / 60)}:${String(Math.abs(min) % 60).padStart(2, '0')}`;

/** Месецът в Рим, `YYYY-MM` — като на сървъра (`romeMonth`). */
export const currentMonth = (now: Date = new Date()): string => todayIso(now).slice(0, 7);

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function daysOf(month: string): string[] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/** „dicembre 2026“ на езика на интерфейса. */
export const monthLabel = (month: string, tag: string): string =>
  new Intl.DateTimeFormat(tag, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T12:00:00Z`),
  );

/** „lun 2“ — денят в решетката и в таблицата. */
export const shortDay = (iso: string, tag: string): string =>
  new Intl.DateTimeFormat(tag, { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${iso}T12:00:00Z`),
  );

export const isSunday = (iso: string): boolean => new Date(`${iso}T12:00:00Z`).getUTCDay() === 0;

/** Цветът на клетката по източник; името на източника стои и в текста (не само цвят). */
export const SOURCE_CLASS: Record<NonNullable<DaySource>, string> = {
  TACHO: 'bg-ok-soft text-ok',
  APP: 'bg-amber-soft text-ink',
  MIXED: 'bg-road text-sky-ink',
  OFFICE: 'bg-road text-ink-2',
};

export const STATUS_TONE: Record<MonthStatus, 'muted' | 'sky' | 'ok' | 'danger'> = {
  OPEN: 'muted',
  CLOSED: 'sky',
  CONFIRMED: 'ok',
  DISPUTED: 'danger',
};

const KNOWN_WARNINGS = new Set([
  'OPEN_SHIFT',
  'PUNCH_TACHO_MISMATCH',
  'NEGATIVE_ADJUSTED',
  'NO_BREAK_6H',
  'SHORT_BREAK',
  'NIGHT_OVER_10H',
  'WEEK_OVER_60',
  'AVG_OVER_48',
  'OVERTIME_YEAR_165',
]);

/** Ключът на сигнала; непознат код от по-нов сървър → null (показва се самият код). */
export const warningKey = (code: string): MessageKey | null =>
  KNOWN_WARNINGS.has(code) ? (`pay.warn.${code}` as MessageKey) : null;

const ERRORS: Record<string, MessageKey> = {
  PUNCH_ORDER: 'pay.err.PUNCH_ORDER',
  MONTH_CLOSED: 'pay.err.MONTH_CLOSED',
  PUNCH_FUTURE: 'pay.err.PUNCH_FUTURE',
  MONTH_NOT_OVER: 'pay.err.MONTH_NOT_OVER',
  NOT_CLOSED: 'pay.err.NOT_CLOSED',
  ALREADY_VOID: 'pay.err.ALREADY_VOID',
  PAYROLL_CODE_TAKEN: 'pay.err.PAYROLL_CODE_TAKEN',
  PRESENZE_OFF: 'pay.err.PRESENZE_OFF',
  CONTRACT_VERSION: 'pay.set.err.CONTRACT_VERSION',
  REAUTH_FAILED: 'pay.set.err.REAUTH_FAILED',
};

export const payErrorKey = (e: unknown): MessageKey =>
  e instanceof ApiError ? (ERRORS[e.code] ?? errorKey(e)) : errorKey(e);
