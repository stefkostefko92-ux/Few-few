import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** Presenze — часовете за заплатите (SPEC инв. 91). Сървърът смята; уебът показва и праща поправки с причина. */

export const PAY_ITEMS = [
  'ORDINARY',
  'OVERTIME',
  'NIGHT',
  'HOLIDAY',
  'SUNDAY',
  'AVAILABLE',
] as const;
export type PayItem = (typeof PAY_ITEMS)[number];
export const CCNLS = ['LOGISTICA_TRASPORTO_MERCI', 'CUSTOM'] as const;
export const EMPLOYMENTS = ['EMPLOYEE', 'SELF_EMPLOYED', 'AGENCY'] as const;
export const PUNCH_KINDS = ['START', 'BREAK_START', 'BREAK_END', 'END'] as const;
export type PunchKind = (typeof PUNCH_KINDS)[number];
export const WARNINGS = [
  'OPEN_SHIFT',
  'PUNCH_TACHO_MISMATCH',
  'NEGATIVE_ADJUSTED',
  'NO_BREAK_6H',
  'SHORT_BREAK',
  'NIGHT_OVER_10H',
  'WEEK_OVER_60',
  'AVG_OVER_48',
  'OVERTIME_YEAR_165',
] as const;
export type Warning = (typeof WARNINGS)[number];
const MonthStatus = z.enum(['OPEN', 'CLOSED', 'CONFIRMED', 'DISPUTED']);
export type MonthStatus = z.infer<typeof MonthStatus>;
const Source = z.enum(['TACHO', 'APP', 'MIXED', 'OFFICE']).nullable();
export type DaySource = z.infer<typeof Source>;
// Непознат сигнал от по-нов сървър не чупи страницата — показва се кодът.
const WarningCode = z.string();

export const PayrollConfig = z.object({
  ccnl: z.enum(CCNLS),
  weeklyNormalMin: z.number(),
  nightFromMin: z.number(),
  nightToMin: z.number(),
  patronDay: z.string().nullable(),
  useTacho: z.boolean(),
  useApp: z.boolean(),
  csvSeparator: z.enum([';', ',']),
  decimalComma: z.boolean(),
  codes: z.record(z.enum(PAY_ITEMS), z.string()),
});
export type PayrollConfig = z.infer<typeof PayrollConfig>;

const ConfigAnswer = z.object({
  config: PayrollConfig,
  enabled: z.boolean(),
  acceptedContractVersion: z.string().nullable().optional(),
  contractVersion: z.string().optional(),
  hoursInfoVersion: z.string().optional(),
});
export type ConfigAnswer = z.infer<typeof ConfigAnswer>;

const PayrollDriver = z.object({
  id: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  active: z.boolean(),
  payrollCode: z.string().nullable(),
  employment: z.enum(EMPLOYMENTS),
  infoAcknowledged: z.boolean(),
});
export type PayrollDriver = z.infer<typeof PayrollDriver>;

const Totals = z.object({
  drivingMin: z.number(),
  otherWorkMin: z.number(),
  availableMin: z.number(),
  breakMin: z.number(),
  workMin: z.number(),
  ordinaryMin: z.number(),
  overtimeMin: z.number(),
  nightMin: z.number(),
  holidayMin: z.number(),
  sundayMin: z.number(),
});
export type Totals = z.infer<typeof Totals>;

const GridRow = z.object({
  id: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  payrollCode: z.string().nullable(),
  employment: z.enum(EMPLOYMENTS),
  status: MonthStatus,
  version: z.number(),
  days: z.array(
    z.object({ date: z.string(), workMin: z.number(), source: Source, warnings: z.number() }),
  ),
  totals: Totals,
  warnings: z.array(WarningCode),
});
export type GridRow = z.infer<typeof GridRow>;
const Grid = z.object({
  month: z.string(),
  closable: z.boolean(),
  closeBy: z.string(),
  drivers: z.array(GridRow),
});
export type Grid = z.infer<typeof Grid>;

const DayRow = Totals.extend({
  date: z.string(),
  source: Source,
  adjustWorkMin: z.number(),
  adjustAvailableMin: z.number(),
  holiday: z.boolean(),
  warnings: z.array(WarningCode),
});
export type DayRow = z.infer<typeof DayRow>;

const Punch = z.object({
  id: z.string(),
  kind: z.enum(PUNCH_KINDS),
  at: z.string(),
  source: z.enum(['APP', 'OFFICE']),
  reason: z.string().nullable(),
  voided: z.boolean(),
  voidReason: z.string().nullable(),
});
export type Punch = z.infer<typeof Punch>;
const Adjustment = z.object({
  id: z.string(),
  date: z.string(),
  category: z.enum(['WORK', 'AVAILABLE']),
  minutes: z.number(),
  reason: z.string(),
  voided: z.boolean(),
});
export type Adjustment = z.infer<typeof Adjustment>;

const DriverMonth = z.object({
  driver: z.object({
    id: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    payrollCode: z.string().nullable(),
    employment: z.enum(EMPLOYMENTS),
  }),
  month: z.string(),
  status: MonthStatus,
  version: z.number(),
  result: z
    .object({
      days: z.array(DayRow),
      weeks: z.array(
        z.object({ monday: z.string(), workMin: z.number(), warnings: z.array(WarningCode) }),
      ),
      totals: Totals,
      warnings: z.array(WarningCode),
    })
    .nullable(),
  punches: z.array(Punch),
  adjustments: z.array(Adjustment),
  closes: z.array(z.object({ version: z.number(), sha256: z.string(), closedAt: z.string() })),
  confirmation: z
    .object({
      confirmedAt: z.string().nullable(),
      otherEmployer: z.boolean().nullable(),
      disputedAt: z.string().nullable(),
      disputeNote: z.string().nullable(),
      reopenedAt: z.string().nullable(),
      reopenReason: z.string().nullable(),
    })
    .nullable(),
});
export type DriverMonth = z.infer<typeof DriverMonth>;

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

export const useSavePayrollConfig = () =>
  usePayrollMutation((v: PayrollConfig) => api('PUT', '/payroll/config', Ok, v));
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
    (v: { id: string; payrollCode: string | null; employment: PayrollDriver['employment'] }) =>
      api('PUT', `/payroll/drivers/${v.id}`, Ok, {
        payrollCode: v.payrollCode,
        employment: v.employment,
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
