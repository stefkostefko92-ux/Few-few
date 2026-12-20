import { z } from 'zod';
import {
  choiceParser,
  dateParser,
  ERROR_CODES,
  textParser,
  type FieldErrorCode,
  type FieldErrors,
  type FormValues,
} from '../schede/field-parsers.js';
import { dayFromDate } from '../time.js';
import {
  CAMPI,
  CAMPI_ANOMALIA,
  CONTROLLI,
  ESITI_CON_SINTESI,
  isColonna,
  MAX_ANOMALIE,
  MAX_NOTA_CONTROLLO,
  PRIORITA,
  SCALE,
  type Campo,
  type Esito,
} from './campi.js';
import {
  anomalieSalvate,
  datiSalvati,
  giornoValido,
  type Anomalia,
  type DatiPresa,
  type ValoreControllo,
} from './dati.js';

/**
 * Формата на черновата на поемането: всичко от външния свят минава оттук (zod, по списъка в campi.ts); грешките
 * са кодовете на картата (`scheda.error.<код>`). Имената във формата: полето — ключът му (отметките — повторен
 * ключ), редът за контрол — `c-<ключ>-e` (изборът) и `c-<ключ>-n` (бележката), редът от регистъра на
 * аномалиите — `a-<1…20>-<zona|anomalia|priorita|azione|termine>`. Подписите не са тук — само с потвърждението.
 */

export interface PresaData {
  data: Date;
  cliente: string | null;
  indirizzo: string | null;
  matricola: string | null;
  numeroImpianto: string | null;
  esito: Esito | null;
  dati: DatiPresa;
  anomalie: Anomalia[];
}

type Parser = z.ZodType<unknown>;

/** Незадължителна дата: празното е null, иначе денят като низ (в `dati`). */
const dataFacoltativa = z.preprocess(
  (value) => (value === undefined ? '' : value),
  z
    .string({ error: 'invalid' })
    .transform((value) => value.trim())
    .refine((value) => value === '' || giornoValido(value), 'invalidDate')
    .transform((value) => (value === '' ? null : value)),
);

/** Отметките: един низ или повторен ключ; само опциите на списъка, в реда му, без повторения. */
function spunteParser(opzioni: readonly string[]): Parser {
  return z.preprocess(
    (value) => (value === undefined ? [] : typeof value === 'string' ? [value] : value),
    z
      .array(z.string({ error: 'invalid' }), { error: 'invalid' })
      .max(opzioni.length * 2, 'invalid')
      .refine((values) => values.every((v) => v === '' || opzioni.includes(v)), 'option')
      .transform((values) => opzioni.filter((o) => values.includes(o)))
      .transform((values) => (values.length ? values : null)),
  );
}

function parserDi(campo: Campo): Parser {
  switch (campo.tipo) {
    case 'testo':
      return textParser({ kind: 'text', maxLength: campo.max });
    case 'nota':
      return textParser({ kind: 'textarea', maxLength: campo.max });
    case 'data':
      return campo.k === 'data' ? dateParser() : dataFacoltativa;
    case 'scelta':
      return choiceParser(campo.opzioni);
    case 'spunte':
      return spunteParser(campo.opzioni);
  }
}

const PARSER = new Map(CAMPI.map((c) => [c.k, parserDi(c)]));
const NOTA_CONTROLLO = textParser({ kind: 'text', maxLength: MAX_NOTA_CONTROLLO });
const SCALA_PARSER = {
  esito: choiceParser(SCALE.esito),
  presenza: choiceParser(SCALE.presenza),
} as const;
const PRIORITA_PARSER = choiceParser(PRIORITA);
const TESTI_ANOMALIA = Object.fromEntries(
  Object.entries(CAMPI_ANOMALIA).map(([k, max]) => [
    k,
    textParser({ kind: 'text', maxLength: max }),
  ]),
);
const CHIAVI_ANOMALIA = ['zona', 'anomalia', 'priorita', 'azione', 'termine'] as const;

function codice(error: z.ZodError): FieldErrorCode {
  const message = error.issues[0]?.message ?? 'invalid';
  return (ERROR_CODES.has(message) ? message : 'invalid') as FieldErrorCode;
}

function leggi(parser: Parser, value: unknown, key: string, errors: FieldErrors): unknown {
  const r = parser.safeParse(value);
  if (r.success) return r.data;
  errors[key] = codice(r.error);
  return undefined;
}

function leggiAnomalie(raw: Record<string, unknown>, errors: FieldErrors): Anomalia[] {
  const out: Anomalia[] = [];
  for (let i = 1; i <= MAX_ANOMALIE; i++) {
    const valori: Partial<Record<(typeof CHIAVI_ANOMALIA)[number], string>> = {};
    let vuota = true;
    for (const k of CHIAVI_ANOMALIA) {
      const parser = k === 'priorita' ? PRIORITA_PARSER : TESTI_ANOMALIA[k]!;
      const value = leggi(parser, raw[`a-${i}-${k}`], `a-${i}-${k}`, errors);
      if (typeof value === 'string') {
        valori[k] = value;
        vuota = false;
      } else if (value === undefined) vuota = false;
    }
    if (vuota) continue;
    if (!valori.anomalia) {
      if (!errors[`a-${i}-anomalia`]) errors[`a-${i}-anomalia`] = 'required';
      continue;
    }
    const riga: Anomalia = { anomalia: valori.anomalia };
    if (valori.zona) riga.zona = valori.zona;
    if (valori.priorita) riga.priorita = valori.priorita as Anomalia['priorita'];
    if (valori.azione) riga.azione = valori.azione;
    if (valori.termine) riga.termine = valori.termine;
    out.push(riga);
  }
  return out;
}

