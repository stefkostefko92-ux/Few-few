// Актуализация на абонаментите по ISTAT (docs/spec/canoni-istat.md, част 2) —
// ЧИСТО. Изменението на индекса го въвежда офисът: продуктът не го тегли
// отвън и не го измисля. Парите — само в цели центове, без float.

import { z } from "zod";

/** ±20 % в базисни точки: извън това е печатна грешка, не индекс. */
export const LIMITE_VARIAZIONE_BP = 2000;

/**
 * „1,3" → 130, „-0,4" → -40. До две десетични (базисна точка); иначе null —
 * третата десетична би била тихо закръгляне на официално число.
 */
export function variazioneInBp(v: string): number | null {
  const s = v.trim().replace(",", ".");
  const m = /^(-)?(\d{1,2})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const bp = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  const firmato = m[1] ? -bp : bp;
  return Math.abs(firmato) <= LIMITE_VARIAZIONE_BP ? firmato : null;
}

/** Таванът на формата на договора (8 цели цифри): 99 999 999,99 €. */
export const CANONE_MASSIMO_CENTS = 9_999_999_999;

/**
 * Т. 2: нов = текущ + закръгли(текущ × бт × квота / 1 000 000), half-up по
 * абсолютната стойност. BigInt: таванът на Decimal(12,2) по 2000 бт по 100 %
 * минава 2^53.
 */
export function canoneAdeguato(
  canoneCents: number,
  variazioneBp: number,
  quotaPct: number,
  soloAumento: boolean,
): number {
  const num = BigInt(canoneCents) * BigInt(variazioneBp) * BigInt(quotaPct);
  const den = 1_000_000n;
  const neg = num < 0n;
  const abs = neg ? -num : num;
  const arrotondato = (abs * 2n + den) / (den * 2n);
  const nuovo = canoneCents + Number(neg ? -arrotondato : arrotondato);
  // „Solo aumento" се решава по РЕЗУЛТАТА, не по знака на изменението.
  return soloAumento && nuovo < canoneCents ? canoneCents : nuovo;
}

export const riferimentoIstatSchema = z.string().trim().min(3).max(80);

/** Т. 3: ключът за идемпотентност — една година, една актуализация. */
export const annoIstatSchema = z.number().int().min(2000).max(2100);

/**
 * Годината не е в бъдещето (по календара на Рим): „2062“ вместо „2026“ щеше
 * да маркира стотици договори като актуализирани за години напред, а
 * прилагането за годината не се отменя от продукта.
 */
export function annoIstatAmmesso(anno: number, ora: Date): boolean {
  const corrente = Number(
    new Intl.DateTimeFormat("en", {
      timeZone: "Europe/Rome",
      year: "numeric",
    }).format(ora),
  );
  return anno <= corrente;
}

/** Колко процента от изменението се прилагат по клаузата. */
export const quotaIstatSchema = z.number().int().min(1).max(100);
