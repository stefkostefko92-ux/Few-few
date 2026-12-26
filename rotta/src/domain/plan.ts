import { MAX_COD_CENTS } from './money.js';

/** Планът по часове (SPEC инв. 85): краят на курса, курсът на деня и предложението за фактурата. Чисто. */

/** Престоят на спирка (товарене или разтоварване), когато има маршрут. */
export const DWELL_S = 30 * 60;
const HOUR_S = 3600;

/**
 * Колко трае курсът. С маршрут (всяка спирка след първата има отсечка) — сборът на отсечките плюс престоя;
 * без маршрут или с частичен — 1 час на спирка. Поне 1 час.
 */
export function tripSpanS(stops: readonly { legDurationS: number | null }[]): number {
  const legs = stops.slice(1).map((s) => s.legDurationS);
  const routed = legs.every((l): l is number => l !== null);
  const span = routed
    ? legs.reduce((sum, l) => sum + l, 0) + stops.length * DWELL_S
    : stops.length * HOUR_S;
  return Math.max(HOUR_S, span);
}

export interface DayTrip {
  startMinute: number | null;
  durationS: number;
  createdAt: Date;
}

const byStart = (a: DayTrip, b: DayTrip): number =>
  (a.startMinute ?? Infinity) - (b.startMinute ?? Infinity) ||
  a.createdAt.getTime() - b.createdAt.getTime();

/**
 * Курсът на деня за пусната commessa: този, чийто интервал съдържа минутата (краят е изключен; при два —
 * по-ранното начало), иначе най-ранният. Курсовете без час са последни.
 */
export function pickDayTrip<T extends DayTrip>(
  trips: readonly T[],
  minute: number | null,
): T | null {
  const sorted = [...trips].sort(byStart);
  const inside =
    minute === null
      ? undefined
      : sorted.find(
          (t) =>
            t.startMinute !== null &&
            t.startMinute <= minute &&
            minute < t.startMinute + t.durationS / 60,
        );
  return inside ?? sorted[0] ?? null;
}

export interface Billing {
  customerId: string | null;
  priceCents: number | null;
}

/** Предложението от commesse: клиентът, ако е един; сборът, ако всички имат цена и е до тавана (инв. 25). */
export function billingOf(
  list: readonly { customerId: string; priceCents: number | null }[],
): Billing {
  const customers = new Set(list.map((c) => c.customerId));
  const prices = list.map((c) => c.priceCents);
  const priced = prices.every((p): p is number => p !== null);
  const sum = priced ? prices.reduce((a, p) => a + p, 0) : null;
  return {
    customerId: customers.size === 1 ? [...customers][0]! : null,
    priceCents: list.length && sum !== null && sum <= MAX_COD_CENTS ? sum : null,
  };
}

/** Курсът следва предложението, само докато е равен на старото — сменено от офиса не се пипа. */
export function syncedBilling(trip: Billing, before: Billing, after: Billing): Billing {
  const untouched = trip.customerId === before.customerId && trip.priceCents === before.priceCents;
  return untouched ? after : trip;
}
