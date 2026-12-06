import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** Разходите по курс и маржът (SPEC инв. 72). Сумите са цели центове без ДДС. */
export const COST_KINDS = ['FUEL', 'TOLL', 'SUBCONTRACT', 'DRIVER', 'OTHER'] as const;
export type CostKind = (typeof COST_KINDS)[number];

const TripCosts = z.object({
  costs: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(COST_KINDS),
      amountCents: z.number(),
      note: z.string().nullable(),
      /** Подизпълнителят и проверките му — само при SUBCONTRACT (SPEC инв. 95). */
      carrier: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
      warnings: z.array(z.string()).optional(),
      createdAt: z.string(),
    }),
  ),
  priceCents: z.number().nullable(),
  totalCostCents: z.number(),
  marginCents: z.number().nullable(),
});

const Customer = z.object({ id: z.string(), name: z.string() }).nullable();
const Row = z.object({
  id: z.string(),
  date: z.string(),
  reference: z.string().nullable(),
  customer: Customer,
  priceCents: z.number().nullable(),
  km: z.number().nullable(),
  totalCostCents: z.number(),
  marginCents: z.number().nullable(),
  marginPermille: z.number().nullable(),
  revenuePerKmCents: z.number().nullable(),
  costPerKmCents: z.number().nullable(),
});
export type MarginRow = z.infer<typeof Row>;
const Report = z.object({
  rows: z.array(Row),
  totals: z.object({
    trips: z.number(),
    unpriced: z.number(),
    revenueCents: z.number(),
    costCents: z.number(),
    marginCents: z.number(),
  }),
  byCustomer: z.array(
    z.object({
      customerId: z.string().nullable(),
      name: z.string(),
      trips: z.number(),
      revenueCents: z.number(),
      costCents: z.number(),
      marginCents: z.number(),
    }),
  ),
  /** Маржът по камион със сервиза в периода (инв. 94); ремаркетата — само сервизът. */
  byVehicle: z.array(
    z.object({
      vehicleId: z.string().nullable(),
      plate: z.string(),
      trips: z.number(),
      revenueCents: z.number(),
      tripCostCents: z.number(),
      maintenanceCents: z.number(),
      /** Внесените от картите за гориво и пътните такси (инв. 103). */
      fuelCardCents: z.number(),
      tollCents: z.number(),
      dieselMl: z.number(),
      dieselMlPer100Km: z.number().nullable(),
      overlap: z.array(z.enum(['FUEL', 'TOLL'])),
      marginCents: z.number(),
    }),
  ),
  trailers: z.array(
    z.object({ trailerId: z.string(), plate: z.string(), maintenanceCents: z.number() }),
  ),
  truncated: z.boolean(),
});
export type MarginReport = z.infer<typeof Report>;

const key = (tripId: string) => ['trip-costs', tripId] as const;

export const useTripCosts = (tripId: string, enabled: boolean) =>
  useQuery({
    queryKey: key(tripId),
    enabled,
    queryFn: () => api('GET', `/trips/${tripId}/costs`, TripCosts),
  });

function useCostChange<T>(tripId: string, fn: (v: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: key(tripId) });
      void qc.invalidateQueries({ queryKey: ['margin'] });
    },
  });
}
export interface CostInput {
  kind: CostKind;
  amountCents: number;
  note: string | null;
  /** Само при SUBCONTRACT. */
  carrierId?: string | null;
}
export const useAddCost = (tripId: string) =>
  useCostChange(tripId, (b: CostInput) =>
    api('POST', `/trips/${tripId}/costs`, z.object({ cost: z.object({ id: z.string() }) }), b),
  );
export const useDeleteCost = (tripId: string) =>
  useCostChange(tripId, (id: string) =>
    api('DELETE', `/trip-costs/${id}`, z.object({ ok: z.literal(true) })),
  );

export const useMarginReport = (from: string, to: string, valid = true) =>
  useQuery({
    queryKey: ['margin', from, to],
    queryFn: () => api('GET', `/reports/margin?from=${from}&to=${to}`, Report),
    enabled: valid,
  });
export const marginCsvUrl = (from: string, to: string) =>
  `/api/v1/reports/margin?from=${from}&to=${to}&format=csv`;
