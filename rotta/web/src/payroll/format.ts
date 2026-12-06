import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { WARNINGS, type DaySource, type MonthStatus } from '@/api/payroll';
import type { MessageKey } from '@/i18n/it';

/** Часове и месеци за Presenze (SPEC инв. 91): минутите от сървъра се показват като „7:30“. */

export const hm = (min: number): string =>
  min === 0
    ? ''
    : `${min < 0 ? '−' : ''}${Math.floor(Math.abs(min) / 60)}:${String(Math.abs(min) % 60).padStart(2, '0')}`;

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

/** Само денят от седмицата, кратко („mar“) — за заглавието на колоната; числото стои под него. */
export const weekdayShort = (iso: string, tag: string): string =>
  new Intl.DateTimeFormat(tag, { weekday: 'short', timeZone: 'UTC' }).format(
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

const KNOWN_WARNINGS = new Set<string>(WARNINGS);

/** Ключът на сигнала; непознат код от по-нов сървър → null (показва се самият код). */
export const warningKey = (code: string): MessageKey | null =>
  KNOWN_WARNINGS.has(code) ? (`pay.warn.${code}` as MessageKey) : null;

const ERRORS: Record<string, MessageKey> = {
  PUNCH_ORDER: 'pay.err.PUNCH_ORDER',
  MONTH_CLOSED: 'pay.err.MONTH_CLOSED',
  PUNCH_FUTURE: 'pay.err.PUNCH_FUTURE',
  MONTH_NOT_OVER: 'pay.err.MONTH_NOT_OVER',
  NOT_CLOSED: 'pay.err.NOT_CLOSED',
  TACHO_EXPIRED: 'pay.err.TACHO_EXPIRED',
  ALREADY_VOID: 'pay.err.ALREADY_VOID',
  PAYROLL_CODE_TAKEN: 'pay.err.PAYROLL_CODE_TAKEN',
  PRESENZE_OFF: 'pay.err.PRESENZE_OFF',
  NOTICE_URL_REQUIRED: 'pay.err.NOTICE_URL_REQUIRED',
  INFO_CONTACT_MISSING: 'pay.err.INFO_CONTACT_MISSING',
  CONTRACT_VERSION: 'pay.set.err.CONTRACT_VERSION',
  REAUTH_FAILED: 'pay.set.err.REAUTH_FAILED',
  // Модулите (инв. 102).
  MODULE_ON: 'mod.err.MODULE_ON',
  MODULE_OFF: 'mod.err.MODULE_OFF',
  // Отсъствията (инв. 92).
  ABSENCE_OVERLAP: 'abs.err.ABSENCE_OVERLAP',
  NOT_EMPLOYEE: 'abs.err.NOT_EMPLOYEE',
  INVALID_RANGE: 'abs.err.INVALID_RANGE',
  MINUTES_NOT_ALLOWED: 'abs.err.MINUTES_NOT_ALLOWED',
  PROTOCOL_NOT_ALLOWED: 'abs.err.PROTOCOL_NOT_ALLOWED',
  INVALID_PROTOCOL: 'abs.err.INVALID_PROTOCOL',
  NOT_REQUESTED: 'abs.err.NOT_REQUESTED',
  NOT_ACTIVE: 'abs.err.NOT_ACTIVE',
  ABSENCES_OFF: 'abs.err.ABSENCES_OFF',
  // Командировките (инв. 93).
  TRASFERTE_OFF: 'trf.err.TRASFERTE_OFF',
  DEPOT_MISSING: 'trf.err.DEPOT_MISSING',
};

export const payErrorKey = (e: unknown): MessageKey =>
  e instanceof ApiError ? (ERRORS[e.code] ?? errorKey(e)) : errorKey(e);
