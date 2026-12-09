import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import {
  ConfigAnswer,
  DriverMonth,
  Grid,
  PayrollDriver,
  type InfoConfig,
  type PayrollConfig,
  type PunchKind,
} from './payrollSchemas';

export * from './payrollSchemas';

/** Presenze — часовете за заплатите (SPEC инв. 91). Сървърът смята; уебът показва и праща поправки с причина. */

const Ok = z.object({}).passthrough();
const Created = z.object({ id: z.string() });

export const exportUrl = (month: string, kind: 'csv' | 'xlsx') =>
  `/api/v1/payroll/months/${month}/export.${kind}`;
export const pdfUrl = (driverId: string, month: string) =>
  `/api/v1/payroll/drivers/${driverId}/months/${month}/pdf`;

export const usePayrollConfig = (enabled = true) =>
  useQuery({
    queryKey: ['payroll', 'config'],
    queryFn: () => api('GET', '/payroll/config', ConfigAnswer),
    enabled,
  });

export const usePayrollDrivers = (enabled = true) =>
  useQuery({
    queryKey: ['payroll', 'drivers'],
    queryFn: () =>
      api('GET', '/payroll/drivers', z.object({ drivers: z.array(PayrollDriver) })).then(
        (r) => r.drivers,
      ),
    enabled,
  });

export const usePayrollMonth = (month: string, enabled = true) =>
  useQuery({
    queryKey: ['payroll', 'month', month],
    queryFn: () => api('GET', `/payroll/months/${month}`, Grid),
    enabled,
  });

export const useDriverMonth = (driverId: string | null, month: string) =>
  useQuery({
    queryKey: ['payroll', 'driver', driverId, month],
    queryFn: () => api('GET', `/payroll/drivers/${driverId ?? ''}/months/${month}`, DriverMonth),
    enabled: driverId !== null,
  });

/**
 * Всяка промяна в Presenze чете наново всичко под ['payroll'] — сметката е на сървъра. Включването и изключването
 * четат и /me: менюто и страницата зависят от `me.payroll`.
 */
function usePayrollMutation<V, T>(fn: (v: V) => Promise<T>, alsoMe = false) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // Паролата и TOTP не остават в кеша на заявките.
    gcTime: 0,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['payroll'] });
      if (alsoMe) await qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

/** Без полетата на информацията сървърът ги оставя както са — двете форми не се презаписват една друга. */
export const useSavePayrollConfig = () =>
  usePayrollMutation((v: PayrollConfig & Partial<InfoConfig>) =>
    api('PUT', '/payroll/config', Ok, v),
  );
export const useEnablePayroll = () =>
  usePayrollMutation(
    (v: { acceptContractVersion: string; password: string; totpCode?: string }) =>
      api('POST', '/payroll/enable', Ok, v),
    true,
  );
export const useDisablePayroll = () =>
  usePayrollMutation(
    (v: { password: string; totpCode?: string }) => api('POST', '/payroll/disable', Ok, v),
    true,
  );
export const useSavePayrollDriver = () =>
  usePayrollMutation(
    (v: {
      id: string;
      payrollCode: string | null;
      employment: PayrollDriver['employment'];
      trasfertista?: boolean;
      payrollG1?: boolean;
    }) =>
      api('PUT', `/payroll/drivers/${v.id}`, Ok, {
        payrollCode: v.payrollCode,
        employment: v.employment,
        ...(v.trasfertista === undefined ? {} : { trasfertista: v.trasfertista }),
        ...(v.payrollG1 === undefined ? {} : { payrollG1: v.payrollG1 }),
      }),
  );
export const useAddPunch = () =>
  usePayrollMutation(
    (v: { driverId: string; kind: PunchKind; at: string; reason: string; replaces?: string }) =>
      api('POST', '/payroll/punches', Created, v),
  );
export const useVoidPunches = () =>
  usePayrollMutation((v: { ids: string[]; reason: string }) =>
    api('POST', '/payroll/punches/void', Ok, v),
  );
export const useAddAdjustment = () =>
  usePayrollMutation(
    (v: {
      driverId: string;
      date: string;
      category: 'WORK' | 'AVAILABLE';
      minutes: number;
      reason: string;
    }) => api('POST', '/payroll/adjustments', Created, v),
  );
export const useVoidAdjustment = () =>
  usePayrollMutation((v: { id: string; reason: string }) =>
    api('POST', `/payroll/adjustments/${v.id}/void`, Ok, { reason: v.reason }),
  );
const Closed = z.object({ month: z.string(), closed: z.number(), skipped: z.number() });
export const useCloseMonth = () =>
  usePayrollMutation((month: string) => api('POST', `/payroll/months/${month}/close`, Closed, {}));
export const useReopenMonth = () =>
  usePayrollMutation((v: { driverId: string; month: string; reason: string }) =>
    api('POST', `/payroll/drivers/${v.driverId}/months/${v.month}/reopen`, Ok, {
      reason: v.reason,
    }),
  );
