import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** Фактурите FatturaPA (SPEC инв. 71). Сумите са цели центове от сървъра. */
export const REGIMES = ['IVA22', 'N2_1_UE', 'N2_1_EXTRA', 'N3_4'] as const;
export type Regime = (typeof REGIMES)[number];
export const PAYMENT_METHODS = ['MP05', 'MP01', 'MP08', 'MP12'] as const;
/** Класът тегло по легендата на MIT (SPEC инв. 90). */
export const FUEL_CLASSES = ['A', 'B', 'C', 'D'] as const;
export type FuelClass = (typeof FUEL_CLASSES)[number];
export const FUEL_STATUSES = [
  'NOT_REQUIRED',
  'OK',
  'CONTRACT_UNKNOWN',
  'CLASS_UNKNOWN',
  'MIT_MISSING',
] as const;
export type FuelStatus = (typeof FUEL_STATUSES)[number];

/** Делът на горивото на реда: записаният за издадената, сметнатият сега за черновата. */
const Fuel = z.object({
  status: z.enum(FUEL_STATUSES),
  fuelClass: z.enum(FUEL_CLASSES).nullable(),
  bp: z.number().nullable(),
  period: z.string().nullable(),
  quotaCents: z.number().nullable(),
});
export type Fuel = z.infer<typeof Fuel>;

const Line = z.object({
  id: z.string(),
  seq: z.number(),
  tripId: z.string().nullable(),
  description: z.string(),
  quantity: z.number(),
  unitPriceCents: z.number(),
  vatRate: z.number(),
  natura: z.string().nullable(),
  legalRef: z.string().nullable(),
  regime: z.enum(REGIMES).nullable(),
  fuelClass: z.enum(FUEL_CLASSES).nullable(),
  fuel: Fuel.nullable(),
});
export const Invoice = z.object({
  id: z.string(),
  status: z.enum(['DRAFT', 'ISSUED']),
  number: z.string().nullable(),
  issueDate: z.string(),
  dueDate: z.string().nullable(),
  /** A draft without its own due date: the one the customer terms give for its saved date (SPEC inv. 95). */
  termsDueDate: z.string().nullable().optional(),
  paymentMethod: z.string().nullable(),
  bollo: z.boolean(),
  splitPayment: z.boolean(),
  bolloSuggested: z.boolean(),
  causale: z.string().nullable(),
  taxableCents: z.number(),
  vatCents: z.number(),
  totalCents: z.number(),
  customer: z.object({ id: z.string().nullable(), name: z.string() }),
  fileName: z.string().nullable(),
  issuedAt: z.string().nullable(),
  sentAt: z.string().nullable(),
  paidAt: z.string().nullable(),
  /** Плащанията (SPEC инв. 95): дължимото е общата сума, при split payment — основата. */
  dueCents: z.number(),
  paidCents: z.number(),
  outstandingCents: z.number(),
  payments: z.array(
    z.object({
      id: z.string(),
      paidOn: z.string(),
      amountCents: z.number(),
      note: z.string().nullable(),
    }),
  ),
  warnings: z.array(z.string()),
  lines: z.array(Line),
  fuelPending: z.boolean(),
  problems: z.array(z.string()),
});
export type Invoice = z.infer<typeof Invoice>;
const One = z.object({ invoice: Invoice });

export interface LineInput {
  tripId: string | null;
  description: string;
  quantity: number;
  unitPriceCents: number;
  regime: Regime;
  fuelClass: FuelClass | null;
}
export interface DraftInput {
  issueDate: string;
  dueDate: string | null;
  paymentMethod: string | null;
  bollo: boolean;
  splitPayment: boolean;
  causale: string | null;
  lines: LineInput[];
}

const ALL = ['invoices'] as const;
/** „Da incassare“ in Scadenze: every invoice change (issue, payment, delete) can move it. */
export const RECEIVABLES = ['receivables'] as const;

export const useInvoices = (year: number) =>
  useQuery({
    queryKey: [...ALL, 'year', year],
    queryFn: () =>
      api('GET', `/invoices?year=${year}`, z.object({ invoices: z.array(Invoice) })).then(
        (r) => r.invoices,
      ),
  });

export const useInvoice = (id: string, enabled = true) =>
  useQuery({
    queryKey: [...ALL, 'one', id],
    enabled,
    queryFn: () => api('GET', `/invoices/${id}`, One).then((r) => r.invoice),
  });

export const useBillableTrips = (customerId: string | null) =>
  useQuery({
    queryKey: [...ALL, 'billable', customerId],
    enabled: Boolean(customerId),
    queryFn: () =>
      api(
        'GET',
        `/invoices/billable?customerId=${customerId ?? ''}`,
        z.object({
          trips: z.array(
            z.object({
              id: z.string(),
              date: z.string(),
              reference: z.string().nullable(),
              priceCents: z.number().nullable(),
              status: z.string(),
            }),
          ),
        }),
      ).then((r) => r.trips),
  });

/** Промяна, която връща фактурата: тя влиза в кеша на място, списъците се четат отново. */
export function useInvoiceChange<T>(fn: (v: T) => Promise<Invoice>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (inv) => {
      qc.setQueryData([...ALL, 'one', inv.id], inv);
      void qc.invalidateQueries({ queryKey: ALL });
      void qc.invalidateQueries({ queryKey: RECEIVABLES });
    },
  });
}

export const useCreateInvoice = () =>
  useInvoiceChange((b: { customerId: string; tripIds: string[] }) =>
    api('POST', '/invoices', One, b).then((r) => r.invoice),
  );
export const useSaveInvoice = () =>
  useInvoiceChange(({ id, ...b }: DraftInput & { id: string }) =>
    api('PUT', `/invoices/${id}`, One, b).then((r) => r.invoice),
  );
export const useIssueInvoice = () =>
  useInvoiceChange((id: string) =>
    api('POST', `/invoices/${id}/issue`, One).then((r) => r.invoice),
  );
export const useInvoiceStatus = () =>
  useInvoiceChange(({ id, ...b }: { id: string; sent: boolean }) =>
    api('POST', `/invoices/${id}/status`, One, b).then((r) => r.invoice),
  );
export function useDeleteInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api('DELETE', `/invoices/${id}`, z.object({ ok: z.literal(true) })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ALL }),
  });
}

export const invoiceXmlUrl = (id: string) => `/api/v1/invoices/${id}/fatturapa.xml`;
export const invoicePdfUrl = (id: string) => `/api/v1/invoices/${id}/pdf`;
