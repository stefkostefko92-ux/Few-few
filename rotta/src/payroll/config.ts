import type { PayrollConfig, Prisma } from '@prisma/client';
import { z } from 'zod';
import type { Tx } from '../http/deps.js';
import { badRequest } from '../http/errors.js';
import { ABSENCE_KINDS } from '../domain/worktime/absence.js';
import { DEFAULT_WORKTIME, type WorktimeConfig } from '../domain/worktime/types.js';
import { audit } from '../services/audit.js';
import { PAY_ITEMS, type PayCodes } from './items.js';

/** Настройките на часовете за заплатите (SPEC инв. 91). Без ред в базата важат стойностите на CCNL Logistica. */

const CCNLS = ['LOGISTICA_TRASPORTO_MERCI', 'CUSTOM'] as const;
type CcnlName = (typeof CCNLS)[number];

/** Кодът на перо за софтуера на консултанта; не започва с „-“ (в CSV щеше да излезе като „'-…“). */
const code = z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_-]{0,9}$/);
export const CodesSchema = z.strictObject({
  ORDINARY: code,
  OVERTIME: code,
  NIGHT: code,
  HOLIDAY: code,
  SUNDAY: code,
  AVAILABLE: code,
  // Видовете отсъствие (SPEC инв. 92): без поле — кодът остава (по-стар клиент не трие нищо).
  FERIE: code.optional(),
  PERMESSO: code.optional(),
  EX_FESTIVITA: code.optional(),
  MALATTIA: code.optional(),
  INFORTUNIO: code.optional(),
  CONGEDO: code.optional(),
  ALTRO: code.optional(),
});

/** Без поле — стойността остава (по-стар клиент не трие нищо); null — изчиства. */
const infoText = z.string().trim().min(1).max(200).nullable().optional();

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
    workDaysPerWeek: z.union([z.literal(5), z.literal(6)]).optional(),
    csvSeparator: z.enum([';', ',']),
    decimalComma: z.boolean(),
    codes: CodesSchema,
    // Информацията за шофьора (чл. 13 GDPR, чл. 4, ал. 3 L. 300/1970); промяна → шофьорът потвърждава отново.
    infoContact: infoText,
    infoDpo: infoText,
    infoConsultant: infoText,
    infoNoticeUrl: z
      .string()
      .trim()
      .max(500)
      .regex(/^https:\/\/\S+$/)
      .nullable()
      .optional(),
    attendanceDisciplinary: z.boolean().optional(),
  })
  .refine((c) => c.useTacho || c.useApp, 'поне един източник')
  // Запетаята и като разделител, и като десетична — числата не се четат.
  .refine((c) => !(c.csvSeparator === ',' && c.decimalComma), 'разделител и десетична запетая');
export type ConfigBody = z.infer<typeof ConfigBody>;

/**
 * Кодовете по подразбиране са самите имена на перата — консултантът дава своите, никога по памет. Името над 10
 * знака (EX_FESTIVITA) се съкращава: иначе не минава собствената схема.
 */
export const DEFAULT_CODES: PayCodes = Object.fromEntries(
  [...PAY_ITEMS, ...ABSENCE_KINDS].map((i) => [i, i === 'EX_FESTIVITA' ? 'EX_FEST' : i]),
) as PayCodes;

/**
 * Записаните кодове върху тези по подразбиране, ключ по ключ: старите настройки без видовете отсъствие пазят своите,
 * а един невалиден ключ не връща всички останали към подразбиране.
 */
export const codesOf = (raw: unknown): PayCodes => {
  const own: Partial<PayCodes> = {};
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(DEFAULT_CODES) as (keyof PayCodes)[]) {
      const v = code.safeParse((raw as Record<string, unknown>)[key]);
      if (v.success) own[key] = v.data;
    }
  }
  return { ...DEFAULT_CODES, ...own };
};

export interface PayrollSettings extends WorktimeConfig {
  ccnl: CcnlName;
  csvSeparator: ';' | ',';
  decimalComma: boolean;
  codes: PayCodes;
  enabled: boolean;
  contractVersion: string | null;
  /** Отсъствията (SPEC инв. 92): включени отделно и само заедно с Presenze. */
  absences: boolean;
  absencesContractVersion: string | null;
  infoContact: string | null;
  infoDpo: string | null;
  infoConsultant: string | null;
  infoNoticeUrl: string | null;
  attendanceDisciplinary: boolean;
  attendanceDisciplinarySince: Date | null;
}

const DEFAULT_SETTINGS: PayrollSettings = {
  ...DEFAULT_WORKTIME,
  ccnl: 'LOGISTICA_TRASPORTO_MERCI',
  csvSeparator: ';',
  decimalComma: true,
  codes: DEFAULT_CODES,
  enabled: false,
  contractVersion: null,
  absences: false,
  absencesContractVersion: null,
  infoContact: null,
  infoDpo: null,
  infoConsultant: null,
  infoNoticeUrl: null,
  attendanceDisciplinary: false,
  attendanceDisciplinarySince: null,
};

