import type { PayrollConfig, Prisma } from '@prisma/client';
import { z } from 'zod';
import type { Tx } from '../http/deps.js';
import { DEFAULT_WORKTIME, type WorktimeConfig } from '../domain/worktime/types.js';
import { audit } from '../services/audit.js';
import { PAY_ITEMS, type PayCodes } from './export/csv.js';

/** Настройките на часовете за заплатите (SPEC инв. 91). Без ред в базата важат стойностите на CCNL Logistica. */

export const CCNLS = ['LOGISTICA_TRASPORTO_MERCI', 'CUSTOM'] as const;
export type CcnlName = (typeof CCNLS)[number];

const code = z.string().regex(/^[A-Za-z0-9_-]{1,10}$/);
export const CodesSchema = z.strictObject({
  ORDINARY: code,
  OVERTIME: code,
  NIGHT: code,
  HOLIDAY: code,
  SUNDAY: code,
  AVAILABLE: code,
});

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const patronDay = z
  .string()
  .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/)
  .refine(
    (v) => Number(v.slice(3)) <= (DAYS_IN_MONTH[Number(v.slice(0, 2)) - 1] ?? 0),
    'несъществуващ ден',
  );
const minuteOfDay = z.number().int().min(0).max(1439);

export const ConfigBody = z
  .strictObject({
    ccnl: z.enum(CCNLS),
    weeklyNormalMin: z.number().int().min(600).max(3600),
    nightFromMin: minuteOfDay,
    nightToMin: minuteOfDay,
    patronDay: patronDay.nullable(),
    useTacho: z.boolean(),
    useApp: z.boolean(),
    csvSeparator: z.enum([';', ',']),
    decimalComma: z.boolean(),
    codes: CodesSchema,
  })
  .refine((c) => c.useTacho || c.useApp, 'поне един източник')
  // Запетаята и като разделител, и като десетична — числата не се четат.
  .refine((c) => !(c.csvSeparator === ',' && c.decimalComma), 'разделител и десетична запетая');
export type ConfigBody = z.infer<typeof ConfigBody>;

/** Кодовете по подразбиране са самите имена на перата — консултантът дава своите, никога по памет. */
export const DEFAULT_CODES: PayCodes = Object.fromEntries(PAY_ITEMS.map((i) => [i, i])) as PayCodes;

export interface PayrollSettings extends WorktimeConfig {
  ccnl: CcnlName;
  csvSeparator: ';' | ',';
  decimalComma: boolean;
  codes: PayCodes;
  enabled: boolean;
  contractVersion: string | null;
}

export const DEFAULT_SETTINGS: PayrollSettings = {
  ...DEFAULT_WORKTIME,
  ccnl: 'LOGISTICA_TRASPORTO_MERCI',
  csvSeparator: ';',
  decimalComma: true,
  codes: DEFAULT_CODES,
  enabled: false,
  contractVersion: null,
};

export function settingsOfRow(row: PayrollConfig | null): PayrollSettings {
  if (!row) return { ...DEFAULT_SETTINGS };
  const codes = CodesSchema.safeParse(row.codes);
  return {
    ccnl: row.ccnl,
    weeklyNormalMin: row.weeklyNormalMin,
    nightFromMin: row.nightFromMin,
    nightToMin: row.nightToMin,
    patronDay: row.patronDay,
    useTacho: row.useTacho,
    useApp: row.useApp,
    csvSeparator: row.csvSeparator === ',' ? ',' : ';',
    decimalComma: row.decimalComma,
    codes: codes.success ? codes.data : DEFAULT_CODES,
    enabled: row.enabledAt !== null,
    contractVersion: row.contractVersion,
  };
}

export async function loadPayrollSettings(db: Tx, companyId: string): Promise<PayrollSettings> {
  return settingsOfRow(await db.payrollConfig.findUnique({ where: { companyId } }));
}

/** Конфигурацията без състоянието на модула — за сметката и за снимката. */
export const worktimeConfigOf = (s: PayrollSettings): WorktimeConfig => ({
  weeklyNormalMin: s.weeklyNormalMin,
  nightFromMin: s.nightFromMin,
  nightToMin: s.nightToMin,
  patronDay: s.patronDay,
  useTacho: s.useTacho,
  useApp: s.useApp,
});

export const configJson = (s: PayrollSettings): Prisma.InputJsonObject => ({
  ccnl: s.ccnl,
  weeklyNormalMin: s.weeklyNormalMin,
  nightFromMin: s.nightFromMin,
  nightToMin: s.nightToMin,
  patronDay: s.patronDay,
  useTacho: s.useTacho,
  useApp: s.useApp,
  csvSeparator: s.csvSeparator,
  decimalComma: s.decimalComma,
  codes: { ...s.codes },
});

/** CCNL Logistica забранява дисциплинарната употреба (чл. 11 septies, ал. 3): без настройки важи Logistica. */
export const forbidsDisciplinary = (s: PayrollSettings): boolean =>
  s.ccnl === 'LOGISTICA_TRASPORTO_MERCI';

/** Изборът на Logistica изключва вече включения флаг и маха датата му — с одит (SPEC инв. 91). */
export async function lockDisciplinary(
  tx: Tx,
  companyId: string,
  actorUserId: string | null,
): Promise<boolean> {
  const p = await tx.complianceProfile.findUnique({
    where: { companyId },
    select: { disciplinaryUse: true, disciplinarySince: true },
  });
  if (!p?.disciplinaryUse) return false;
  await tx.complianceProfile.update({
    where: { companyId },
    data: { disciplinaryUse: false, disciplinarySince: null },
  });
  await audit(tx, {
    companyId,
    action: 'compliance.ccnl_lock',
    entity: 'ComplianceProfile',
    entityId: companyId,
    actorUserId,
    meta: {
      ccnl: 'LOGISTICA_TRASPORTO_MERCI',
      disciplinarySince: p.disciplinarySince?.toISOString() ?? null,
    },
  });
  return true;
}
