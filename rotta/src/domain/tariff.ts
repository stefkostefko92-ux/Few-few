import { MAX_COD_CENTS } from './money.js';
import type { StopNeed } from './stop-needs.js';

/**
 * Цената от тарифата на фирмата (SPEC инв. 98) — чиста сметка в цели центове и метри, без float в парите.
 * Важи първото по `seq` правило, което съвпада по място, km и kg. Ако съвпада по място, а му трябва неизвестно
 * (km или тегло), сметката спира: по-евтиното правило след него не се взима.
 */

export interface TariffRuleIn {
  seq: number;
  fromCountry: string | null;
  fromProvince: string | null;
  toCountry: string | null;
  toProvince: string | null;
  maxKm: number | null;
  maxKg: number | null;
  fixedCents: number;
  perKmCents: number;
  perQuintalCents: number;
  perExtraStopCents: number;
}

export interface TariffIn {
  minCents: number | null;
  rules: TariffRuleIn[];
  surcharges: { need: StopNeed; cents: number }[];
}

export interface QuoteStop {
  kind: 'PICKUP' | 'DELIVERY' | 'RETURN';
  country: string;
  province: string | null;
  grossWeightGrams: number | null;
  needs: StopNeed[];
}

export interface QuoteInput {
  stops: QuoteStop[];
  /** Пътят от „откъде“ до „докъде“ (`pricedLegs`) в метри; null — неизвестен. */
  distanceM: number | null;
}

export type QuoteLine =
  | { kind: 'FIXED' | 'KM'; cents: number }
  | { kind: 'WEIGHT' | 'STOPS'; qty: number; cents: number }
  | { kind: 'SURCHARGE'; need: StopNeed; qty: number; cents: number };

export type QuoteError =
  | 'NO_RULE'
  | 'KM_UNKNOWN'
  | 'WEIGHT_UNKNOWN'
  | 'TOO_HIGH'
  | 'NO_DELIVERY'
  | 'PICKUP_AFTER_DELIVERY';

export type Quote =
  | {
      ok: true;
      ruleSeq: number;
      distanceM: number | null;
      weightGrams: number | null;
      lines: QuoteLine[];
      subtotalCents: number;
      totalCents: number;
      minApplied: boolean;
    }
  | { ok: false; error: QuoteError };

const GRAMS_PER_QUINTAL = 100_000;

const area = (s: QuoteStop) => ({
  country: s.country.trim().toUpperCase(),
  province: (s.province ?? '').trim().toUpperCase(),
});

/**
 * „Откъде“ — първото товарене (без такова — първата спирка), „докъде“ — последното разтоварване. Едно разтоварване
 * без товарене е едно място (0 km по пътя); товарене след последното разтоварване — null.
 */
export function pricedLegs(stops: Pick<QuoteStop, 'kind'>[]): { from: number; to: number } | null {
  const to = stops.findLastIndex((s) => s.kind === 'DELIVERY');
  if (to < 0) return null;
  const pickup = stops.findIndex((s) => s.kind === 'PICKUP');
  const from = pickup >= 0 ? pickup : stops.findIndex((s) => s.kind !== 'RETURN');
  if (from < 0 || from > to) return null;
  return { from, to };
}

/** Сборът на теглата на всички товарения, ако всяко има тегло; иначе на всички разтоварвания; иначе null. */
function weightOf(stops: QuoteStop[]): number | null {
  for (const kind of ['PICKUP', 'DELIVERY'] as const) {
    const group = stops.filter((s) => s.kind === kind);
    if (group.length > 0 && group.every((s) => s.grossWeightGrams !== null)) {
      return group.reduce((sum, s) => sum + (s.grossWeightGrams ?? 0), 0);
    }
  }
  return null;
}

function placeMatches(
  country: string | null,
  province: string | null,
  at: { country: string; province: string },
): boolean {
  if (country !== null && country !== at.country) return false;
  // Сиглата е италианска: „BG“ в чужбина е България, не Бергамо.
  if (province !== null && (at.country !== 'IT' || province !== at.province)) return false;
  return true;
}