export function settingsOfRow(row: PayrollConfig | null): PayrollSettings {
  if (!row) return { ...DEFAULT_SETTINGS };
  return {
    ccnl: row.ccnl,
    weeklyNormalMin: row.weeklyNormalMin,
    nightFromMin: row.nightFromMin,
    nightToMin: row.nightToMin,
    patronDay: row.patronDay,
    useTacho: row.useTacho,
    useApp: row.useApp,
    workDaysPerWeek: row.workDaysPerWeek === 6 ? 6 : 5,
    csvSeparator: row.csvSeparator === ',' ? ',' : ';',
    decimalComma: row.decimalComma,
    codes: codesOf(row.codes),
    enabled: row.enabledAt !== null,
    contractVersion: row.contractVersion,
    absences: row.enabledAt !== null && row.absencesEnabledAt !== null,
    absencesContractVersion: row.absencesContractVersion,
    infoContact: row.infoContact,
    infoDpo: row.infoDpo,
    infoConsultant: row.infoConsultant,
    infoNoticeUrl: row.infoNoticeUrl,
    attendanceDisciplinary: row.attendanceDisciplinary,
    attendanceDisciplinarySince: row.attendanceDisciplinarySince,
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
  workDaysPerWeek: s.workDaysPerWeek,
});

export const configJson = (s: PayrollSettings): Prisma.InputJsonObject => ({
  ccnl: s.ccnl,
  weeklyNormalMin: s.weeklyNormalMin,
  nightFromMin: s.nightFromMin,
  nightToMin: s.nightToMin,
  patronDay: s.patronDay,
  useTacho: s.useTacho,
  useApp: s.useApp,
  workDaysPerWeek: s.workDaysPerWeek,
  csvSeparator: s.csvSeparator,
  decimalComma: s.decimalComma,
  codes: { ...s.codes },
  infoContact: s.infoContact,
  infoDpo: s.infoDpo,
  infoConsultant: s.infoConsultant,
  infoNoticeUrl: s.infoNoticeUrl,
  attendanceDisciplinary: s.attendanceDisciplinary,
  attendanceDisciplinarySince: s.attendanceDisciplinarySince?.toISOString() ?? null,
});

/**
 * Дисциплинарната употреба на присъствието (чл. 4, ал. 3 L. 300/1970) след записа: важи от момента на включването,
 * който остава, докато не се изключи, и само с пълната информация на работодателя (адресът ѝ). Без поле в заявката —
 * стойността остава (по-стар клиент не я пипа).
 */
export function disciplinaryOf(
  body: Pick<ConfigBody, 'attendanceDisciplinary' | 'infoNoticeUrl'>,
  before: PayrollSettings,
  now: Date,
): { attendanceDisciplinary: boolean; attendanceDisciplinarySince: Date | null } {
  const on = body.attendanceDisciplinary ?? before.attendanceDisciplinary;
  const url = body.infoNoticeUrl === undefined ? before.infoNoticeUrl : body.infoNoticeUrl;
  if (on && !url) throw badRequest('NOTICE_URL_REQUIRED');
  const since = before.attendanceDisciplinary ? before.attendanceDisciplinarySince : null;
  return { attendanceDisciplinary: on, attendanceDisciplinarySince: on ? (since ?? now) : null };
}

/**
 * CCNL Logistica забранява дисциплинарната употреба на сателитните уреди — GPS, `disciplinaryUse` (чл. 11 septies,
 * ал. 3); без настройки важи Logistica. Отметките нямат позиция и не са такъв уред: тяхната дисциплинарна употреба
 * (`attendanceDisciplinary`) е по чл. 4, ал. 3 L. 300/1970 и не се заключва (правният преглед от 04.12.2026).
 */
export const forbidsDisciplinary = (s: PayrollSettings): boolean =>
  s.ccnl === 'LOGISTICA_TRASPORTO_MERCI';

/**
 * Настройките на Presenze за фирмата се пишат една след друга (транзакционно заключване, първият ред на
 * транзакцията): смяната на CCNL и `disciplinaryUse` (иначе флагът би останал включен при CCNL Logistica),
 * включването на модула и данните на фирмата, които дават контакта за правата (иначе модулът би останал включен без
 * контакт). Един ключ и един ред на заключване — без взаимно блокиране.
 */
export async function lockPayrollSettings(tx: Tx, companyId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'ccnl:' + companyId}))`;
}

/** Изборът на Logistica изключва вече включения флаг и маха датата му — с одит (SPEC инв. 91). */
export async function lockDisciplinary(
  tx: Tx,
  companyId: string,
  actorUserId: string | null,
): Promise<boolean> {
  await lockPayrollSettings(tx, companyId);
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
