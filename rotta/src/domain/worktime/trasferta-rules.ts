/**
 * Правилата на командировките (SPEC инв. 93): лентите, сумите по CCNL, етикетът на данъчния режим и мястото спрямо
 * седалището. Чисти функции.
 *
 * CCNL Logistica, Trasporto merci e Spedizione (FILT-CGIL, FIT-CISL, Uiltrasporti), testo unico с вербал от
 * 25.09.2025, чл. 62 — с. 86–87 от копието на Legacoop:
 * https://www.legacoop.coop/wp-content/uploads/2025/10/Nuovo-Testo-Unico-del-CCNL-logistica-trasporto-e-spedizione.pdf
 */

export const TRASFERTA_BANDS = ['B6_12', 'B12_18', 'B18_24'] as const;
export type TrasfertaBand = (typeof TRASFERTA_BANDS)[number];

export interface TrasfertaPlace {
  city: string | null;
  postalCode: string | null;
  country: string;
}

/** Ставките в евроцентове по лента: 6–12, 12–18, 18–24 ч. */
export interface TrasfertaRates {
  it: readonly [number, number, number];
  abroad: readonly [number, number, number];
}

/** Откъде е предложената сума: CCNL (чл. 62, ал. 3) или ставката на фирмата (ал. 10 — по-благоприятното). */
export type AmountSource = 'CCNL' | 'COMPANY';

/** Ал. 3, т. 1–2: сумите от 1.1.2025. Ал. 4: по-нови суми — само с подновяването на CCNL. */
const CCNL_LOGISTICA_RATES: ReadonlyArray<{ validFrom: string; rates: TrasfertaRates }> = [
  { validFrom: '2025-01-01', rates: { it: [2380, 3502, 4316], abroad: [3194, 4505, 6249] } },
];

/**
 * Ал. 8: до 6 часа включително няма право („non superi … le sei ore continuative“). Ал. 3 казва „dalle 6 alle 12“ и
 * „dalle 12 alle 18“ — точно 12:00 и 18:00 са в долната лента; консултантът потвърждава.
 */
export function bandOf(awayMin: number): TrasfertaBand | null {
  if (awayMin <= 360) return null;
  if (awayMin <= 720) return 'B6_12';
  if (awayMin <= 1080) return 'B12_18';
  return 'B18_24';
}

/** Етикетът на данъчния режим — само текст; D.Lgs. 117/2026 важи от 1.1.2027 (чл. 377). */
export function regimeOf(date: string, trasfertista: boolean): string {
  if (date < '2027-01-01') return trasfertista ? 'art. 51 c. 6 TUIR' : 'art. 51 c. 5 TUIR';
  return trasfertista
    ? 'art. 53 c. 8 TUIR (D.Lgs. 117/2026)'
    : 'art. 53 c. 7 TUIR (D.Lgs. 117/2026)';
}

/** Името на града без главни букви, ударения, апострофи, тирета и интервали. */
const placeKey = (s: string | null): string =>
  (s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Извън седалището: друга държава или друг град (без град — CAP); null — не може да се каже. */
export function outsideBase(p: TrasfertaPlace, base: TrasfertaPlace): boolean | null {
  if (p.country !== base.country) return true;
  const city = placeKey(p.city);
  const baseCity = placeKey(base.city);
  if (city && baseCity) return city !== baseCity;
  const cap = (p.postalCode ?? '').trim();
  const baseCap = (base.postalCode ?? '').trim();
  if (cap && baseCap) return cap !== baseCap;
  return null;
}

function ccnlRates(date: string): TrasfertaRates | null {
  let found: TrasfertaRates | null = null;
  for (const r of CCNL_LOGISTICA_RATES) if (r.validFrom <= date) found = r.rates;
  return found;
}

const BAND_INDEX: Record<TrasfertaBand, 0 | 1 | 2> = { B6_12: 0, B12_18: 1, B18_24: 2 };

/**
 * Предложената бруто сума за лентата: при CCNL Logistica по-голямото от ставката на CCNL към датата и ставката на
 * фирмата; при CUSTOM — само ставката на фирмата (Rotta не познава другия CCNL).
 */
export function amountOf(
  rule: { ccnl: 'LOGISTICA_TRASPORTO_MERCI' | 'CUSTOM'; companyRates: TrasfertaRates | null },
  date: string,
  band: TrasfertaBand,
  abroad: boolean,
): { cents: number; source: AmountSource } | null {
  const i = BAND_INDEX[band];
  const pick = (r: TrasfertaRates | null): number | null =>
    r ? (abroad ? r.abroad : r.it)[i] : null;
  const own = pick(rule.companyRates);
  const ccnl = rule.ccnl === 'CUSTOM' ? null : pick(ccnlRates(date));
  if (ccnl !== null && (own === null || ccnl >= own)) return { cents: ccnl, source: 'CCNL' };
  return own === null ? null : { cents: own, source: 'COMPANY' };
}
