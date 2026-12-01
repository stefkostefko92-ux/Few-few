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
  documentiSalvati,
  DOCUMENTI,
  ESITI_VERBALE,
  MAX_RISERVE,
  PARTI_VERBALE,
  partiDalForm,
  partiSalvate,
  type DocumentiVerbale,
  type EsitoVerbale,
  type PartiVerbale,
} from './voci.js';

/**
 * Формата на черновата на протокола (voci.ts): главата (дата, адрес, номерът на бона), частите на уредбата с
 * докъде са предадени и бележка, предадените документи, изходът и резервите. Подписите и имената не са тук —
 * слагат се само с потвърждението (conferma.ts на протокола). Всичко от външния свят минава оттук (zod);
 * грешките са кодовете на картата (`scheda.error.<код>`).
 */
export const MAX_INDIRIZZO = 200;
export const MAX_BUONO = 60;

const headSchema = z.object({
  data: dateParser(),
  indirizzo: textParser({ kind: 'text', maxLength: MAX_INDIRIZZO }),
  buono: textParser({ kind: 'text', maxLength: MAX_BUONO }),
  esito: choiceParser<EsitoVerbale>(ESITI_VERBALE),
  riserve: textParser({ kind: 'textarea', maxLength: MAX_RISERVE }),
});

export interface VerbaleData extends z.infer<typeof headSchema> {
  parti: PartiVerbale;
  documenti: DocumentiVerbale;
}

const HEAD_KEYS = Object.keys(headSchema.shape) as Array<keyof typeof headSchema.shape>;

export function parseVerbale(
  body: unknown,
): { ok: true; data: VerbaleData } | { ok: false; errors: FieldErrors } {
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
  // „Riconsegnato con riserve“ назовава резервите (ревюто на Кодаджията): без тях подписаният протокол би казал
  // „с резерви“, без да казва кои.
  if (head.success && head.data.esito === 'conRiserve' && head.data.riserve === null)
    errors.riserve = 'required';
  const parti = partiDalForm(raw);
  if (!parti.ok) Object.assign(errors, parti.errors);
  if (!head.success || !parti.ok || Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, data: { ...head.data, parti: parti.parti, documenti: parti.documenti } };
}

/** Записаната чернова във вида на формата (за „Modifica“). */
export function formValuesFromVerbale(row: {
  data: Date;
  indirizzo: string | null;
  buono: string | null;
  parti: unknown;
  documenti: unknown;
  esito: string | null;
  riserve: string | null;
}): FormValues {
  const out: FormValues = {
    data: dayFromDate(row.data),
    indirizzo: row.indirizzo ?? '',
    buono: row.buono ?? '',
    esito: row.esito ?? '',
    riserve: row.riserve ?? '',
  };
  const parti = partiSalvate(row.parti);
  for (const key of PARTI_VERBALE) {
    out[`p-${key}-stato`] = parti[key]?.s ?? '';
    out[`p-${key}-nota`] = parti[key]?.n ?? '';
  }
  const documenti = documentiSalvati(row.documenti);
  for (const key of DOCUMENTI) out[`d-${key}`] = documenti[key] ?? '';
  return out;
}

/** Пратеното от формата за повторно показване при грешка: само низове, само имената на формата. */
export function formValuesDalBody(body: unknown): FormValues {
  const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const text = (value: unknown): string => (typeof value === 'string' ? value.slice(0, 2000) : '');
  const out: FormValues = {};
  for (const key of [...HEAD_KEYS, 'azienda', 'scheda']) out[key] = text(raw[key]);
  for (const key of PARTI_VERBALE) {
    out[`p-${key}-stato`] = text(raw[`p-${key}-stato`]);
    out[`p-${key}-nota`] = text(raw[`p-${key}-nota`]);
  }
  for (const key of DOCUMENTI) out[`d-${key}`] = text(raw[`d-${key}`]);
  return out;
}

/**
 * Новият протокол от картата (собственикът, 5 ноември 2026): от картата идват само адресът и номерът на бона
 * (работната поръчка на огледа), датата е днешната — всичко друго пише и избира човекът.
 */
export function valoriDaScheda(
  scheda: { indirizzo: string | null; buonoLavoro: string | null },
  oggi: string,
): FormValues {
  return { data: oggi, indirizzo: scheda.indirizzo ?? '', buono: scheda.buonoLavoro ?? '' };
}
