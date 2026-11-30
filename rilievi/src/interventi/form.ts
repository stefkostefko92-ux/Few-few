import { z } from 'zod';
import {
  choiceParser,
  dateParser,
  decimalParser,
  digitsParser,
  ERROR_CODES,
  textParser,
  type FieldErrorCode,
  type FieldErrors,
  type FormValues,
} from '../schede/field-parsers.js';
import { dayFromDate } from '../time.js';
import {
  ESITI,
  lavoriDalForm,
  lavoriInForm,
  lavoriSalvati,
  MAX_INDICE,
  MOTIVI,
  TROVATO,
  type Esito,
  type Lavoro,
  type Motivo,
  type Trovato,
} from './lavori.js';

/**
 * Формата на черновата на „Rapporto di intervento“ (lavori.ts): денят и часовете, техниците, уредбата, поводът и
 * заварената уредба, редовете с работата, изходът, пробите, часовете на труда и бележката към клиента. Подписите и
 * имената не са тук — слагат се само с потвърждението, върху окончателния лист (conferma.ts). Всичко от външния свят
 * минава оттук (zod); грешките са кодовете на картата (`scheda.error.<код>`) и тези на редовете.
 */

const ORE = { min: 0, max: 9999 };
const ORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Часът по избор: `HH:MM` (както `<input type="time">`), празно — null. */
const oraParser = () =>
  z.preprocess(
    (value) => (value === undefined || value === null ? '' : value),
    z
      .string({ error: 'invalid' })
      .transform((value) => value.trim())
      .pipe(z.union([z.literal(''), z.string().regex(ORA, 'invalid')]))
      .transform((value) => (value === '' ? null : value)),
  );

const headSchema = z.object({
  data: dateParser(),
  oraArrivo: oraParser(),
  oraFine: oraParser(),
  tecnici: textParser({ kind: 'textarea', maxLength: 300 }),
  indirizzo: textParser({ kind: 'text', maxLength: 200 }),
  citta: textParser({ kind: 'text', maxLength: 120 }),
  matricola: textParser({ kind: 'text', maxLength: 40 }),
  numeroImpianto: digitsParser({ maxLength: 20 }),
  motivo: choiceParser<Motivo>(MOTIVI),
  segnalazione: textParser({ kind: 'textarea', maxLength: 500 }),
  trovato: choiceParser<Trovato>(TROVATO),
  esito: choiceParser<Esito>(ESITI),
  note: textParser({ kind: 'textarea', maxLength: 1000 }),
  oreTecnico: decimalParser(ORE),
  oreTotali: decimalParser(ORE),
});

export interface InterventoData extends z.infer<typeof headSchema> {
  prove: boolean;
  lavori: Lavoro[];
}

export const HEAD_KEYS = Object.keys(headSchema.shape) as Array<keyof typeof headSchema.shape>;

export function parseIntervento(
  body: unknown,
): { ok: true; data: InterventoData } | { ok: false; errors: FieldErrors } {
  const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const errors: FieldErrors = {};
  const head = headSchema.safeParse(Object.fromEntries(HEAD_KEYS.map((key) => [key, raw[key]])));
  if (!head.success) {
    for (const issue of head.error.issues) {
      const key = String(issue.path[0] ?? 'data');
      if (!errors[key])
        errors[key] = (
          ERROR_CODES.has(issue.message) ? issue.message : 'invalid'
        ) as FieldErrorCode;
    }
  }
  if (
    head.success &&
    head.data.oraArrivo &&
    head.data.oraFine &&
    head.data.oraFine < head.data.oraArrivo
  )
    errors.oraFine = 'range';
  const prove = raw.prove;
  if (prove !== undefined && prove !== 'si') errors.prove = 'invalid';
  const lavori = lavoriDalForm(raw);
  if (!lavori.ok)
    for (const [key, code] of Object.entries(lavori.errors))
      errors[key] = (code === 'troppi' ? 'range' : code) as FieldErrorCode;
  if (!head.success || !lavori.ok || Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, data: { ...head.data, prove: prove === 'si', lavori: lavori.lavori } };
}

type Ore = { toString(): string } | null;

/** Записаната чернова във вида на формата (за „Modifica“). */
export function formValuesFromIntervento(row: {
  data: Date;
  oraArrivo: string | null;
  oraFine: string | null;
  tecnici: string | null;
  indirizzo: string | null;
  citta: string | null;
  matricola: string | null;
  numeroImpianto: string | null;
  motivo: string | null;
  segnalazione: string | null;
  trovato: string | null;
  lavori: unknown;
  esito: string | null;
  prove: boolean;
  oreTecnico: Ore;
  oreTotali: Ore;
  note: string | null;
}): FormValues {
  return {
    data: dayFromDate(row.data),
    oraArrivo: row.oraArrivo ?? '',
    oraFine: row.oraFine ?? '',
    tecnici: row.tecnici ?? '',
    indirizzo: row.indirizzo ?? '',
    citta: row.citta ?? '',
    matricola: row.matricola ?? '',
    numeroImpianto: row.numeroImpianto ?? '',
    motivo: row.motivo ?? '',
    segnalazione: row.segnalazione ?? '',
    trovato: row.trovato ?? '',
    esito: row.esito ?? '',
    note: row.note ?? '',
    prove: row.prove ? 'si' : '',
    oreTecnico: ore(row.oreTecnico),
    oreTotali: ore(row.oreTotali),
    ...lavoriInForm(lavoriSalvati(row.lavori)),
  };
}

/** „1.50“ → „1,5“; цели часове — без дробна част. */
function ore(value: Ore): string {
  if (!value) return '';
  const n = Number(value.toString());
  return Number.isFinite(n) ? String(n).replace('.', ',') : '';
}

/**
 * Пратеното от формата за повторно показване при грешка: само низове, само имената на формата.
 */
export function formValuesDalBody(body: unknown): FormValues {
  const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const text = (value: unknown): string => (typeof value === 'string' ? value.slice(0, 2000) : '');
  const out: FormValues = {};
  for (const key of [...HEAD_KEYS, 'prove', 'azienda']) out[key] = text(raw[key]);
  for (let i = 0; i < MAX_INDICE; i += 1)
    for (const campo of ['parte', 'azione', 'descrizione', 'quantita'])
      out[`l-${i}-${campo}`] = text(raw[`l-${i}-${campo}`]);
  return out;
}
