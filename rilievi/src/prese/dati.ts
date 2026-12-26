import { dateFromDay } from '../time.js';
import {
  CAMPI_ANOMALIA,
  CAMPI_DATI,
  CONTROLLI,
  MAX_ANOMALIE,
  MAX_NOTA_CONTROLLO,
  PRIORITA,
  SCALE,
  type Priorita,
} from './campi.js';

/**
 * Записаното в `dati` и `anomalie` на поемането, прочетено с недоверие (campi.ts е мярката): само познатите
 * ключове, стойности от вида си и в тавана си. Каквото не минава — не се показва, не се подписва и не влиза в
 * PDF-а. Колоните (клиентът, адресът…) не са тук: в `dati` те не значат нищо.
 */

/** Ред за контрол: изборът от скалата (`e`) и бележката (`n`); празното не се пази. */
export interface ValoreControllo {
  e?: string;
  n?: string;
}
export type ValoreDato = string | string[] | ValoreControllo;
export type DatiPresa = Record<string, ValoreDato>;

export interface Anomalia {
  zona?: string;
  anomalia: string;
  priorita?: Priorita;
  azione?: string;
  termine?: string;
}

/** Денят като `YYYY-MM-DD`, истински и в границите на формата на картата. */
export function giornoValido(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = dateFromDay(value);
  return (
    !Number.isNaN(d.getTime()) &&
    d.toISOString().startsWith(value) &&
    value >= '1950-01-01' &&
    value <= '2099-12-31'
  );
}

const oggetto = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
const testoIn = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value !== '' && value.length <= max ? value : null;
const incluso = (list: readonly string[], value: unknown): value is string =>
  typeof value === 'string' && list.includes(value);

export function datiSalvati(json: unknown): DatiPresa {
  const raw = oggetto(json);
  if (!raw) return {};
  const out: DatiPresa = {};
  for (const campo of CAMPI_DATI) {
    const value = raw[campo.k];
    switch (campo.tipo) {
      case 'testo':
      case 'nota': {
        const t = testoIn(value, campo.max);
        if (t !== null) out[campo.k] = t;
        break;
      }
      case 'data':
        if (typeof value === 'string' && giornoValido(value)) out[campo.k] = value;
        break;
      case 'scelta':
        if (incluso(campo.opzioni, value)) out[campo.k] = value;
        break;
      case 'spunte': {
        if (!Array.isArray(value)) break;
        const scelte = campo.opzioni.filter((o) => value.includes(o));
        if (scelte.length) out[campo.k] = scelte;
        break;
      }
    }
  }
  for (const controllo of CONTROLLI) {
    const value = oggetto(raw[controllo.k]);
    if (!value) continue;
    const entry: ValoreControllo = {};
    if (incluso(SCALE[controllo.scala], value.e)) entry.e = value.e;
    const n = testoIn(value.n, MAX_NOTA_CONTROLLO);
    if (n !== null) entry.n = n;
    if (entry.e !== undefined || entry.n !== undefined) out[controllo.k] = entry;
  }
  return out;
}

export function anomalieSalvate(json: unknown): Anomalia[] {
  if (!Array.isArray(json)) return [];
  const out: Anomalia[] = [];
  for (const item of json) {
    if (out.length >= MAX_ANOMALIE) break;
    const raw = oggetto(item);
    const anomalia = raw && testoIn(raw.anomalia, CAMPI_ANOMALIA.anomalia);
    if (!raw || !anomalia) continue;
    const riga: Anomalia = { anomalia };
    const zona = testoIn(raw.zona, CAMPI_ANOMALIA.zona);
    if (zona !== null) riga.zona = zona;
    if (incluso(PRIORITA, raw.priorita)) riga.priorita = raw.priorita as Priorita;
    const azione = testoIn(raw.azione, CAMPI_ANOMALIA.azione);
    if (azione !== null) riga.azione = azione;
    const termine = testoIn(raw.termine, CAMPI_ANOMALIA.termine);
    if (termine !== null) riga.termine = termine;
    out.push(riga);
  }
  return out;
}
