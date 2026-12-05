import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import { Invoice, RECEIVABLES, useInvoiceChange } from './invoices';
import { keys } from './queries';

/**
 * Плащанията по издадените фактури, условията на клиента, вземанията и задълженията (SPEC инв. 95): MANAGER+.
 * Етапите идват от сървъра (чл. 83-bis DL 112/2008) — сведение, не правен съвет.
 */
export const PAYMENT_STAGES = ['OPEN', 'OVERDUE', 'INTEREST', 'SANCTION'] as const;
export type PaymentStage = (typeof PAYMENT_STAGES)[number];

/** Сумите са в INTEGER на сървъра: до 21 474 836,47 €. */
export const MAX_INVOICE_CENTS = 2_147_483_647;

const OpenItem = z.object({
  id: z.string(),
  number: z.string(),
  party: z.string(),
  issueDate: z.string(),
  dueDate: z.string().nullable(),
  outstandingCents: z.number(),
  stage: z.enum(PAYMENT_STAGES),
  daysFromIssue: z.number(),
  daysOverdue: z.number(),
});
export type OpenItem = z.infer<typeof OpenItem>;
/** `truncated`: more than the server's 500 — the newest are not in the list. */
const Items = z.object({ items: z.array(OpenItem), truncated: z.boolean().optional() });
export type OpenItems = z.infer<typeof Items>;

const One = z.object({ invoice: Invoice });
/** Фактурите на подизпълнителите менят „Da pagare“. */
export const PAYABLES = ['payables'] as const;

export const useReceivables = (enabled: boolean) =>
  useQuery({
    queryKey: RECEIVABLES,
    enabled,
    queryFn: () => api('GET', '/receivables', Items),
  });

export const usePayables = (enabled: boolean) =>
  useQuery({
    queryKey: PAYABLES,
    enabled,
    queryFn: () => api('GET', '/payables', Items),
  });

export interface PaymentInput {
  invoiceId: string;
  paidOn: string;
  amountCents: number;
  note: string | null;
}

export const useAddPayment = () =>
  useInvoiceChange(({ invoiceId, ...b }: PaymentInput) =>
    api('POST', `/invoices/${invoiceId}/payments`, One, b).then((r) => r.invoice),
  );

export const useDeletePayment = () =>
  useInvoiceChange(({ invoiceId, paymentId }: { invoiceId: string; paymentId: string }) =>
    api('DELETE', `/invoices/${invoiceId}/payments/${paymentId}`, One).then((r) => r.invoice),
  );

export interface PaymentTerms {
  paymentDays: number | null;
  paymentEndOfMonth: boolean;
}

export function useSavePaymentTerms(customerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: PaymentTerms) =>
      api(
        'PUT',
        `/customers/${customerId}/payment-terms`,
        z.object({ warnings: z.array(z.string()) }),
        b,
      ).then((r) => r.warnings),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.customers }),
  });
}
