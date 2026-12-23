import { MAX_INPUT_SCALE } from '../einvoice/decimal.js';
import type { XmlNode } from '../xml/parse.js';
import { child, children, textAt } from '../xml/parse.js';

/**
 * Общото на разчитането на входящи е-фактури (SPEC 55): числата като десетичен текст без излишни нули
 * (никога float), датите — „ГГГГ-ММ-ДД“ (CII формат 102 „ГГГГММДД“ се превежда).
 */
export interface DeclaredTotals {
  lineExtension?: string;
  taxExclusive?: string;
  taxInclusive?: string;
  vat?: string;
  allowances?: string;
  charges?: string;
  prepaid?: string;
  rounding?: string;
  payable?: string;
  /** BT-111 — ДДС във валутата за отчитане (евро), когато фактурата е в друга валута. */
  vatEur?: string;
}

export interface ReadResult {
  format: 'UBL' | 'CII';
  /** Входът по модела на EN 16931 (src/einvoice/model.ts) — проверява се със zod и правилата. */
  input: Record<string, unknown>;
  declared: DeclaredTotals;
}

export class NotAnInvoice extends Error {
  constructor() {
    super('Файлът не е фактура по UBL 2.1 или CII');
  }
}

/** „100.00“ → „100“, „20.50“ → „20.5“, „ - 3.10 “ → „-3.1“; не-число остава (zod/правилата го хващат). */
export function num(value: string | undefined): string | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  if (!/^-?\d+(\.\d+)?$/.test(v)) return v;
  if (!v.includes('.')) return v;
  const trimmed = v.replace(/0+$/, '').replace(/\.$/, '');
  return trimmed === '-0' ? '0' : trimmed;
}

export function numAt(node: XmlNode | undefined, path: string): string | undefined {
  return num(textAt(node, path));
}

/** „20261113“ (CII 102), „2026-11-13“ или с часова зона „2026-11-13+02:00“ (xs:date) → „2026-11-13“. */
export function isoDate(value: string | undefined): string | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  if (/^\d{8}$/.test(v)) return `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
  return v.slice(0, 10);
}

export function isoDateAt(node: XmlNode | undefined, path: string): string | undefined {
  return isoDate(textAt(node, path));
}

/** Десетичната запетая с `places` надясно: „1.12345678“, 2 → „112.345678“. */
function shift(value: string, places: number): string {
  const [whole = '', fraction = ''] = value.split('.');
  const digits = fraction.padEnd(places, '0');
  return num(`${whole}${digits.slice(0, places)}.${digits.slice(places)}0`)!;
}

/**
 * Единичната цена и базовото количество. EN 16931 не ограничава знаците на цената, а моделът приема до 6:
 * по-дълга се записва като цена за 10, 100… пъти по-голямо количество — същата цена, без закръгляне.
 */
export function unitPrice(price: string | undefined, base: string | undefined) {
  const extra = (/^-?\d+\.(\d+)$/.exec(price ?? '')?.[1]?.length ?? 0) - MAX_INPUT_SCALE;
  if (!price || extra <= 0 || !/^\d+(\.\d+)?$/.test(base ?? '1')) {
    return { netPrice: price, priceBaseQuantity: base };
  }
  return { netPrice: shift(price, extra), priceBaseQuantity: shift(base ?? '1', extra) };
}

export function texts(node: XmlNode | undefined, name: string): string[] {
  return children(node, name)
    .map((c) => c.text.trim())
    .filter(Boolean);
}

/** Обект без празните полета — zod `.optional()` иска липса, не undefined като стойност в JSON. */
export function compact<T extends Record<string, unknown>>(value: T): T | undefined {
  const entries = Object.entries(value).filter(([, v]) => v !== undefined && v !== '');
  return entries.length ? (Object.fromEntries(entries) as T) : undefined;
}

export function attr(node: XmlNode | undefined, path: string, name: string): string | undefined {
  let current = node;
  for (const part of path.split('/')) current = child(current, part);
  return current?.attrs[name];
}
