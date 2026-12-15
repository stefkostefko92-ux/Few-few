import { romeDate } from './deadlines.js';

/**
 * Кога сигналът към телефона е спешен (SPEC инв. 87). HIGH само когато телефонът ще покаже известие
 * (android/SPEC инв. 34) — иначе Google сваля приоритета на приложението и сигналите закъсняват в Doze.
 */

export type PushPriority = 'HIGH' | 'NORMAL';
export type TripStatusName = 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

/** Курсът преди и след записа — каквото трябва, за да се реши кой шофьор ще види известие. */
export interface TripChange {
  created: boolean;
  beforeDriverId: string | null;
  afterDriverId: string | null;
  /** Денят на курса (`@db.Date`, полунощ UTC). */
  date: Date;
  status: TripStatusName;
}

const OPEN: ReadonlySet<TripStatusName> = new Set(['PLANNED', 'IN_PROGRESS']);

function nextDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Денят е днес или утре по часа на Рим — както телефонът в Италия брои „днес“ и „утре“. */
export function isNearDay(day: Date, now: Date): boolean {
  const today = romeDate(now);
  const iso = day.toISOString().slice(0, 10);
  return iso === today || iso === nextDay(today);
}

/**
 * Дали шофьорът ще види известие за тази промяна: нов за него отворен курс (за всяка дата) или промяна на
 * курса му за днес или утре, освен приключен. Предишният шофьор на преместен курс — не.
 */
export function urgentFor(driverId: string, c: TripChange, now: Date): boolean {
  if (driverId !== c.afterDriverId) return false;
  if (c.created || c.beforeDriverId !== c.afterDriverId) return OPEN.has(c.status);
  return c.status !== 'COMPLETED' && isNearDay(c.date, now);
}

/** Отворено приложение вече е получило сигнала по SSE (инв. 79): за него NORMAL е достатъчен. */
export function pushPriority(urgent: boolean, live: boolean): PushPriority {
  return urgent && !live ? 'HIGH' : 'NORMAL';
}

/** Кодът на грешката за базата (CHECK) и мастър панела: главни букви, цифри и „_“, до 40 знака. */
export function pushErrorCode(raw: string): string {
  return (
    raw
      .toUpperCase()
      .replace(/[^A-Z0-9_]/g, '')
      .slice(0, 40) || 'UNKNOWN'
  );
}