/** Половината нагоре за неотрицателни цели числа: round(a / b). */
const divRound = (a: number, b: number): number => Math.floor((a + Math.floor(b / 2)) / b);

export function quoteTariff(tariff: TariffIn, input: QuoteInput): Quote {
  const priced = input.stops.filter((s) => s.kind !== 'RETURN');
  const legs = pricedLegs(input.stops);
  if (!legs) {
    const delivers = input.stops.some((s) => s.kind === 'DELIVERY');
    return { ok: false, error: delivers ? 'PICKUP_AFTER_DELIVERY' : 'NO_DELIVERY' };
  }
  const from = area(input.stops[legs.from]!);
  const to = area(input.stops[legs.to]!);
  const distanceM = input.distanceM === null ? null : Math.round(input.distanceM);
  const weightGrams = weightOf(priced);
  const rules = [...tariff.rules].sort((a, b) => a.seq - b.seq);
  const rule = (() => {
    for (const r of rules) {
      if (!placeMatches(r.fromCountry, r.fromProvince, from)) continue;
      if (!placeMatches(r.toCountry, r.toProvince, to)) continue;
      if ((r.maxKm !== null || r.perKmCents > 0) && distanceM === null)
        return 'KM_UNKNOWN' as const;
      if ((r.maxKg !== null || r.perQuintalCents > 0) && weightGrams === null) {
        return 'WEIGHT_UNKNOWN' as const;
      }
      if (r.maxKm !== null && distanceM! > r.maxKm * 1000) continue;
      if (r.maxKg !== null && weightGrams! > r.maxKg * 1000) continue;
      return r;
    }
    return 'NO_RULE' as const;
  })();
  if (typeof rule === 'string') return { ok: false, error: rule };

  const lines: QuoteLine[] = [];
  const push = (line: QuoteLine) => line.cents > 0 && lines.push(line);
  push({ kind: 'FIXED', cents: rule.fixedCents });
  if (rule.perKmCents > 0)
    push({ kind: 'KM', cents: divRound(rule.perKmCents * distanceM!, 1000) });
  if (rule.perQuintalCents > 0) {
    const qty = Math.ceil(weightGrams! / GRAMS_PER_QUINTAL);
    push({ kind: 'WEIGHT', qty, cents: qty * rule.perQuintalCents });
  }
  const extra = Math.max(0, priced.length - 2);
  push({ kind: 'STOPS', qty: extra, cents: extra * rule.perExtraStopCents });
  for (const s of tariff.surcharges) {
    const qty = priced.filter((p) => p.needs.includes(s.need)).length;
    push({ kind: 'SURCHARGE', need: s.need, qty, cents: qty * s.cents });
  }
  const subtotalCents = lines.reduce((sum, l) => sum + l.cents, 0);
  const min = tariff.minCents ?? 0;
  const totalCents = Math.max(subtotalCents, min);
  if (totalCents > MAX_COD_CENTS) return { ok: false, error: 'TOO_HIGH' };
  return {
    ok: true,
    ruleSeq: rule.seq,
    distanceM,
    weightGrams,
    lines,
    subtotalCents,
    totalCents,
    minApplied: subtotalCents < min,
  };
}

interface Validity {
  validFrom: string;
  validTo: string | null;
}

/** Периодите (включително, „YYYY-MM-DD“) имат поне един общ ден. */
export const overlaps = (a: Validity, b: Validity): boolean =>
  a.validFrom <= (b.validTo ?? '9999-12-31') && b.validFrom <= (a.validTo ?? '9999-12-31');

/** Листингът на клиента за датата, иначе общият; при повече от един — най-новият. */
export function pickTariff<T extends Validity & { customerId: string | null }>(
  list: T[],
  customerId: string | null,
  date: string,
): T | null {
  const valid = list.filter(
    (t) => t.validFrom <= date && (t.validTo === null || date <= t.validTo),
  );
  const newest = (xs: T[]) =>
    xs.reduce<T | null>((best, t) => (!best || t.validFrom > best.validFrom ? t : best), null);
  return (
    (customerId ? newest(valid.filter((t) => t.customerId === customerId)) : null) ??
    newest(valid.filter((t) => t.customerId === null))
  );
}
