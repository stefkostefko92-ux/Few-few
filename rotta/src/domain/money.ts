import { z } from 'zod';

/** Таванът на наложения платеж: 50 000 € в евроцентове (SPEC инв. 25; CHECK в базата). */
export const MAX_COD_CENTS = 5_000_000;

/** Пари — само цели евроцентове. Никога float, никога низ. */
export const centsSchema = z.number().int().min(0).max(MAX_COD_CENTS);

/** Цели центове (или базисни точки) като число с два знака след `sep`: −1205 → „-12,05“. Без float. */
export function centsText(cents: number, sep: ',' | '.'): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}${sep}${String(abs % 100).padStart(2, '0')}`;
}
