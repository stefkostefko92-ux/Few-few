import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { normalizeSearch } from '../schede/search.js';
import { dateFromDay, dayFromDate } from '../time.js';
import type { BuonoData, Lavoro, Materiale, Verifica } from './form.js';
import {
  ESITI,
  ID_RIGA,
  MAX,
  MAX_LAVORI,
  MAX_MATERIALI,
  PARTI,
  STATI,
  VERIFICHE,
  type VerificaKey,
} from './voci.js';

/**
 * Записаният лист → `BuonoData` (същото, което формата дава), с недоверие към JSON-а: ред, който не е по
 * формата (пипнат на ръка, от бъдеща версия), не се чете; повторен id — също; над тавана — не. Проверка без
 * отговор е „нищо“. Отпечатъците на подписите се смятат от това — каквото не се чете, не е подписано.
 */

const giorno = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable();

const lavoroSchema = z
  .object({
    id: z.string().regex(ID_RIGA),
    parte: z.enum(PARTI).nullable(),
    descrizione: z.string().min(1).max(MAX.descrizione),
    stato: z.enum(STATI).nullable(),
    data: giorno,
  })
  .strict();

const materialeSchema = z
  .object({
    descrizione: z.string().min(1).max(MAX.materiale),
    quantita: z.string().min(1).max(MAX.quantita).nullable(),
    fornitore: z.string().min(1).max(MAX.fornitore).nullable(),
  })
  .strict();

const verificaSchema = z.object({ esito: z.enum(ESITI).nullable(), data: giorno }).strict();

export function lavoriSalvati(json: unknown): Lavoro[] {
  if (!Array.isArray(json)) return [];
  const out: Lavoro[] = [];
  const ids = new Set<string>();
  for (const item of json) {
    const parsed = lavoroSchema.safeParse(item);
    if (!parsed.success || ids.has(parsed.data.id)) continue;
    ids.add(parsed.data.id);
    out.push(parsed.data);
    if (out.length === MAX_LAVORI) break;
  }
  return out;
}

export function materialiSalvati(json: unknown): Materiale[] {
  if (!Array.isArray(json)) return [];
  return json
    .flatMap((item) => {
      const parsed = materialeSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    })
    .slice(0, MAX_MATERIALI);
}

export function verificheSalvate(json: unknown): Record<VerificaKey, Verifica> {
  const obj = json && typeof json === 'object' && !Array.isArray(json) ? json : {};
  const out = {} as Record<VerificaKey, Verifica>;
  for (const key of VERIFICHE) {
    const parsed = verificaSchema.safeParse((obj as Record<string, unknown>)[key]);
    out[key] = parsed.success ? parsed.data : { esito: null, data: null };
  }
  return out;
}

const day = (value: Date | null): string | null => (value ? dayFromDate(value) : null);

export interface BuonoRow {
  numero: string | null;
  committente: string | null;
  indirizzo: string | null;
  matricola: string | null;
  riferimento: string | null;
  responsabile: string | null;
  inizioPrevisto: Date | null;
  finePrevista: Date | null;
  lavori: unknown;
  materiali: unknown;
  verifiche: unknown;
  pos: boolean | null;
  sicurezza: string | null;
  interruzioni: string | null;
  inizioLavori: Date | null;
  inizioOra: string | null;
  fineLavori: Date | null;
  fineOra: string | null;
  tecnici: string | null;
  note: string | null;
}

export function datiDi(row: BuonoRow): BuonoData {
  return {
    numero: row.numero,
    committente: row.committente,
    indirizzo: row.indirizzo,
    matricola: row.matricola,
    riferimento: row.riferimento,
    responsabile: row.responsabile,
    inizioPrevisto: day(row.inizioPrevisto),
    finePrevista: day(row.finePrevista),
    lavori: lavoriSalvati(row.lavori),
    materiali: materialiSalvati(row.materiali),
    verifiche: verificheSalvate(row.verifiche),
    pos: row.pos,
    sicurezza: row.sicurezza,
    interruzioni: row.interruzioni,
    inizioLavori: day(row.inizioLavori),
    inizioOra: row.inizioOra,
    fineLavori: day(row.fineLavori),
    fineOra: row.fineOra,
    tecnici: row.tecnici,
    note: row.note,
  };
}

const SEARCHABLE = [
  'numero',
  'committente',
  'indirizzo',
  'matricola',
  'riferimento',
  'responsabile',
  'tecnici',
] as const;

/** `BuonoData` → колоните на реда (и текстът за търсене) — обратното на `datiDi`. */
export function colonneDi(data: BuonoData) {
  const day = (value: string | null) => (value ? dateFromDay(value) : null);
  return {
    numero: data.numero,
    committente: data.committente,
    indirizzo: data.indirizzo,
    matricola: data.matricola,
    riferimento: data.riferimento,
    responsabile: data.responsabile,
    inizioPrevisto: day(data.inizioPrevisto),
    finePrevista: day(data.finePrevista),
    lavori: data.lavori as unknown as Prisma.InputJsonArray,
    materiali: data.materiali as unknown as Prisma.InputJsonArray,
    verifiche: data.verifiche as unknown as Prisma.InputJsonObject,
    pos: data.pos,
    sicurezza: data.sicurezza,
    interruzioni: data.interruzioni,
    inizioLavori: day(data.inizioLavori),
    inizioOra: data.inizioOra,
    fineLavori: day(data.fineLavori),
    fineOra: data.fineOra,
    tecnici: data.tecnici,
    note: data.note,
    searchText: SEARCHABLE.map((key) => normalizeSearch(data[key] ?? ''))
      .filter(Boolean)
      .join(' '),
  };
}
