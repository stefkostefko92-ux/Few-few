import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import { PAYABLES } from './payments';

/**
 * Подизпълнителите и фактурите им (SPEC инв. 95; чл. 83-bis, ал. 4-bis DL 112/2008): MANAGER+. Подизпълнител без
 * разходи и фактури се трие; с тях се спира с „attivo“. Удостоверението покрива поръчки до `regularityValidUntil`
 * (сметнато на сървъра).
 */
const Carrier = z.object({
  id: z.string(),
  name: z.string(),
  vatNumber: z.string().nullable(),
  alboNumber: z.string().nullable(),
  regularityCheckedOn: z.string().nullable(),
  regularityValidUntil: z.string().nullable().optional(),
  active: z.boolean(),
});
export type Carrier = z.infer<typeof Carrier>;

const CarrierInvoice = z.object({
  id: z.string(),
  carrierId: z.string(),
  number: z.string(),
  issueDate: z.string(),
  amountCents: z.number(),
  dueDate: z.string(),
  paidOn: z.string().nullable(),
  note: z.string().nullable(),
  warnings: z.array(z.string()),
});
export type CarrierInvoice = z.infer<typeof CarrierInvoice>;

export interface CarrierInput {
  name: string;
  vatNumber: string | null;
  alboNumber: string | null;
  regularityCheckedOn: string | null;
  active: boolean;
}
export interface CarrierInvoiceInput {
  number: string;
  issueDate: string;
  amountCents: number;
  /** Без падеж сървърът слага датата + 60 дни (ал. 12). */
  dueDate?: string;
  note: string | null;
}

const ALL = ['carriers'] as const;
const invoicesKey = (carrierId: string) => [...ALL, carrierId, 'invoices'] as const;

export const useCarriers = (enabled = true) =>
  useQuery({
    queryKey: ALL,
    enabled,
    queryFn: () =>
      api('GET', '/carriers', z.object({ carriers: z.array(Carrier) })).then((r) => r.carriers),
  });

export function useSaveCarrier() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...b }: CarrierInput & { id?: string }) =>
      api(
        id ? 'PATCH' : 'POST',
        id ? `/carriers/${id}` : '/carriers',
        z.object({ carrier: Carrier }),
        b,
      ),
    // The trip costs show the carrier's checks: they are read again too.
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ALL });
      void qc.invalidateQueries({ queryKey: ['trip-costs'] });
    },
  });
}

export function useDeleteCarrier() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api('DELETE', `/carriers/${id}`, z.object({ ok: z.literal(true) })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ALL }),
  });
}

export const useCarrierInvoices = (carrierId: string) =>
  useQuery({
    queryKey: invoicesKey(carrierId),
    queryFn: () =>
      api(
        'GET',
        `/carriers/${carrierId}/invoices`,
        z.object({ invoices: z.array(CarrierInvoice) }),
      ).then((r) => r.invoices),
  });

function useCarrierInvoiceChange<T>(carrierId: string, fn: (v: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: invoicesKey(carrierId) });
      void qc.invalidateQueries({ queryKey: PAYABLES });
    },
  });
}

const OneInvoice = z.object({ invoice: CarrierInvoice });

export const useAddCarrierInvoice = (carrierId: string) =>
  useCarrierInvoiceChange(carrierId, (b: CarrierInvoiceInput) =>
    api('POST', `/carriers/${carrierId}/invoices`, OneInvoice, b),
  );

export const useMarkCarrierInvoicePaid = (carrierId: string) =>
  useCarrierInvoiceChange(carrierId, ({ id, paidOn }: { id: string; paidOn: string | null }) =>
    api('PATCH', `/carrier-invoices/${id}`, OneInvoice, { paidOn }),
  );

export const useDeleteCarrierInvoice = (carrierId: string) =>
  useCarrierInvoiceChange(carrierId, (id: string) =>
    api('DELETE', `/carrier-invoices/${id}`, z.object({ ok: z.literal(true) })),
  );
