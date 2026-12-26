import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/**
 * Отсъствията (SPEC инв. 92). Видът и протоколът идват само за OWNER, ADMIN и консултанта; MANAGER получава
 * само одобрените, без вид — „Assente“. Календарът за „Piano“ (DISPATCHER) е само периодът.
 */

export const ABSENCE_KINDS = [
  'FERIE',
  'PERMESSO',
  'EX_FESTIVITA',
  'MALATTIA',
  'INFORTUNIO',
  'CONGEDO',
  'ALTRO',
] as const;
export type AbsenceKind = (typeof ABSENCE_KINDS)[number];
/** Само болничният и злополуката носят номер на удостоверението (PUC), без диагноза. */
export const NOTICE_KINDS: readonly AbsenceKind[] = ['MALATTIA', 'INFORTUNIO'];
export const ABSENCE_STATUSES = ['REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;

export const Absence = z.object({
  id: z.string(),
  driverId: z.string(),
  fromDate: z.string(),
  toDate: z.string(),
  /** Част от деня; null — цял ден. */
  minutes: z.number().nullable(),
  // Само за OWNER, ADMIN и консултанта. Непознат вид от по-нов сървър не чупи страницата.
  kind: z.string().optional(),
  protocol: z.string().nullable().optional(),
  status: z.enum(ABSENCE_STATUSES).optional(),
  origin: z.enum(['DRIVER', 'OFFICE']).optional(),
});
export type Absence = z.infer<typeof Absence>;

const MonthAbsences = z.object({ month: z.string(), absences: z.array(Absence) });
const One = z.object({ absence: Absence });

const CalendarRow = z.object({
  driverId: z.string(),
  fromDate: z.string(),
  toDate: z.string(),
  minutes: z.number().nullable(),
});
export type CalendarRow = z.infer<typeof CalendarRow>;
const Calendar = z.object({ enabled: z.boolean(), absences: z.array(CalendarRow) });

export const isAbsenceKind = (v: string | undefined): v is AbsenceKind =>
  (ABSENCE_KINDS as readonly string[]).includes(v ?? '');

export const useMonthAbsences = (month: string, enabled = true) =>
  useQuery({
    queryKey: ['payroll', 'absences', month],
    queryFn: () =>
      api('GET', `/payroll/absences?month=${month}`, MonthAbsences).then((r) => r.absences),
    enabled,
  });

/** Одобрените отсъствия за седмицата в „Piano“; изключен модул — празен списък. */
export const useAbsenceCalendar = (from: string, to: string, enabled = true) =>
  useQuery({
    queryKey: ['absences', 'calendar', from, to],
    queryFn: () =>
      api('GET', `/absences/calendar?from=${from}&to=${to}`, Calendar).then((r) => r.absences),
    enabled,
  });

/** Отсъстващите в деня `day` (YYYY-MM-DD). */
export const absentOn = (rows: readonly CalendarRow[], day: string): Set<string> =>
  new Set(rows.filter((a) => a.fromDate <= day && day <= a.toDate).map((a) => a.driverId));

/** Всяка промяна чете наново Presenze (дните) и календара на „Piano“. */
function useAbsenceMutation<V, T>(fn: (v: V) => Promise<T>, alsoMe = false) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // Паролата и TOTP не остават в кеша на заявките.
    gcTime: 0,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['payroll'] });
      await qc.invalidateQueries({ queryKey: ['absences'] });
      if (alsoMe) await qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

export interface NewAbsence {
  driverId: string;
  kind: AbsenceKind;
  fromDate: string;
  toDate: string;
  minutes?: number;
  protocol?: string;
}

export const useCreateAbsence = () =>
  useAbsenceMutation((v: NewAbsence) => api('POST', '/payroll/absences', One, v));
export const useDecideAbsence = () =>
  useAbsenceMutation((v: { id: string; approve: boolean }) =>
    api('POST', `/payroll/absences/${v.id}/decide`, One, { approve: v.approve }),
  );
export const useCancelAbsence = () =>
  useAbsenceMutation((id: string) => api('POST', `/payroll/absences/${id}/cancel`, One, {}));

const Ok = z.object({}).passthrough();
export const useEnableAbsences = () =>
  useAbsenceMutation(
    (v: { acceptContractVersion: string; password: string; totpCode?: string }) =>
      api('POST', '/payroll/absences/enable', Ok, v),
    true,
  );
export const useDisableAbsences = () =>
  useAbsenceMutation(
    (v: { password: string; totpCode?: string }) => api('POST', '/payroll/absences/disable', Ok, v),
    true,
  );
