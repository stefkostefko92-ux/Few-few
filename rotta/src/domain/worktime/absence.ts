import { isHoliday } from './holidays.js';
import { weekdayOf } from './time.js';

/**
 * Отсъствията (SPEC инв. 92): видовете, правилата на записа и кой ден колко минути отсъствие носи. Чисто: без база
 * и без часовник. Видът е данни по чл. 9 GDPR — тук само се проверява; шифроването е в auth/crypto.
 */

export const ABSENCE_KINDS = [
  'FERIE',
  'PERMESSO',
  'EX_FESTIVITA',
  'MALATTIA',
  'INFORTUNIO',
  'CONGEDO',
  'ALTRO',
] as const;
export type AbsenceKind = (typeof ABSENCE_KINDS)[number];

/** Видовете, които шофьорът заявява (офисът решава). */
export const REQUEST_KINDS = ['FERIE', 'PERMESSO', 'EX_FESTIVITA'] as const;
/** Видовете, които шофьорът съобщава (не се одобряват); само те носят протокол на удостоверението. */
export const NOTICE_KINDS = ['MALATTIA', 'INFORTUNIO'] as const;

export const isAbsenceKind = (v: string): v is AbsenceKind =>
  (ABSENCE_KINDS as readonly string[]).includes(v);
const isNotice = (k: AbsenceKind): boolean => (NOTICE_KINDS as readonly string[]).includes(k);

/** Протоколът на удостоверението (PUC): само знаци, които не носят диагноза. */
export const PROTOCOL_RE = /^[A-Za-z0-9-]{4,30}$/;
export const ABSENCE_SPAN_MAX_DAYS = 366;
export const PART_DAY_MIN = 15;
export const PART_DAY_MAX = 600;

export type AbsenceProblem =
  'INVALID_RANGE' | 'MINUTES_NOT_ALLOWED' | 'PROTOCOL_NOT_ALLOWED' | 'INVALID_PROTOCOL';

interface AbsenceDraft {
  kind: AbsenceKind;
  fromDate: string;
  toDate: string;
  minutes: number | null;
  protocol: string | null;
}

const DAY_MS = 86_400_000;
const realDate = (d: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** Какво не е наред в записа; null — нищо. Еднакво за телефона (→ CONFLICT) и за офиса (→ 400). */
export function absenceProblem(a: AbsenceDraft): AbsenceProblem | null {
  if (!realDate(a.fromDate) || !realDate(a.toDate)) return 'INVALID_RANGE';
  const span = daysBetween(a.fromDate, a.toDate);
  if (span < 0 || span >= ABSENCE_SPAN_MAX_DAYS) return 'INVALID_RANGE';
  if (a.minutes !== null) {
    const partOk =
      span === 0 &&
      !isNotice(a.kind) &&
      Number.isInteger(a.minutes) &&
      a.minutes >= PART_DAY_MIN &&
      a.minutes <= PART_DAY_MAX;
    if (!partOk) return 'MINUTES_NOT_ALLOWED';
  }
  if (a.protocol !== null) {
    if (!isNotice(a.kind)) return 'PROTOCOL_NOT_ALLOWED';
    if (!PROTOCOL_RE.test(a.protocol)) return 'INVALID_PROTOCOL';
  }
  return null;
}

/** Работен ден: понеделник–петък (или –събота при 6 дни), без празниците на инв. 91. */
export function isWorkDay(date: string, workDaysPerWeek: 5 | 6, patronDay: string | null): boolean {
  const wd = weekdayOf(date);
  if (wd === 0 || (wd === 6 && workDaysPerWeek === 5)) return false;
  return !isHoliday(date, patronDay);
}

/** Минутите на цял ден отсъствие: седмичните нормални, разделени на работните дни, закръглени. */
export const fullDayMin = (weeklyNormalMin: number, workDaysPerWeek: 5 | 6): number =>
  Math.round(weeklyNormalMin / workDaysPerWeek);

/** Одобреното отсъствие за сметката: без вида — той не трябва на сметката и не влиза в снимката. */
export interface ApprovedAbsence {
  id: string;
  fromDate: string;
  toDate: string;
  /** Част от деня; null — цял ден. */
  minutes: number | null;
}

export interface AbsenceDay {
  id: string;
  date: string;
  minutes: number;
  full: boolean;
}

/** Дните от `dates`, които одобрените отсъствия покриват, с минутите им (почивните и празниците — без). */
export function absenceDays(
  absences: readonly ApprovedAbsence[],
  dates: readonly string[],
  c: { weeklyNormalMin: number; workDaysPerWeek: 5 | 6; patronDay: string | null },
): Map<string, AbsenceDay> {
  const out = new Map<string, AbsenceDay>();
  const full = fullDayMin(c.weeklyNormalMin, c.workDaysPerWeek);
  for (const date of dates) {
    if (!isWorkDay(date, c.workDaysPerWeek, c.patronDay)) continue;
    const a = absences.find((x) => x.fromDate <= date && date <= x.toDate);
    if (!a) continue;
    out.set(date, { id: a.id, date, minutes: a.minutes ?? full, full: a.minutes === null });
  }
  return out;
}
