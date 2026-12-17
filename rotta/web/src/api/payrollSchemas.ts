import { z } from 'zod';

/** Presenze — схемите на отговорите (SPEC инв. 91): zod на всеки отговор, непознат сигнал не чупи страницата. */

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
  'LONG_SHIFT',
  'PUNCH_TACHO_MISMATCH',
  'NEGATIVE_ADJUSTED',
  'NO_BREAK_6H',
  'SHORT_BREAK',
  'NIGHT_OVER_10H',
  'WEEK_OVER_60',
  'AVG_OVER_48',
  'OVERTIME_YEAR_165',
  'ABSENCE_WITH_WORK',
] as const;
const MonthStatus = z.enum(['OPEN', 'CLOSED', 'CONFIRMED', 'DISPUTED']);
export type MonthStatus = z.infer<typeof MonthStatus>;
export const DAY_SOURCES = ['TACHO', 'APP', 'MIXED', 'OFFICE'] as const;
const Source = z.enum(DAY_SOURCES).nullable();
export type DaySource = z.infer<typeof Source>;
// Непознат сигнал от по-нов сървър не чупи страницата — показва се кодът.
const WarningCode = z.string();

const Band3 = z.tuple([z.number(), z.number(), z.number()]);
export const TrasfertaRates = z.object({ it: Band3, abroad: Band3 });
export type TrasfertaRates = z.infer<typeof TrasfertaRates>;

export const PayrollConfig = z.object({
  ccnl: z.enum(CCNLS),
  weeklyNormalMin: z.number(),
  nightFromMin: z.number(),
  nightToMin: z.number(),
  patronDay: z.string().nullable(),
  useTacho: z.boolean(),
  useApp: z.boolean(),
  /** Работните дни в седмицата: делят седмичните часове на цял ден отсъствие (инв. 92). */
  workDaysPerWeek: z.union([z.literal(5), z.literal(6)]).default(5),
  csvSeparator: z.enum([';', ',']),
  decimalComma: z.boolean(),
  // Перата и видовете отсъствие; непознат ключ от по-нов сървър не чупи страницата.
  codes: z.record(z.string(), z.string()),
  /** Ставките на фирмата за командировките в центове по лента (инв. 93); null — само CCNL. */
  trasfertaRates: TrasfertaRates.nullable().optional(),
});
export type PayrollConfig = z.infer<typeof PayrollConfig>;

/** Данните в информацията за шофьора (чл. 13 GDPR, чл. 4, ал. 3 L. 300/1970) — записват се отделно. */
export const InfoConfig = z.object({
  infoContact: z.string().nullable(),
  infoDpo: z.string().nullable(),
  infoConsultant: z.string().nullable(),
  infoNoticeUrl: z.string().nullable(),
  attendanceDisciplinary: z.boolean(),
});
export type InfoConfig = z.infer<typeof InfoConfig>;

/** Каквото вижда шофьорът преди първата отметка; версията се сменя с данните. */
const DriverInfo = z.object({
  version: z.string(),
  controller: z.string(),
  address: z.string().nullable(),
  contact: z.string(),
  dpo: z.string().nullable(),
  consultant: z.string().nullable(),
  sources: z.object({ app: z.boolean(), tacho: z.boolean() }),
  /** Записват се и отсъствията (инв. 92). */
  absences: z.boolean().default(false),
  /** Командировките (инв. 93). */
  trasferte: z.boolean().default(false),
  disciplinary: z.boolean(),
  /** Денят в Рим, от който важи дисциплинарната употреба. */
  disciplinarySince: z.string().nullable(),
  retentionYears: z.number(),
  noticeUrl: z.string().nullable(),
});
export type DriverInfo = z.infer<typeof DriverInfo>;

export const ConfigAnswer = z.object({
  // Моментът на включване на дисциплинарната употреба се чете, но не се праща: сървърът го пази сам.
  config: PayrollConfig.extend(InfoConfig.shape).extend({
    attendanceDisciplinarySince: z.string().nullable().optional(),
  }),
  enabled: z.boolean(),
  acceptedContractVersion: z.string().nullable().optional(),
  contractVersion: z.string().optional(),
  hoursInfoVersion: z.string().nullable().optional(),
  /** null — липсва контакт за правата: шофьорът не вижда часовете и не отмечва, докато офисът не го въведе. */
  info: DriverInfo.nullable(),
  /** Отсъствията (инв. 92) — отделно включване със същата версия на договора. */
  absences: z
    .object({ enabled: z.boolean(), contractVersion: z.string().nullable() })
    .default({ enabled: false, contractVersion: null }),
  /** Командировките (инв. 93) — също отделно включване. */
  trasferte: z
    .object({ enabled: z.boolean(), contractVersion: z.string().nullable() })
    .default({ enabled: false, contractVersion: null }),
});
export type ConfigAnswer = z.infer<typeof ConfigAnswer>;

export const PayrollDriver = z.object({
  id: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  active: z.boolean(),
  payrollCode: z.string().nullable(),
  employment: z.enum(EMPLOYMENTS),
  /** Трасфертист по договор: само етикетът на режима в износа (инв. 93). */
  trasfertista: z.boolean().default(false),
  /** Параметър G1 (CCNL Logistica, чл. 11 quinquies, ал. 7): сумата е по фирмено споразумение. */
  payrollG1: z.boolean().default(false),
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
  absenceMin: z.number().default(0),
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
    z.object({
      date: z.string(),
      workMin: z.number(),
      source: Source,
      absenceMin: z.number().default(0),
      warnings: z.number(),
    }),
  ),
  totals: Totals,
  warnings: z.array(WarningCode),
});
export type GridRow = z.infer<typeof GridRow>;
export const Grid = z.object({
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

export const DriverMonth = z.object({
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
        z.object({
          monday: z.string(),
          workMin: z.number(),
          // Часовете при друг работодател, обявени от шофьора (само за лимитите).
          otherMin: z.number().default(0),
          warnings: z.array(WarningCode),
        }),
      ),
      totals: Totals,
      warnings: z.array(WarningCode),
      /** Дните на отсъствие с минутите, без вида (инв. 92). */
      absences: z
        .array(z.object({ id: z.string(), date: z.string(), minutes: z.number() }))
        .default([]),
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
