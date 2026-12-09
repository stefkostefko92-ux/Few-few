import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import { keys } from './queries';
import { PALLET_TYPES, VALUED_TYPES } from './cargo-schemas';

export * from './cargo-schemas';

/** Палетите и ваучерите (SPEC инв. 100, чл. 17-ter DL 21/2022): сумите са цели центове, датите YYYY-MM-DD. */

const Indicative = z.object({
  cents: z.number().int(),
  valueCents: z.number().int(),
  publishedOn: z.string(),
});

export const VOUCHER_STAGES = [
  'REQUEST',
  'REQUEST_LATE',
  'AWAIT_RETURN',
  'PAYMENT_DUE',
  'RETURN',
  'ON_REQUEST',
] as const;
export const VOUCHER_FIELDS = [
  'number',
  'obligorName',
  'obligorTaxId',
  'obligorEmail',
  'beneficiaryName',
  'beneficiaryTaxId',
] as const;

export const Voucher = z.object({
  id: z.string(),
  direction: z.enum(['ISSUED', 'RECEIVED']),
  number: z.string().nullable(),
  issuedOn: z.string(),
  dueOn: z.string(),
  obligorName: z.string().nullable(),
  obligorTaxId: z.string().nullable(),
  obligorEmail: z.string().nullable(),
  beneficiaryName: z.string().nullable(),
  beneficiaryTaxId: z.string().nullable(),
  palletType: z.enum(PALLET_TYPES),
  palletTypeName: z.string().nullable(),
  quantity: z.number().int(),
  quality: z.string().nullable(),
  customerId: z.string().nullable(),
  stopId: z.string().nullable(),
  status: z.enum(['OPEN', 'RETURNED', 'PAID', 'CANCELLED']),
  returnedQty: z.number().int(),
  recoveryRequestedOn: z.string().nullable(),
  paidCents: z.number().int().nullable(),
  paidOn: z.string().nullable(),
  cancelReason: z.string().nullable(),
  createdByName: z.string(),
  anonymizedAt: z.string().nullable().default(null),
  missing: z.array(z.enum(VOUCHER_FIELDS)),
  stage: z.object({ stage: z.enum(VOUCHER_STAGES), daysLeft: z.number().int() }).nullable(),
  indicative: Indicative.nullable(),
});
export type Voucher = z.infer<typeof Voucher>;

export const PalletValue = z.object({
  id: z.string(),
  palletType: z.enum(VALUED_TYPES),
  valueCents: z.number().int(),
  publishedOn: z.string(),
  source: z.string(),
});
export type PalletValue = z.infer<typeof PalletValue>;

export const SettleStop = z.object({
  id: z.string(),
  tripId: z.string(),
  kind: z.enum(['PICKUP', 'DELIVERY', 'RETURN']),
  name: z.string(),
  completedAt: z.string().nullable(),
  palletType: z.enum(PALLET_TYPES).nullable(),
  palletTypeName: z.string().nullable(),
  palletCount: z.number().int().nullable(),
  palletsReturned: z.number().int().nullable(),
  customer: z.object({ id: z.string(), name: z.string() }).nullable(),
  tripDate: z.string(),
  tripReference: z.string().nullable(),
  missing: z.number().int(),
  indicative: Indicative.nullable(),
});
export type SettleStop = z.infer<typeof SettleStop>;

export const palletKeys = {
  vouchers: (status: 'OPEN' | 'CLOSED') => ['pallets', 'vouchers', status] as const,
  values: ['pallets', 'values'] as const,
  settle: ['pallets', 'settle'] as const,
  due: ['pallets', 'due'] as const,
};

const VoucherList = z.object({ vouchers: z.array(Voucher) });
const VoucherAnswer = z.object({ voucher: Voucher });

export const useVouchers = (status: 'OPEN' | 'CLOSED') =>
  useQuery({
    queryKey: palletKeys.vouchers(status),
    queryFn: async () =>
      (await api('GET', `/pallets/vouchers?status=${status}`, VoucherList)).vouchers,
  });
export const useVouchersDue = (enabled = true) =>
  useQuery({
    queryKey: palletKeys.due,
    queryFn: async () => (await api('GET', '/pallets/due', VoucherList)).vouchers,
    enabled,
  });
export const usePalletValues = () =>
  useQuery({
    queryKey: palletKeys.values,
    queryFn: async () =>
      (await api('GET', '/pallets/values', z.object({ values: z.array(PalletValue) }))).values,
  });
export const useToSettle = () =>
  useQuery({
    queryKey: palletKeys.settle,
    queryFn: async () =>
      (await api('GET', '/pallets/to-settle', z.object({ stops: z.array(SettleStop) }))).stops,
  });

/** След всяка промяна — всички списъци на палетите (етапите и сумите зависят един от друг). */
function usePalletMutation<V>(fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pallets'] }),
  });
}

export type VoucherInput = Record<string, unknown> & { direction: 'ISSUED' | 'RECEIVED' };
export const useCreateVoucher = () =>
  usePalletMutation(
    async (v: VoucherInput) => (await api('POST', '/pallets/vouchers', VoucherAnswer, v)).voucher,
  );

export type VoucherAction =
  | { action: 'return'; body: { quantity: number } }
  | { action: 'request'; body: { requestedOn: string } }
  | { action: 'pay'; body: { cents: number; paidOn: string } }
  | { action: 'cancel'; body: { reason: string } };
export const useVoucherAction = (id: string) =>
  usePalletMutation(
    async (a: VoucherAction) =>
      (await api('POST', `/pallets/vouchers/${id}/${a.action}`, VoucherAnswer, a.body)).voucher,
  );

/** Анонимизиране на затворен ваучер (SPEC инв. 100): ADMIN+. */
export const useAnonymizeVoucher = (id: string) =>
  usePalletMutation(async () =>
    api('POST', `/pallets/vouchers/${id}/anonymize`, z.object({ ok: z.literal(true) }), {}),
  );

export const useAddPalletValue = () =>
  usePalletMutation(async (v: Omit<PalletValue, 'id'>) =>
    api('POST', '/pallets/values', z.object({ value: PalletValue }), v),
  );
export const useDeletePalletValue = () =>
  usePalletMutation(async (id: string) => api('DELETE', `/pallets/values/${id}`, z.unknown()));

/** Върнатите на място на приключена спирка; курсът се опреснява. */
export function useSetPalletsReturned(tripId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { stopId: string; palletsReturned: number | null }) =>
      api('PUT', `/stops/${v.stopId}/pallets`, z.unknown(), { palletsReturned: v.palletsReturned }),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.trip(tripId) }),
        qc.invalidateQueries({ queryKey: ['pallets'] }),
      ]),
  });
}

export const voucherPdfUrl = (id: string): string => `/api/v1/pallets/vouchers/${id}/pdf`;
