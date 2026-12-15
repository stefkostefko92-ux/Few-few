import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/**
 * SdI през Invoicetronic с ключа на фирмата (SPEC инв. 106): ключът (ADMIN+), номерацията на файловете,
 * изпращането на издадена фактура и опитите (MANAGER+), получените фактури. Ключът и XML-ът не идват тук.
 */

export const SDI_STATUSES = [
  'QUEUED',
  'SENT',
  'DELIVERED',
  'NOT_DELIVERABLE',
  'REJECTED',
  'DUPLICATE',
  'INVALID',
  'FAILED',
] as const;
export type SdiStatus = (typeof SDI_STATUSES)[number];
/** Нов опит е позволен само след тези (сървърът пази същото правило). */
export const RESENDABLE: readonly SdiStatus[] = ['REJECTED', 'INVALID', 'FAILED'];
const MANAGED: readonly SdiStatus[] = ['QUEUED', 'SENT', 'DELIVERED', 'NOT_DELIVERABLE'];
/**
 * Опит, който заключва ръчната отметка „Inviata“ (409 `SDI_MANAGED`) — като `locksManualMark` на сървъра:
 * `SENT` със спряна проверка не заключва, човекът записва видяното в Invoicetronic.
 */
export const locksManualMark = (s: { status: SdiStatus; nextAttemptAt: string | null }): boolean =>
  MANAGED.includes(s.status) && (s.status !== 'SENT' || s.nextAttemptAt !== null);

const Account = z.object({
  mode: z.enum(['LIVE', 'TEST']),
  last4: z.string(),
  setAt: z.string(),
});
export type SdiAccount = z.infer<typeof Account>;
export const SdiState = z.object({
  enabled: z.boolean(),
  account: Account.nullable(),
  nextProgressivo: z.string().optional(),
});
export type SdiState = z.infer<typeof SdiState>;

const SdiErr = z.object({ code: z.string().nullable(), description: z.string().nullable() });
export const Submission = z.object({
  id: z.string(),
  attempt: z.number(),
  mode: z.enum(['LIVE', 'TEST']),
  fileName: z.string(),
  progressivo: z.string(),
  status: z.enum(SDI_STATUSES),
  identifier: z.string().nullable(),
  sdiState: z.string().nullable(),
  errors: z.array(SdiErr).nullable(),
  error: z.string().nullable(),
  tries: z.number(),
  nextAttemptAt: z.string().nullable(),
  sentAt: z.string().nullable(),
  outcomeAt: z.string().nullable(),
  createdAt: z.string(),
});
export type Submission = z.infer<typeof Submission>;

export const Received = z.object({
  id: z.string(),
  mode: z.enum(['LIVE', 'TEST']),
  supplierName: z.string().nullable(),
  supplierVat: z.string().nullable(),
  carrierId: z.string().nullable(),
  documents: z.array(z.object({ number: z.string().nullable(), date: z.string().nullable() })),
  fileName: z.string().nullable(),
  identifier: z.string().nullable(),
  dateSent: z.string().nullable(),
  downloadedAt: z.string().nullable(),
});
export type Received = z.infer<typeof Received>;

const SDI = ['sdi'] as const;
const invoiceKey = (id: string) => [...SDI, 'invoice', id] as const;

export const useSdi = () =>
  useQuery({ queryKey: [...SDI, 'state'], queryFn: () => api('GET', '/sdi', SdiState) });

export const useInvoiceSdi = (invoiceId: string, enabled: boolean) =>
  useQuery({
    queryKey: invoiceKey(invoiceId),
    enabled,
    queryFn: () =>
      api('GET', `/invoices/${invoiceId}/sdi`, z.object({ submissions: z.array(Submission) })).then(
        (r) => r.submissions,
      ),
    // Опит в ход: резултатът идва от работника — списъкът се чете наново, докато чака.
    refetchInterval: (q) =>
      q.state.data?.some((s) => s.status === 'QUEUED' || s.status === 'SENT') ? 30_000 : false,
  });

export const useSdiInbox = (enabled: boolean) =>
  useQuery({
    queryKey: [...SDI, 'inbox'],
    enabled,
    queryFn: () =>
      api('GET', '/sdi/inbox', z.object({ invoices: z.array(Received) })).then((r) => r.invoices),
  });

export const sdiInboxXmlPath = (id: string) => `/sdi/inbox/${id}/xml`;

type Auth = { password: string; totpCode?: string };

function useSdiMutation<V, R>(fn: (v: V) => Promise<R>, extra: readonly string[] = []) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: SDI });
      for (const k of extra) await qc.invalidateQueries({ queryKey: [k] });
    },
  });
}

/** Ключът: паролата и кодът тръгват само със заявката — нито ключът, нито паролата остават в кеша. */
export const useSetSdiKey = () =>
  useSdiMutation((v: Auth & { key: string }) =>
    api('PUT', '/sdi/key', z.object({ account: Account }), v),
  );
export const useRemoveSdiKey = () =>
  useSdiMutation(
    (_: void) => api('DELETE', '/sdi/key', z.object({ account: z.null() })),
    ['invoices'],
  );
export const useSetSdiSequence = () =>
  useSdiMutation((v: { lastUsed: string }) =>
    api('PUT', '/sdi/sequence', z.object({ nextProgressivo: z.string() }), v),
  );
export const useSendSdi = () =>
  useSdiMutation(
    (v: { invoiceId: string; confirmNotAtSdi?: true }) =>
      api(
        'POST',
        `/invoices/${v.invoiceId}/sdi`,
        z.object({ submission: Submission }),
        v.confirmNotAtSdi ? { confirmNotAtSdi: true } : undefined,
      ),
    ['invoices'],
  );
