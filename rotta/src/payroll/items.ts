import type { AbsenceKind } from '../domain/worktime/absence.js';
import type { DayRow } from '../domain/worktime/compute.js';

/** Перата на заплатата (SPEC инв. 91) и полето на деня, от което идват минутите. Кодовете им дава консултантът. */

export const PAY_ITEMS = [
  'ORDINARY',
  'OVERTIME',
  'NIGHT',
  'HOLIDAY',
  'SUNDAY',
  'AVAILABLE',
] as const;
type PayItem = (typeof PAY_ITEMS)[number];
/** Кодовете на перата на работата и на видовете отсъствие (SPEC инв. 92). */
export type PayCodes = Record<PayItem | AbsenceKind, string>;

export const ITEM_FIELD: Record<PayItem, keyof DayRow & `${string}Min`> = {
  ORDINARY: 'ordinaryMin',
  OVERTIME: 'overtimeMin',
  NIGHT: 'nightMin',
  HOLIDAY: 'holidayMin',
  SUNDAY: 'sundayMin',
  AVAILABLE: 'availableMin',
};
