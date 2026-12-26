import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** „Segnalazioni“ (SPEC инв. 81): закъснение, проверка с „no“, неуспешна спирка — отворени, докато някой не ги поеме. */
export const REPORT_KINDS = ['DELAY', 'CHECKLIST', 'STOP_FAILED'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

const Report = z.object({
  id: z.string(),
  kind: z.enum(REPORT_KINDS),
  driver: z.object({ id: z.string(), name: z.string() }),
  trip: z.object({
    id: z.string(),
    reference: z.string().nullable(),
    date: z.string(),
    /** Камионът на курса — за „Crea intervento“ (инв. 94). */
    vehicle: z.object({ id: z.string(), plate: z.string() }).nullish(),
  }),
  stop: z.object({ id: z.string(), name: z.string(), city: z.string().nullable() }).nullable(),
  meta: z.record(z.string(), z.unknown()),
  note: z.string().nullable(),
  failedItems: z
    .array(z.object({ text: z.string(), critical: z.boolean(), note: z.string().nullable() }))
    .optional(),
  reportedAt: z.string(),
  takenAt: z.string().nullable(),
  takenBy: z.string().nullable(),
  /** Записът за сервиз, тръгнал от този сигнал (инв. 94). */
  maintenanceId: z.string().nullish(),
});
export type Report = z.infer<typeof Report>;
const Page = z.object({ reports: z.array(Report), next: z.string().nullable() });
const Summary = z.object({ open: z.number() });

export type ReportStatus = 'open' | 'taken';
export const reportKeys = {
  all: ['reports'] as const,
  list: (status: ReportStatus) => ['reports', 'list', status] as const,
  summary: ['reports', 'summary'] as const,
};

export function useReports(status: ReportStatus, enabled = true) {
  return useInfiniteQuery({
    queryKey: reportKeys.list(status),
    queryFn: ({ pageParam }) =>
      api(
        'GET',
        `/reports?status=${status}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
        Page,
      ),
    initialPageParam: '',
    getNextPageParam: (last) => last.next ?? undefined,
    enabled,
  });
}

export const useReportSummary = (enabled: boolean) =>
  useQuery({
    queryKey: reportKeys.summary,
    queryFn: () => api('GET', '/reports/summary', Summary).then((r) => r.open),
    enabled,
  });

export function useTakeReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api('POST', `/reports/${id}/take`, z.object({ ok: z.literal(true) }), {}),
    onSettled: () => qc.invalidateQueries({ queryKey: reportKeys.all }),
  });
}

/** Звукът е предпочитание в базата (SPEC инв. 50, 81). */
export function useAlertSound() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (alertSound: boolean) =>
      api('PATCH', '/me', z.object({ prefs: z.object({}).passthrough() }), { alertSound }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
  });
}
