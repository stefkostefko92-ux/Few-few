import { nextStage } from './deadlines.js';

/**
 * Сервизът (SPEC инв. 94) — чиста логика: видовете на записа, таванът на снимките и сроковете по километри
 * (напомняне при 1000 км преди и при достигането, всеки праг веднъж).
 */
export const MAINTENANCE_KINDS = [
  'TAGLIANDO',
  'GOMME',
  'FRENI',
  'REVISIONE',
  'TACHIGRAFO',
  'RIPARAZIONE',
  'SINISTRO',
  'ALTRO',
] as const;
export type MaintenanceKind = (typeof MAINTENANCE_KINDS)[number];

export const MAX_PHOTOS = 5;
export const KM_SOON = 1000;
export const KM_STAGES = [KM_SOON, 0] as const;
export type KmStage = (typeof KM_STAGES)[number];

/** Кой праг по километри трябва да се прати; `kmLeft` е dueKm минус последното показание. */
export const needsKmReminder = (kmLeft: number, reminded: number | null): KmStage | null =>
  nextStage(kmLeft, KM_STAGES, reminded);

/** Новият срок по километри след „Fatto“: последното показание + repeatKm; без едно от двете — няма. */
export const nextDueKm = (odometerKm: number | null, repeatKm: number | null): number | null =>
  odometerKm === null || repeatKm === null ? null : odometerKm + repeatKm;

/** Колко км остават до срока; null без срок по км или без показание. */
export const kmLeftOf = (dueKm: number | null, odometerKm: number | null): number | null =>
  dueKm === null || odometerKm === null ? null : dueKm - odometerKm;
