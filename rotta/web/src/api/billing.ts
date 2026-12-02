import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import type { Reauth } from './master';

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
const https = z.url().refine((u) => u.startsWith('https://'));
export const Terms = z.object({ version: z.string(), conditionsUrl: https, dpaUrl: https });
export type Terms = z.infer<typeof Terms>;

const Plan = z.object({
  id: z.string(),
  maxDrivers: z.number().nullable(),
  months: z.number(),
  priceCents: z.number(),
});
export type Plan = z.infer<typeof Plan>;

const OwnPayment = z.object({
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

/** Мастър панелът — плащанията (SPEC инв. 66). Ключът и тайната на webhook-а не идват никога. */
const Config = z.object({
  environment: z.enum(['SANDBOX', 'PRODUCTION']),
  active: z.boolean(),
  keySet: z.boolean(),
  webhook: z.boolean(),
  disputes: z.boolean(),
});
export type BillingConfig = z.infer<typeof Config>;

const MasterPlan = Plan.extend({
  active: z.boolean(),
  createdAt: z.string(),
  payments: z.number(),
});
export type MasterPlan = z.infer<typeof MasterPlan>;

const MasterPayment = OwnPayment.extend({
  companyId: z.string().nullable(),
  companyName: z.string(),
  vatNumber: z.string(),
  billingName: z.string(),
  billingAddress: z.string(),
  viesName: z.string().nullable(),
  viesAddress: z.string().nullable(),
  viesRequestId: z.string().nullable(),
  viesCheckedAt: z.string().nullable(),
  environment: z.enum(['SANDBOX', 'PRODUCTION']),
  revolutOrderId: z.string().nullable(),
  reviewReason: z.string().nullable(),
  invoicedAt: z.string().nullable(),
  refundedAt: z.string().nullable(),
  invoiceDue: z.string().nullable(),
});
export type MasterPayment = z.infer<typeof MasterPayment>;

const Dispute = z.object({
  id: z.string(),
  revolutDisputeId: z.string(),
  state: z.string(),
  reason: z.string().nullable(),
  amountCents: z.number().nullable(),
  dueAt: z.string().nullable(),
  createdAt: z.string(),
  payment: z.object({ id: z.string(), companyName: z.string(), totalCents: z.number() }).nullable(),
});
export type Dispute = z.infer<typeof Dispute>;

const M = {
  config: ['master', 'billing', 'config'] as const,
  plans: ['master', 'billing', 'plans'] as const,
  payments: ['master', 'billing', 'payments'] as const,
  disputes: ['master', 'billing', 'disputes'] as const,
};

export const useBillingConfig = () =>
  useQuery({
    queryKey: M.config,
    queryFn: () =>
      api(
        'GET',
        '/master/billing/config',
        z.object({
          config: Config,
          webhookUrl: z.string(),
          terms: Terms.nullable(),
          builtInTerms: Terms,
        }),
      ),
  });

export function useSaveBillingConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      b: { environment: BillingConfig['environment']; active: boolean; secret?: string } & Reauth,
    ) => api('PUT', '/master/billing/config', z.object({ config: Config }), b),
    onSuccess: () => qc.invalidateQueries({ queryKey: M.config }),
  });
}

export function useSaveTerms() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: Terms & Reauth) =>
      api('PUT', '/master/billing/terms', z.object({ terms: Terms }), b),
    onSuccess: () => qc.invalidateQueries({ queryKey: M.config }),
  });
}

export const useMasterPlans = () =>
  useQuery({
    queryKey: M.plans,
    queryFn: () =>
      api('GET', '/master/billing/plans', z.object({ plans: z.array(MasterPlan) })).then(
        (r) => r.plans,
      ),
  });

export function useCreatePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { maxDrivers: number | null; months: number; priceCents: number }) =>
      api('POST', '/master/billing/plans', z.object({ plan: z.object({ id: z.string() }) }), b),
    onSuccess: () => qc.invalidateQueries({ queryKey: M.plans }),
  });
}

export function useTogglePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; active: boolean }) =>
      api(
        'PATCH',
        `/master/billing/plans/${v.id}`,
        z.object({ plan: z.object({ id: z.string() }) }),
        {
          active: v.active,
        },
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: M.plans }),
  });
}

export const useMasterPayments = () =>
  useQuery({
    queryKey: M.payments,
    queryFn: () =>
      api('GET', '/master/billing/payments', z.object({ payments: z.array(MasterPayment) })).then(
        (r) => r.payments,
      ),
  });

const Ok = z.object({ ok: z.literal(true) });

export function useMarkInvoiced() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; invoiceNumber: string; invoiceDate: string }) =>
      api('POST', `/master/billing/payments/${v.id}/invoice`, Ok, {
        invoiceNumber: v.invoiceNumber,
        invoiceDate: v.invoiceDate,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: M.payments }),
  });
}

export function useMarkRefunded() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; reason: string } & Reauth) =>
      api('POST', `/master/billing/payments/${v.id}/refunded`, Ok, {
        reason: v.reason,
        password: v.password,
        totpCode: v.totpCode,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: M.payments }),
  });
}

export const useDisputes = () =>
  useQuery({
    queryKey: M.disputes,
    queryFn: () =>
      api('GET', '/master/billing/disputes', z.object({ disputes: z.array(Dispute) })).then(
        (r) => r.disputes,
      ),
  });
