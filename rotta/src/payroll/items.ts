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

/**
 * Командировъчните дни по лента (SPEC инв. 93): Италия и чужбина, 6–12, 12–18, 18–24 ч; `TRF_VER` — денят е
 * командировка, но лентата не стига за перото (решава консултантът).
 */
export const TRASFERTA_ITEMS = [
  'TRF_IT_1',
  'TRF_IT_2',
  'TRF_IT_3',
  'TRF_EST_1',
  'TRF_EST_2',
  'TRF_EST_3',
  'TRF_VER',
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
 * Перото на командировъчния ден (SPEC инв. 93): по лентата, изцяло в Италия или изцяло в чужбина. Ден за проверка
 * (смесен, неизвестно място, връщане посред деня, хранене в базата, G1) не изчезва от файла — отива в `TRF_VER`.
 */
export function trasfertaItemOf(
  t: Pick<TrasfertaDay, 'band' | 'awayMin' | 'abroadMin' | 'verify'>,
): TrasfertaItem | null {
  if (!t.band) return null;
  if (t.verify) return 'TRF_VER';
  if (t.abroadMin === 0) return `TRF_IT_${BAND_NO[t.band]}`;
  if (t.abroadMin === t.awayMin) return `TRF_EST_${BAND_NO[t.band]}`;
  return 'TRF_VER';
}