export function parsePresa(
  body: unknown,
): { ok: true; data: PresaData } | { ok: false; errors: FieldErrors } {
  const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const errors: FieldErrors = {};
  const valori = new Map<string, unknown>();
  for (const campo of CAMPI) {
    const value = leggi(PARSER.get(campo.k)!, raw[campo.k], campo.k, errors);
    if (value !== undefined && value !== null) valori.set(campo.k, value);
  }
  const dati: DatiPresa = {};
  for (const campo of CAMPI) {
    const value = valori.get(campo.k);
    if (value !== undefined && !isColonna(campo.k)) dati[campo.k] = value as string | string[];
  }
  for (const controllo of CONTROLLI) {
    const entry: ValoreControllo = {};
    const e = leggi(
      SCALA_PARSER[controllo.scala],
      raw[`c-${controllo.k}-e`],
      `c-${controllo.k}-e`,
      errors,
    );
    const n = leggi(NOTA_CONTROLLO, raw[`c-${controllo.k}-n`], `c-${controllo.k}-n`, errors);
    if (typeof e === 'string') entry.e = e;
    if (typeof n === 'string') entry.n = n;
    if (entry.e !== undefined || entry.n !== undefined) dati[controllo.k] = entry;
  }
  // Поемане с резерви, спряно или отказано казва защо; спряната уредба — защо е спряна (решението и мерките).
  const esito = valori.get('esito') as Esito | undefined;
  if (esito && ESITI_CON_SINTESI.includes(esito) && !valori.has('sintesi') && !errors.sintesi)
    errors.sintesi = 'required';
  if (
    valori.get('statoImpianto') === 'fermato' &&
    !valori.has('motivazione') &&
    !errors.motivazione
  )
    errors.motivazione = 'required';
  const anomalie = leggiAnomalie(raw, errors);
  if (Object.keys(errors).length) return { ok: false, errors };
  const testo = (k: string): string | null => (valori.get(k) as string | undefined) ?? null;
  return {
    ok: true,
    data: {
      data: valori.get('data') as Date,
      cliente: testo('cliente'),
      indirizzo: testo('indirizzo'),
      matricola: testo('matricola'),
      numeroImpianto: testo('numeroImpianto'),
      esito: esito ?? null,
      dati,
      anomalie,
    },
  };
}

/** Записаната чернова във вида на формата (за „Modifica“); `dati` и `anomalie` — прочетени с недоверие. */
export function formValuesFromPresa(row: {
  data: Date;
  cliente: string | null;
  indirizzo: string | null;
  matricola: string | null;
  numeroImpianto: string | null;
  esito: string | null;
  dati: unknown;
  anomalie: unknown;
}): FormValues {
  const out: FormValues = {
    data: dayFromDate(row.data),
    cliente: row.cliente ?? '',
    indirizzo: row.indirizzo ?? '',
    matricola: row.matricola ?? '',
    numeroImpianto: row.numeroImpianto ?? '',
    esito: row.esito ?? '',
  };
  const dati = datiSalvati(row.dati);
  for (const campo of CAMPI) {
    const value = dati[campo.k];
    if (typeof value === 'string' || Array.isArray(value)) out[campo.k] = value;
  }
  for (const controllo of CONTROLLI) {
    const value = dati[controllo.k];
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    if (value.e) out[`c-${controllo.k}-e`] = value.e;
    if (value.n) out[`c-${controllo.k}-n`] = value.n;
  }
  anomalieSalvate(row.anomalie).forEach((riga, i) => {
    for (const k of CHIAVI_ANOMALIA) {
      const value = riga[k];
      if (value) out[`a-${i + 1}-${k}`] = value;
    }
  });
  return out;
}

/** Пратеното от формата за повторно показване при грешка: само низове (и списъци за отметките), само имената на формата. */
export function formValuesDalBody(body: unknown): FormValues {
  const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const text = (value: unknown): string => (typeof value === 'string' ? value.slice(0, 2000) : '');
  const out: FormValues = {};
  for (const key of ['azienda', 'scheda']) out[key] = text(raw[key]);
  for (const campo of CAMPI) {
    const value = raw[campo.k];
    if (campo.tipo === 'spunte')
      out[campo.k] = (Array.isArray(value) ? value : [value])
        .map(text)
        .filter(Boolean)
        .slice(0, 20);
    else out[campo.k] = text(value);
  }
  for (const controllo of CONTROLLI)
    for (const s of ['e', 'n']) out[`c-${controllo.k}-${s}`] = text(raw[`c-${controllo.k}-${s}`]);
  for (let i = 1; i <= MAX_ANOMALIE; i++)
    for (const k of CHIAVI_ANOMALIA) out[`a-${i}-${k}`] = text(raw[`a-${i}-${k}`]);
  return out;
}

export { valoriDaScheda } from './da-scheda.js';
