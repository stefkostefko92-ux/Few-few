import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, download } from './client';

/** Краят на договора (SPEC инв. 31) и готовият договор от мастър панела (SPEC инв. 67). */

const Closure = z.object({
  requestedAt: z.string().nullable(),
  scheduledFor: z.string().nullable(),
});
const CLOSURE = ['closure'] as const;

export const useClosure = (enabled: boolean) =>
  useQuery({ queryKey: CLOSURE, queryFn: () => api('GET', '/company/closure', Closure), enabled });

export function useRequestClosure() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { confirmName: string; password: string; totpCode: string }) =>
      api('POST', '/company/closure', z.object({ scheduledFor: z.string() }), b),
    onSuccess: () => qc.invalidateQueries({ queryKey: CLOSURE }),
  });
}

export function useCancelClosure() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api('DELETE', '/company/closure', z.object({ ok: z.literal(true) })),
    onSuccess: () => qc.invalidateQueries({ queryKey: CLOSURE }),
  });
}

/** Данните на клиента в договора; нашите (Carbon Stealth VCC) са на сървъра. */
export const ContractParty = z.object({
  ragioneSociale: z.string(),
  sedeLegale: z.string(),
  partitaIva: z.string(),
  codiceFiscale: z.string().optional(),
  rappresentante: z.string(),
  qualifica: z.string(),
  email: z.string(),
  pec: z.string().optional(),
});
export type ContractParty = z.infer<typeof ContractParty>;

export const contractFileName = (name: string): string =>
  `Contratto-Rotta-${
    name
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, ' ')
      .trim()
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 60) || 'Cliente'
  }.pdf`;

export function useContract() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { companyId?: string; party: ContractParty }) =>
      download('/master/contracts', b),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['master', 'companies'] }),
  });
}
