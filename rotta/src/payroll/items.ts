import type { AbsenceKind } from '../domain/worktime/absence.js';
import type { DayRow } from '../domain/worktime/compute.js';
import type { TrasfertaDay } from '../domain/worktime/trasferta.js';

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

/** Командировъчните дни по лента (SPEC инв. 93): Италия и чужбина, 6–12, 12–18, 18–24 ч. */
export const TRASFERTA_ITEMS = [
  'TRF_IT_1',
  'TRF_IT_2',
  'TRF_IT_3',
  'TRF_EST_1',
  'TRF_EST_2',
  'TRF_EST_3',
] as const;
export type TrasfertaItem = (typeof TRASFERTA_ITEMS)[number];

/** Кодовете на перата на работата, на видовете отсъствие (SPEC инв. 92) и на командировките (инв. 93). */
export type PayCodes = Record<PayItem | AbsenceKind | TrasfertaItem, string>;

export const ITEM_FIELD: Record<PayItem, keyof DayRow & `${string}Min`> = {
  ORDINARY: 'ordinaryMin',
  OVERTIME: 'overtimeMin',
  NIGHT: 'nightMin',
  HOLIDAY: 'holidayMin',
  SUNDAY: 'sundayMin',
  AVAILABLE: 'availableMin',
};

const BAND_NO = { B6_12: 1, B12_18: 2, B18_24: 3 } as const;

/**
 * Перото на командировъчния ден (SPEC инв. 93): по лентата, изцяло в Италия или изцяло в чужбина. Смесен ден без
 * минутите от офиса няма перо — решава консултантът по листа.
 */
export function trasfertaItemOf(
  t: Pick<TrasfertaDay, 'band' | 'awayMin' | 'abroadMin'>,
): TrasfertaItem | null {
  if (!t.band || t.abroadMin === null) return null;
  if (t.abroadMin === 0) return `TRF_IT_${BAND_NO[t.band]}`;
  if (t.abroadMin === t.awayMin) return `TRF_EST_${BAND_NO[t.band]}`;
  return null;
}
