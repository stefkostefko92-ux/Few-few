import { textParser } from '../schede/field-parsers.js';

/**
 * „Verbale di chiusura cantiere“, направен наново (собственикът, 30 ноември 2026 — „Sì, rifallo anche lui“, със
 * същата цел като рапорта и бона: нищо общо с хартиения лист, за да няма проблеми с авторско право). Всички думи
 * и подредбата са наши, без база:
 * - частите на уредбата, по които е работено (`PARTI_VERBALE`) — за всяка докъде е предадена (`STATI_PARTE`) и
 *   бележка;
 * - документите, предадени на комитента (`DOCUMENTI`) — „Sì / No / Non previsto“;
 * - изходът на предаването (`ESITI_VERBALE`) и резервите.
 * Ключовете са формата на записа и на отпечатъка: смяна на ключ обезсилва печатите на потвърдените протоколи.
 * Надписите са в речника (`verbali.parte.<ключ>`, `verbali.documento.<ключ>`).
 */

export const PARTI_VERBALE = [
  'macchinario',
  'quadro',
  'sospensione',
  'sicurezze',
  'porte',
  'cabina',
  'piani',
  'vano',
  'elettrico',
  'finiture',
] as const;
export type ParteVerbale = (typeof PARTI_VERBALE)[number];

export const STATI_PARTE = ['completo', 'riserva', 'nonPrevisto'] as const;
export type StatoParte = (typeof STATI_PARTE)[number];

export const DOCUMENTI = ['schemi', 'manuale', 'dichiarazione', 'certificati', 'chiavi'] as const;
export type Documento = (typeof DOCUMENTI)[number];

export const RISPOSTE = ['si', 'no', 'na'] as const;
export type Risposta = (typeof RISPOSTE)[number];

export const ESITI_VERBALE = ['consegnato', 'conRiserve', 'nonConsegnato'] as const;
export type EsitoVerbale = (typeof ESITI_VERBALE)[number];

export const MAX_NOTA = 300;
export const MAX_RISERVE = 1000;

/** Записаното за една част: докъде е предадена и бележката. Празното не се пази. */
export interface ValoreParte {
  s?: StatoParte;
  n?: string;
}
export type PartiVerbale = Partial<Record<ParteVerbale, ValoreParte>>;
export type DocumentiVerbale = Partial<Record<Documento, Risposta>>;

export type ErroreVoce = 'invalid' | 'tooLong' | 'option';

const NOTA = textParser({ kind: 'text', maxLength: MAX_NOTA });
const incluso = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

/**
 * Частите и документите от пратеното от формата: `p-<част>-stato`, `p-<част>-nota`, `d-<документ>`. Непознати
 * ключове не се четат; грешка — твърде дълга бележка, нещо различно от низ, непознат избор.
 */
export function partiDalForm(
  raw: Record<string, unknown>,
):
  | { ok: true; parti: PartiVerbale; documenti: DocumentiVerbale }
  | { ok: false; errors: Record<string, ErroreVoce> } {
  const parti: PartiVerbale = {};
  const documenti: DocumentiVerbale = {};
  const errors: Record<string, ErroreVoce> = {};
  for (const key of PARTI_VERBALE) {
    const value: ValoreParte = {};
    const stato = raw[`p-${key}-stato`];
    if (stato !== undefined && stato !== '') {
      if (incluso(STATI_PARTE, stato)) value.s = stato;
      else errors[`p-${key}-stato`] = 'option';
    }
    const nota = NOTA.safeParse(raw[`p-${key}-nota`]);
    if (!nota.success)
      errors[`p-${key}-nota`] = nota.error.issues[0]?.message === 'tooLong' ? 'tooLong' : 'invalid';
    else if (nota.data !== null) value.n = nota.data;
    if (value.s !== undefined || value.n !== undefined) parti[key] = value;
  }
  for (const key of DOCUMENTI) {
    const risposta = raw[`d-${key}`];
    if (risposta === undefined || risposta === '') continue;
    if (incluso(RISPOSTE, risposta)) documenti[key] = risposta;
    else errors[`d-${key}`] = 'option';
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, parti, documenti };
}

/**
 * Записаното в базата, прочетено с недоверие: само познатите ключове и стойности, бележките — низове в тавана.
 * Каквото не минава — не се показва, не се подписва и не влиза в PDF-а.
 */
export function partiSalvate(json: unknown): PartiVerbale {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return {};
  const raw = json as Record<string, unknown>;
  const out: PartiVerbale = {};
  for (const key of PARTI_VERBALE) {
    const value = raw[key];
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const { s, n } = value as Record<string, unknown>;
    const entry: ValoreParte = {};
    if (incluso(STATI_PARTE, s)) entry.s = s;
    if (typeof n === 'string' && n !== '' && n.length <= MAX_NOTA) entry.n = n;
    if (entry.s !== undefined || entry.n !== undefined) out[key] = entry;
  }
  return out;
}

export function documentiSalvati(json: unknown): DocumentiVerbale {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return {};
  const raw = json as Record<string, unknown>;
  const out: DocumentiVerbale = {};
  for (const key of DOCUMENTI) if (incluso(RISPOSTE, raw[key])) out[key] = raw[key] as Risposta;
  return out;
}
