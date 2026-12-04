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
export type PayCodes = Record<PayItem, string>;

export const ITEM_FIELD: Record<PayItem, keyof DayRow & `${string}Min`> = {
  ORDINARY: 'ordinaryMin',
  OVERTIME: 'overtimeMin',
  NIGHT: 'nightMin',
  HOLIDAY: 'holidayMin',
  SUNDAY: 'sundayMin',
  AVAILABLE: 'availableMin',
};
