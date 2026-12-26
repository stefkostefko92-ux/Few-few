import { CLASSE } from './fune.js';

/**
 * Четенето на формата на изчислението за аргано: числата („6,5“ = „6.5“), изборите, текстът на един ред
 * и класът на якост, с грешката по поле. Общото на входа на изчислението (`dati.ts`) и на данните от листа
 * „Dati per RT“ (`dati-rt.ts`). Без база.
 */

export type ErroreCampo =
  'required' | 'decimal' | 'range' | 'option' | 'integer' | 'tooLong' | 'classe' | 'geometria';
export type ErroriArgano = Partial<Record<string, ErroreCampo>>;

/** Граници на числово поле: [мин., макс., само цяло]. */
export type Limiti = Record<string, [number, number, boolean?]>;

/** Числото от формата: празно → null, „6,5“ = „6.5“; друго — грешка. */
export function leggiNumero(raw: unknown): number | null | 'decimal' {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') return 'decimal';
  const s = raw.trim().replace(',', '.');
  if (s === '') return null;
  if (!/^\d{1,7}(\.\d{1,4})?$/.test(s)) return 'decimal';
  return Number(s);
}

const scelta = <T extends string>(raw: unknown, valori: readonly T[]): T | null =>
  typeof raw === 'string' && (valori as readonly string[]).includes(raw) ? (raw as T) : null;

/** Ключ само със стойност: празното по избор не влиза в записа. */
export const se = <K extends string, V>(chiave: K, valore: V | null): Partial<Record<K, V>> =>
  valore === null ? {} : ({ [chiave]: valore } as Record<K, V>);

export interface Lettore {
  /** Празно поле (липсва или само интервали). */
  vuoto(campo: string): boolean;
  num(campo: string, obbligatorio: boolean): number | null;
  opt<T extends string>(campo: string, valori: readonly T[]): T | null;
  /** Избор по избор: празно → null без грешка. */
  optVuoto<T extends string>(campo: string, valori: readonly T[]): T | null;
  tra<T extends number>(campo: string, valori: readonly T[]): T | null;
  testo(campo: string, max: number): string | null;
  classe(campo: string): string | null;
  /** Грешка, която не идва от самото поле (котите заедно, ред срещу таблиците). */
  segna(campo: string, errore: ErroreCampo): void;
}

export function lettore(
  body: Record<string, unknown>,
  errori: ErroriArgano,
  limiti: Limiti,
): Lettore {
  const vuoto = (campo: string) => {
    const raw = body[campo];
    return raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
  };
  const num = (campo: string, obbligatorio: boolean): number | null => {
    const v = leggiNumero(body[campo]);
    let errore: ErroreCampo | null = null;
    if (v === 'decimal') errore = 'decimal';
    else if (v === null) errore = obbligatorio ? 'required' : null;
    else {
      const [min, max, intero] = limiti[campo]!;
      if (intero && !Number.isInteger(v)) errore = 'integer';
      else if (v < min || v > max) errore = 'range';
    }
    if (errore) errori[campo] = errore;
    return errore || v === 'decimal' ? null : v;
  };
  const opt = <T extends string>(campo: string, valori: readonly T[]): T | null => {
    const v = scelta(body[campo], valori);
    if (v === null) errori[campo] = 'option';
    return v;
  };
  const optVuoto = <T extends string>(campo: string, valori: readonly T[]): T | null =>
    vuoto(campo) ? null : opt(campo, valori);
  const tra = <T extends number>(campo: string, valori: readonly T[]): T | null => {
    const v = valori.find((x) => body[campo] === String(x)) ?? null;
    if (v === null) errori[campo] = 'option';
    return v;
  };
  /** Текст по избор на един ред, без управляващи знаци; празно → null. */
  const testo = (campo: string, max: number): string | null => {
    const raw = body[campo];
    if (raw === undefined) return null;
    if (typeof raw !== 'string') {
      errori[campo] = 'option';
      return null;
    }
    const v = raw
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (v.length > max) errori[campo] = 'tooLong';
    return v === '' || v.length > max ? null : v;
  };
  /** Класът на якост — „1570“ или „1370/1770“ (интервалите не броят). */
  const classe = (campo: string): string | null => {
    const v = testo(campo, 40)?.replace(/\s/g, '') ?? null;
    if (v !== null && !CLASSE.test(v)) {
      errori[campo] = 'classe';
      return null;
    }
    return v;
  };
  const segna = (campo: string, errore: ErroreCampo) => {
    errori[campo] = errore;
  };
  return { vuoto, num, opt, optVuoto, tra, testo, classe, segna };
}
