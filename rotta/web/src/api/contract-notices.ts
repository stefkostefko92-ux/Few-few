import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import type { Reauth } from './master';

/** Известието за нова версия на договора от мастър панела (SPEC инв. 110, т. 8.2 от условията). */

const Notice = z.object({
  id: z.string(),
  version: z.string(),
  previousVersion: z.string().nullable(),
  effectiveOn: z.string(),
  createdAt: z.string(),
  counts: z.object({ sent: z.number(), pending: z.number(), failed: z.number() }),
  failed: z.array(
    z.object({
      companyName: z.string(),
      email: z.string().nullable(),
      error: z.enum(['NO_OWNER', 'SEND_FAILED']),
    }),
  ),
  /** Пратените по-късно: за тях версията важи от по-късна дата — 30 дни от пращането (т. 8.2). */
  later: z.array(
    z.object({ companyName: z.string(), email: z.string().nullable(), effectiveOn: z.string() }),
  ),
});
export type ContractNotice = z.infer<typeof Notice>;

const Changes = z.object({
  it: z.array(z.string()),
  en: z.array(z.string()),
  bg: z.array(z.string()),
});

const KEY = ['master', 'contract-notices'] as const;
/** Условията за плащане се сменят с известието — и тяхната заявка се чете пак. */
const TERMS_KEY = ['master', 'billing', 'config'] as const;

export const useContractNotices = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () =>
      api(
        'GET',
        '/master/contract-notices',
        z.object({
          contractVersion: z.string(),
          changes: Changes.nullable(),
          minDays: z.number(),
          notices: z.array(Notice),
        }),
      ),
  });

export function useIssueNotice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { effectiveOn: string } & Reauth) =>
      api(
        'POST',
        '/master/contract-notices',
        z.object({ notice: z.object({ id: z.string() }) }),
        b,
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: TERMS_KEY });
    },
  });
}

export function useResendNotice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...b }: { id: string } & Reauth) =>
      api('POST', `/master/contract-notices/${id}/resend`, z.object({ ok: z.boolean() }), b),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}
