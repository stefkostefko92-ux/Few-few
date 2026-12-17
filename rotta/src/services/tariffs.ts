import type { Prisma, PrismaClient, StopKind } from '@prisma/client';
import {
  pickTariff,
  pricedLegs,
  quoteTariff,
  type Quote,
  type QuoteError,
  type QuoteStop,
  type TariffIn,
} from '../domain/tariff.js';
import type { StopNeed } from '../domain/stop-needs.js';
import { osrmLegs } from '../routing/osrm.js';
import type { Tx } from '../http/deps.js';

/**
 * Листингите от базата към чистата сметка (SPEC инв. 98). Километрите идват от човека, а без тях — от OSRM, когато
 * всички спирки по пътя имат координати. Грешка на OSRM значи „km неизвестни“, никога предположение.
 */

export const tariffInclude = {
  rules: { orderBy: { seq: 'asc' } },
  surcharges: { orderBy: { need: 'asc' } },
} satisfies Prisma.TariffInclude;

export type TariffRow = Prisma.TariffGetPayload<{ include: typeof tariffInclude }>;

export const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

/** Изгледът на листинга: датите като „YYYY-MM-DD“, правилата по ред. */
export function tariffView(t: TariffRow) {
  return {
    id: t.id,
    customerId: t.customerId,
    name: t.name,
    validFrom: isoDay(t.validFrom),
    validTo: t.validTo ? isoDay(t.validTo) : null,
    minCents: t.minCents,
    rules: t.rules.map(({ id: _id, tariffId: _t, ...rule }) => rule),
    surcharges: t.surcharges.map((s) => ({ need: s.need, cents: s.cents })),
  };
}

const toTariffIn = (t: TariffRow): TariffIn => ({
  minCents: t.minCents,
  rules: t.rules,
  surcharges: t.surcharges.map((s) => ({ need: s.need, cents: s.cents })),
});

/** Листингите на фирмата за клиента и общите (малко са — сметката избира в паметта). */
export async function loadTariffs(
  db: PrismaClient | Tx,
  companyId: string,
  customerIds: (string | null)[],
): Promise<TariffRow[]> {
  const ids = [...new Set(customerIds.filter((c): c is string => c !== null))];
  return db.tariff.findMany({
    where: {
      companyId,
      OR: [{ customerId: null }, ...(ids.length ? [{ customerId: { in: ids } }] : [])],
    },
    include: tariffInclude,
  });
}

export interface PlacedStop extends QuoteStop {
  lat?: number | null;
  lng?: number | null;
}

/**
 * Метрите по пътя от „откъде“ до „докъде“ (без RETURN); null — няма OSRM, координати или отговор, или общият срок
 * (`signal`) е изтекъл.
 */
export async function routedMeters(
  osrmUrl: string | null,
  stops: PlacedStop[],
  signal?: AbortSignal,
): Promise<number | null> {
  const legs = pricedLegs(stops);
  if (!osrmUrl || !legs || signal?.aborted) return null;
  const path = stops.slice(legs.from, legs.to + 1).filter((s) => s.kind !== 'RETURN');
  if (path.some((s) => s.lat == null || s.lng == null)) return null;
  try {
    const out = await osrmLegs(
      osrmUrl,
      path.map((s) => ({ lat: s.lat!, lng: s.lng! })),
      signal,
    );
    return out.reduce((sum, l) => sum + l.distanceM, 0);
  } catch {
    return null;
  }
}

export type PricedQuote =
  | (Extract<Quote, { ok: true }> & { tariff: { id: string; name: string } })
  | { ok: false; error: QuoteError | 'NO_TARIFF' };

/**
 * Цената по листинга за клиента към датата; `km` от човека има предимство пред OSRM. OSRM се пита само когато
 * правилото иска km: сметката без km дава същия резултат за всичко освен `KM_UNKNOWN` (първото съвпадащо по място
 * правило, което иска km, спира сметката).
 */
export async function priceStops(
  tariffs: TariffRow[],
  osrmUrl: string | null,
  input: { customerId: string | null; date: string; stops: PlacedStop[]; km?: number | undefined },
  signal?: AbortSignal,
): Promise<PricedQuote> {
  const picked = pickTariff(
    tariffs.map((t) => ({
      row: t,
      customerId: t.customerId,
      validFrom: isoDay(t.validFrom),
      validTo: t.validTo ? isoDay(t.validTo) : null,
    })),
    input.customerId,
    input.date,
  );
  if (!picked) return { ok: false, error: 'NO_TARIFF' };
  const tariff = toTariffIn(picked.row);
  const byHand = input.km === undefined ? null : Math.round(input.km * 1000);
  let quote = quoteTariff(tariff, { stops: input.stops, distanceM: byHand });
  if (!quote.ok && quote.error === 'KM_UNKNOWN' && byHand === null) {
    const distanceM = await routedMeters(osrmUrl, input.stops, signal);
    if (distanceM !== null) quote = quoteTariff(tariff, { stops: input.stops, distanceM });
  }
  if (!quote.ok) return quote;
  return { ...quote, tariff: { id: picked.row.id, name: picked.row.name } };
}

/** Спирка на commessa към входа на сметката (RETURN се пази — сметката сама го изключва). */
export const quoteStopOf = (s: {
  kind: StopKind;
  country: string;
  province: string | null;
  grossWeightGrams: number | null;
  needs: StopNeed[];
  lat: number | null;
  lng: number | null;
}): PlacedStop => ({
  kind: s.kind,
  country: s.country,
  province: s.province,
  grossWeightGrams: s.grossWeightGrams,
  needs: s.needs,
  lat: s.lat,
  lng: s.lng,
});
