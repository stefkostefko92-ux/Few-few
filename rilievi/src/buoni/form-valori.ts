import { lavoriDi, type ValoriScheda } from '../cartelli/da-scheda.js';
import type { FormValues } from '../schede/field-parsers.js';
import {
  CAMPI_LAVORO,
  CAMPI_MATERIALE,
  DATE_KEYS,
  HEAD_KEYS,
  ORE_KEYS,
  type BuonoData,
} from './form.js';
import { MAX_INDICE, VERIFICHE } from './voci.js';

/**
 * Стойностите на формата на „Buono di lavoro“ — записаният лист, пратеното при грешка, новият от картата —
 * и местата на редовете в тях (form.ts е разборът).
 */

/** Записаното във вида на формата (за „Modifica“): редовете на местата 0…n−1. */
export function formValuesDaBuono(data: BuonoData): FormValues {
  const out: FormValues = {};
  for (const key of HEAD_KEYS) {
    const value = data[key];
    out[key] = typeof value === 'boolean' ? (value ? 'si' : 'no') : (value ?? '');
  }
  for (const key of [...DATE_KEYS, ...ORE_KEYS]) out[key] = data[key] ?? '';
  data.lavori.forEach((l, i) => {
    out[`lav-${i}-id`] = l.id;
    out[`lav-${i}-parte`] = l.parte ?? '';
    out[`lav-${i}-descrizione`] = l.descrizione;
    out[`lav-${i}-stato`] = l.stato ?? '';
    out[`lav-${i}-data`] = l.data ?? '';
  });
  data.materiali.forEach((m, i) => {
    out[`mat-${i}-descrizione`] = m.descrizione;
    out[`mat-${i}-quantita`] = m.quantita ?? '';
    out[`mat-${i}-fornitore`] = m.fornitore ?? '';
  });
  for (const key of VERIFICHE) {
    out[`ver-${key}-esito`] = data.verifiche[key].esito ?? '';
    out[`ver-${key}-data`] = data.verifiche[key].data ?? '';
  }
  return out;
}

/** Пратеното за повторно показване при грешка: само низове, само имената на формата. */
export function formValuesDalBody(body: unknown): FormValues {
  const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const text = (value: unknown): string =>
    typeof value === 'string' ? value.slice(0, 70_000) : '';
  const out: FormValues = {};
  for (const key of [...HEAD_KEYS, ...DATE_KEYS, ...ORE_KEYS, 'azienda', 'scheda'])
    out[key] = text(raw[key]).slice(0, 4000);
  for (let i = 0; i < MAX_INDICE; i += 1) {
    for (const k of CAMPI_LAVORO) {
      const value = text(raw[`lav-${i}-${k}`]);
      if (value !== '') out[`lav-${i}-${k}`] = k === 'firma' ? value : value.slice(0, 2000);
    }
    for (const k of CAMPI_MATERIALE) {
      const value = text(raw[`mat-${i}-${k}`]);
      if (value !== '') out[`mat-${i}-${k}`] = value.slice(0, 2000);
    }
  }
  for (const key of VERIFICHE)
    for (const k of ['esito', 'data', 'firma'])
      out[`ver-${key}-${k}`] = text(raw[`ver-${key}-${k}`]);
  return out;
}

/** Местата на редовете във формата (подредени), от стойностите ѝ: `lav` — работата, `mat` — материалите. */
export function indiciRighe(values: FormValues, prefisso: 'lav' | 'mat'): number[] {
  const set = new Set<number>();
  const re = new RegExp(`^${prefisso}-(\\d+)-`);
  for (const key of Object.keys(values)) {
    const m = re.exec(key);
    if (m && Number(m[1]) < MAX_INDICE) set.add(Number(m[1]));
  }
  return [...set].sort((a, b) => a - b);
}

/**
 * Новият лист от картата (собственикът — „sì, da scheda o libero“): от картата идват номерът на бона,
 * матрикулата и адресът, а редовете с работа — работите, които картата казва (смяната на таблото, на
 * аргано… — само видимите полета със „Sì“), за да се попълни докъде са стигнали. Всичко друго пише човекът.
 */
export function valoriDaScheda(
  scheda: ValoriScheda & {
    indirizzo: string | null;
    matricola: string | null;
    buonoLavoro: string | null;
  },
): FormValues {
  const { sostituzione, installazione } = lavoriDi(scheda);
  const righe = [
    ...sostituzione.map((cosa) => `Sostituzione ${cosa}`),
    ...installazione.map((cosa) => `Installazione ${cosa}`),
  ];
  const out: FormValues = {
    numero: scheda.buonoLavoro ?? '',
    matricola: scheda.matricola ?? '',
    indirizzo: scheda.indirizzo ?? '',
  };
  righe.forEach((testo, i) => {
    out[`lav-${i}-descrizione`] = testo;
    out[`lav-${i}-stato`] = 'daFare';
  });
  return out;
}
