import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { OwnPayment, Plan, Terms } from './billing';
import { api } from './client';
import type { Reauth } from './master';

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
  refundedCents: z.number().nullable(),
  refundedVatCents: z.number().nullable(),
  creditNoteNumber: z.string().nullable(),
  creditNoteDate: z.string().nullable(),
  /** Последният ден на срока, календарен ден в Рим (`YYYY-MM-DD`). */
  invoiceDue: z.iso.date().nullable(),
  creditNoteDue: z.iso.date().nullable(),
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
    mutationFn: (v: { id: string; reason: string; amountCents?: number } & Reauth) =>
      api('POST', `/master/billing/payments/${v.id}/refunded`, Ok, {
        reason: v.reason,
        ...(v.amountCents === undefined ? {} : { amountCents: v.amountCents }),
        password: v.password,
        totpCode: v.totpCode,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: M.payments }),
  });
}

/** Кредитното известие по връщането (чл. 115 ЗДДС) — издава се извън Rotta, тук се отбелязва. */
export function useMarkCreditNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; creditNoteNumber: string; creditNoteDate: string }) =>
      api('POST', `/master/billing/payments/${v.id}/credit-note`, Ok, {
        creditNoteNumber: v.creditNoteNumber,
        creditNoteDate: v.creditNoteDate,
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
