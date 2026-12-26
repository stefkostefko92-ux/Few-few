import type { FuelClass } from '@/api/invoices';
import { parseEuroToCents } from './format';

/**
 * Делът на горивото (SPEC инв. 90): класът по класовете на MIT и процентите в базисни точки. Същите граници като
 * сървъра (`src/domain/fuel-class.ts`, `routes/master-fuel.ts`), за да не стига до него нищо, което ще откаже.
 */

export const MASS_KG_MIN = 500;
export const MASS_KG_MAX = 60_000;

/** A до 3,5 t, B до 12 t, C до 26 t, D над 26 t (границата е в по-ниския клас, като на сървъра). */
export function vehicleFuelClass(massKg: number | null | undefined): FuelClass | null {
  if (massKg === null || massKg === undefined) return null;
  if (massKg <= 3_500) return 'A';
  if (massKg <= 12_000) return 'B';
  if (massKg <= 26_000) return 'C';
  return 'D';
}

/** „18000“, „18.000“ или „18 000“ → 18000; извън 500–60 000 или с десетични → null. */
export function parseMassKg(input: string): number | null {
  const s = input.replace(/ /g, ' ').trim();
  if (!/^(\d{1,3}([. ]\d{3})+|\d+)$/.test(s)) return null;
  const kg = Number(s.replace(/[. ]/g, ''));
  return Number.isSafeInteger(kg) && kg >= MASS_KG_MIN && kg <= MASS_KG_MAX ? kg : null;
}

/** „20,50“ или „20.5“ → 2050 базисни точки; до 100 % и два знака след запетаята. */
export const parsePercentToBp = (input: string): number | null =>
  parseEuroToCents(input.replace('%', ''), 10_000);

export const bpToInput = (bp: number): string => (bp / 100).toFixed(2).replace('.', ',');

/** 2050 → „20,50 %“ по езика. */
export const percent = (bp: number, tag: string): string =>
  new Intl.NumberFormat(tag, {
    style: 'percent',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(bp / 10_000);

/** „2026-Q4“ → { q: 4, y: 2026 }; чуждо → null. */
export function periodParts(period: string | null): { q: number; y: number } | null {
  const m = period ? /^(\d{4})-Q([1-4])$/.exec(period) : null;
  return m ? { q: Number(m[2]), y: Number(m[1]) } : null;
}
