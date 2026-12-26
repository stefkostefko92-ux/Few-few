import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import { STOP_NEEDS } from '@/editor/needs';

/**
 * Тарифите на фирмата (SPEC инв. 98): четене DISPATCHER+, запис MANAGER+. Сметката е предложение — цената на
 * commessa се сменя само с „Usa questo prezzo“ и запис или с „Applica tariffa“ върху избраните.
 */

const Need = z.enum(STOP_NEEDS);

const Rule = z.object({
  seq: z.number(),
  fromCountry: z.string().nullable(),
  fromProvince: z.string().nullable(),
  toCountry: z.string().nullable(),
  toProvince: z.string().nullable(),
  maxKm: z.number().nullable(),
  maxKg: z.number().nullable(),
  fixedCents: z.number(),
  perKmCents: z.number(),
  perQuintalCents: z.number(),
  perExtraStopCents: z.number(),
});
export type TariffRule = z.infer<typeof Rule>;

const Tariff = z.object({
  id: z.string(),
  customerId: z.string().nullable(),
  name: z.string(),
  validFrom: z.string(),
  validTo: z.string().nullable(),
  minCents: z.number().nullable(),
  rules: z.array(Rule),
  surcharges: z.array(z.object({ need: Need, cents: z.number() })),
});
export type Tariff = z.infer<typeof Tariff>;
export type TariffInput = Omit<Tariff, 'id'>;

const Line = z.object({
  kind: z.enum(['FIXED', 'KM', 'WEIGHT', 'STOPS', 'SURCHARGE']),
  cents: z.number(),
  qty: z.number().optional(),
  need: Need.optional(),
});
export type QuoteLine = z.infer<typeof Line>;

export const QUOTE_ERRORS = [
  'NO_TARIFF',
  'NO_RULE',
  'KM_UNKNOWN',
  'WEIGHT_UNKNOWN',
  'TOO_HIGH',
  'NO_DELIVERY',
  'PICKUP_AFTER_DELIVERY',
] as const;
export type QuoteError = (typeof QUOTE_ERRORS)[number];

const Quote = z.union([
  z.object({
    ok: z.literal(true),
    tariff: z.object({ id: z.string(), name: z.string() }),
    ruleSeq: z.number(),
    distanceM: z.number().nullable(),
    weightGrams: z.number().nullable(),
    lines: z.array(Line),
    subtotalCents: z.number(),
    totalCents: z.number(),
    minApplied: z.boolean(),
  }),
  z.object({ ok: z.literal(false), error: z.enum(QUOTE_ERRORS) }),
]);
export type Quote = z.infer<typeof Quote>;

export interface QuoteStopInput {
  kind: 'PICKUP' | 'DELIVERY' | 'RETURN';
  country: string;
  province: string | null;
  grossWeightGrams: number | null;
  needs: (typeof STOP_NEEDS)[number][];
  /** Записаните координати при непроменен адрес; без тях km са от човека. */
  lat?: number;
  lng?: number;
}
export interface QuoteInput {
  customerId: string | null;
  date: string;
  stops: QuoteStopInput[];
  km?: number;
}

const PriceResult = z.union([
  z.object({ id: z.string(), priceCents: z.number(), tariffId: z.string() }),
  z.object({ id: z.string(), error: z.string() }),
]);
export type PriceResult = z.infer<typeof PriceResult>;

const ALL = ['tariffs'] as const;

export const useTariffs = (enabled = true) =>
  useQuery({
    queryKey: ALL,
    enabled,
    queryFn: () =>
      api('GET', '/tariffs', z.object({ tariffs: z.array(Tariff) })).then((r) => r.tariffs),
  });

export function useSaveTariff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...b }: TariffInput & { id?: string }) =>
      api(
        id ? 'PATCH' : 'POST',
        id ? `/tariffs/${id}` : '/tariffs',
        z.object({ tariff: Tariff }),
        b,
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ALL }),
  });
}

export function useDeleteTariff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api('DELETE', `/tariffs/${id}`, z.unknown()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ALL }),
  });
}

/** Сметката не пише нищо: мутация е само защото се пуска с бутон. */
export const useQuote = () =>
  useMutation({
    mutationFn: (b: QuoteInput) =>
      api('POST', '/tariffs/quote', z.object({ quote: Quote }), b).then((r) => r.quote),
  });

export function useApplyTariff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) =>
      api('POST', '/commesse/price', z.object({ results: z.array(PriceResult) }), { ids }).then(
        (r) => r.results,
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['commesse'] }),
  });
}
