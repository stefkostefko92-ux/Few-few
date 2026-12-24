import type { AbsenceKind } from '../../domain/worktime/absence.js';
import type { Correction } from '../driver-month.js';

/** Надписите на месечния лист (SPEC инв. 91–93) — на италиански, както ги чете консултантът. */

export const rome = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome',
  dateStyle: 'short',
  timeStyle: 'short',
});
export const hm = (min: number): string =>
  min > 0 ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}` : '';
export const dayIt = (d: string): string => d.split('-').reverse().join('/');
export const WEEKDAY = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
export const SOURCE: Record<string, string> = {
  TACHO: 'Tach.',
  APP: 'App',
  MIXED: 'Misto',
  OFFICE: 'Uff.',
};
export const WARNING: Record<string, string> = {
  OPEN_SHIFT: 'turno aperto',
  LONG_SHIFT: 'turno >15h',
  PUNCH_TACHO_MISMATCH: 'app≠tach.',
  NEGATIVE_ADJUSTED: 'rettifica<0',
  NO_BREAK_6H: '>6h senza pausa',
  SHORT_BREAK: 'pausa breve',
  NIGHT_OVER_10H: 'notte >10h',
  WEEK_OVER_60: '>60h sett.',
  AVG_OVER_48: 'media >48h',
  OVERTIME_YEAR_165: '>165h straord.',
  ABSENCE_WITH_WORK: 'assenza+lavoro',
};

const KIND: Record<string, string> = {
  START: 'inizio turno',
  BREAK_START: 'inizio pausa',
  BREAK_END: 'fine pausa',
  END: 'fine turno',
};
const CORRECTION: Record<Correction['type'], string> = {
  PUNCH_ADDED: 'Timbratura inserita dall’ufficio',
  PUNCH_VOIDED: 'Timbratura annullata',
  ADJUSTMENT: 'Rettifica',
  ADJUSTMENT_VOIDED: 'Rettifica annullata',
};
const CATEGORY: Record<string, string> = { WORK: 'lavoro', AVAILABLE: 'disponibilità' };
export const ABSENCE: Record<AbsenceKind, string> = {
  FERIE: 'Ferie',
  PERMESSO: 'Permesso',
  EX_FESTIVITA: 'Ex fest.',
  MALATTIA: 'Malattia',
  INFORTUNIO: 'Infortunio',
  CONGEDO: 'Congedo',
  ALTRO: 'Altro',
};
const signedHm = (min: number): string => `${min < 0 ? '−' : '+'}${hm(Math.abs(min)) || '0:00'}`;
const hhmm = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome',
  hour: '2-digit',
  minute: '2-digit',
});

export function correctionLine(c: Correction): string {
  const what =
    c.punchKind && c.at
      ? `${KIND[c.punchKind] ?? c.punchKind} ${hhmm.format(c.at)}`
      : `${CATEGORY[c.category ?? ''] ?? ''} ${signedHm(c.minutes ?? 0)}`;
  return `${dayIt(c.date).slice(0, 5)} · ${CORRECTION[c.type]}: ${what.trim()} — ${c.reason}`;
}
