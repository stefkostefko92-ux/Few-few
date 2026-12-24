import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import { HttpsUrl } from './schemas';

/** Абонаментът през Revolut (SPEC инв. 66). Сумите идват само от сървъра; клиентът не праща суми. */

export const PaymentStatus = z.enum([
  'PENDING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
  'TO_REVIEW',
  'REFUNDED',
]);
export type PaymentStatus = z.infer<typeof PaymentStatus>;
const Regime = z.enum(['REVERSE_CHARGE', 'BG_VAT']);
export type Regime = z.infer<typeof Regime>;

/** Условията и договорът по чл. 28 GDPR — само https адреси (отварят се в нов прозорец). */
export const Terms = z.object({ version: z.string(), conditionsUrl: HttpsUrl, dpaUrl: HttpsUrl });
export type Terms = z.infer<typeof Terms>;

export const Plan = z.object({
  id: z.string(),
  maxDrivers: z.number().nullable(),
  months: z.number(),
  priceCents: z.number(),
});
export type Plan = z.infer<typeof Plan>;

export const OwnPayment = z.object({
  id: z.string(),
  status: PaymentStatus,
  createdAt: z.string(),
  completedAt: z.string().nullable(),
  months: z.number(),
  maxDrivers: z.number().nullable(),
  netCents: z.number(),
  vatCents: z.number(),
  totalCents: z.number(),
  vatRegime: Regime,
  periodFrom: z.string().nullable(),
  periodTo: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  invoiceDate: z.string().nullable(),
});
export type OwnPayment = z.infer<typeof OwnPayment>;

const Billing = z.object({
  enabled: z.boolean(),
  subscription: z.object({
    kind: z.enum(['unlimited', 'trial', 'active', 'expired']),
    until: z.string().nullable(),
  }),
  maxDrivers: z.number().nullable(),
  drivers: z.number(),
  terms: Terms.nullable(),
  buyer: z.object({ vatNumber: z.string(), billingName: z.string(), billingAddress: z.string() }),
  plans: z.array(Plan),
  payments: z.array(OwnPayment),
});
export type Billing = z.infer<typeof Billing>;

const Quote = z.object({
  netCents: z.number(),
  vatCents: z.number(),
  totalCents: z.number(),
  regime: Regime,
  viesName: z.string().nullable(),
  /** What goes on the invoice: the VAT number valid in VIES, or a Bulgarian EIK. */
  vatNumber: z.string(),
});
export type Quote = z.infer<typeof Quote>;

export interface Buy {
  planId: string;
  vatNumber: string;
  billingName: string;
  billingAddress: string;
  termsVersion?: string;
}

/** Страницата за плащане е само на Revolut (и сървърът го проверява). */
const CHECKOUT_ORIGINS = ['https://checkout.revolut.com', 'https://sandbox-checkout.revolut.com'];
export function isRevolutCheckout(url: string): boolean {
  try {
    return CHECKOUT_ORIGINS.includes(new URL(url).origin);
  } catch {
    return false;
  }
}

const KEY = ['billing'] as const;

export const useBilling = (enabled = true) =>
  useQuery({ queryKey: KEY, queryFn: () => api('GET', '/billing', Billing), enabled });

export const useQuote = () =>
  useMutation({
    mutationFn: (b: Buy) =>
      api('POST', '/billing/quote', z.object({ quote: Quote }), b).then((r) => r.quote),
  });

export const useCheckout = () =>
  useMutation({
    mutationFn: (b: Buy) =>
      api(
        'POST',
        '/billing/checkout',
        z.object({ paymentId: z.string(), checkoutUrl: z.string() }),
        b,
      ),
  });

export function useCheckPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api(
        'POST',
        `/billing/payments/${encodeURIComponent(id)}/check`,
        z.object({ status: PaymentStatus, checked: z.boolean() }),
      ),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: KEY });
      await qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}
