import { z } from 'zod';
import type { DeviceContext } from '../http/guards.js';
import type { Tx } from '../http/deps.js';
import { MonthParam, romeMonth } from '../domain/month.js';
import { nextAllowed } from '../domain/worktime/punches.js';
import { PUNCH_KINDS } from '../domain/worktime/types.js';
import { loadPayrollSettings } from '../payroll/config.js';
import { lockDriver, lockMonth, purgeAtOf } from '../payroll/data.js';
import { dbDate, monthMondays } from '../domain/worktime/time.js';
import { HOURS_INFO_TEXT_REV, loadDriverInfo } from '../payroll/info.js';
import { WEEK_OTHER_MAX } from '../domain/worktime/limits.js';
import { audit } from './audit.js';

/**
 * Операциите на телефона за часовете (SPEC инв. 91): отметката на смяната, потвърждението на информацията и на
 * месеца, оспорването. Без позиция — поле в повече дава 400 за целия пакет.
 */

/** Часовникът на телефона може да избърза малко; повече — отметката не е приета. */
export const PUNCH_FUTURE_MS = 2 * 60_000;

const instant = z.iso.datetime({ offset: true }).transform((d) => new Date(d));

export const ShiftPunchOp = z.strictObject({
  opId: z.uuid(),
  type: z.literal('SHIFT_PUNCH'),
  kind: z.enum(PUNCH_KINDS),
  at: instant,
});
export const HoursInfoAckOp = z.strictObject({
  opId: z.uuid(),
  type: z.literal('HOURS_INFO_ACK'),
  version: z.string().trim().min(1).max(20),
  /** Ревизията на текста, който приложението е показало (SPEC инв. 93). */
  textRev: z.number().int().min(0).max(10_000).default(0),
});
const OtherWeek = z.strictObject({
  monday: z.iso.date(),
  minutes: z.number().int().min(0).max(WEEK_OTHER_MAX),
});
export const MonthConfirmOp = z
  .strictObject({
    opId: z.uuid(),
    type: z.literal('MONTH_CONFIRM'),
    month: MonthParam,
    version: z.number().int().min(1),
    /** Работил ли е при друг работодател (чл. 4, ал. 4 D.Lgs. 234/2007)… */
    otherEmployer: z.boolean(),
    /** …и колко часа по седмици (чл. 4, ал. 4: броят на часовете, не само „да“). */
    otherWeeks: z.array(OtherWeek).max(6).optional(),
  })
  .refine((o) => !o.otherEmployer || (o.otherWeeks?.length ?? 0) > 0, 'otherWeeks')
  .refine((o) => o.otherEmployer || !o.otherWeeks?.length, 'otherWeeks')
  .refine(
    (o) => new Set(o.otherWeeks?.map((w) => w.monday)).size === (o.otherWeeks?.length ?? 0),
    'otherWeeks',
  );
export const MonthDisputeOp = z.strictObject({
  opId: z.uuid(),
  type: z.literal('MONTH_DISPUTE'),
  month: MonthParam,
  version: z.number().int().min(1),
  note: z.string().trim().min(1).max(1000),
});
export type ShiftPunchOp = z.infer<typeof ShiftPunchOp>;
export type HoursInfoAckOp = z.infer<typeof HoursInfoAckOp>;
export type MonthConfirmOp = z.infer<typeof MonthConfirmOp>;
export type MonthDisputeOp = z.infer<typeof MonthDisputeOp>;

type Status = 'APPLIED' | 'CONFLICT' | 'NOT_FOUND';

export async function applyShiftPunch(
  tx: Tx,
  dev: DeviceContext,
  op: ShiftPunchOp,
  now: Date,
): Promise<Status> {
  const settings = await loadPayrollSettings(tx, dev.companyId);
  if (!settings.enabled || !settings.useApp) return 'CONFLICT';
  if (op.at.getTime() > now.getTime() + PUNCH_FUTURE_MS) return 'CONFLICT';
  if (!(await lockDriver(tx, dev.companyId, dev.driverId))) return 'NOT_FOUND';
  const driver = await tx.driver.findUniqueOrThrow({
    where: { id: dev.driverId },
    select: { hoursInfoVersion: true, employment: true },
  });
  // Отметките са само за служителите: самонаетият и този от агенция не са в заплатите на фирмата.
  if (driver.employment !== 'EMPLOYEE') return 'CONFLICT';
  // Нова смяна — само с потвърдена текуща информация; започнатата се довършва и след промяна в нея.
  // Без контакт за правата (info = null) информацията не е пълна: нищо не се приема.
  const info = await loadDriverInfo(tx, dev.companyId, settings);
  if (!info) return 'CONFLICT';
  if (op.kind === 'START' ? driver.hoursInfoVersion !== info.version : !driver.hoursInfoVersion)
    return 'CONFLICT';
  const month = romeMonth(op.at);
  if ((await lockMonth(tx, dev.companyId, dev.driverId, month)).status !== 'OPEN')
    return 'CONFLICT';
  const last = await tx.shiftPunch.findFirst({
    where: { driverId: dev.driverId, voidedAt: null },
    orderBy: [{ at: 'desc' }, { receivedAt: 'desc' }],
    select: { kind: true, at: true },
  });
  if (last && op.at < last.at) return 'CONFLICT';
  if (!nextAllowed(last?.kind ?? null).includes(op.kind)) return 'CONFLICT';
  await tx.shiftPunch.create({
    data: {
      companyId: dev.companyId,
      driverId: dev.driverId,
      kind: op.kind,
      at: op.at,
      source: 'APP',
      deviceId: dev.deviceId,
      receivedAt: now,
      purgeAt: purgeAtOf(month),
    },
  });
  return 'APPLIED';
}

export async function applyHoursInfoAck(
  tx: Tx,
  dev: DeviceContext,
  op: HoursInfoAckOp,
  now: Date,
): Promise<Status> {
  const settings = await loadPayrollSettings(tx, dev.companyId);
  if (!settings.enabled) return 'CONFLICT';
  // Приложение с по-стар текст не е показало текущата информация: потвърждението не важи.
  if (op.textRev < HOURS_INFO_TEXT_REV) return 'CONFLICT';
  if (op.version !== (await loadDriverInfo(tx, dev.companyId, settings))?.version)
    return 'CONFLICT';
  const driver = await tx.driver.findUniqueOrThrow({
    where: { id: dev.driverId },
    select: { trasferteInfoAt: true },
  });
  // Командировките: денят на първото потвърждение след последното включване — по-ранните дни носят сигнал.
  const since = settings.trasferte ? settings.trasferteSince : null;
  const known = since && driver.trasferteInfoAt && driver.trasferteInfoAt >= since;
  await tx.driver.update({
    where: { id: dev.driverId },
    data: {
      hoursInfoVersion: op.version,
      hoursInfoAt: now,
      ...(since && !known ? { trasferteInfoAt: now } : {}),
    },
  });
  await audit(tx, {
    companyId: dev.companyId,
    action: 'payroll.info_ack',
    entity: 'Driver',
    entityId: dev.driverId,
    actorDeviceId: dev.deviceId,
    subjectDriverId: dev.driverId,
    meta: { version: op.version, textRev: op.textRev },
  });
  return 'APPLIED';
}

/** Потвърждение или оспорване — само на затворен месец и на версията, която шофьорът е видял. */
export async function applyMonthAnswer(
  tx: Tx,
  dev: DeviceContext,
  op: MonthConfirmOp | MonthDisputeOp,
  now: Date,
): Promise<Status> {
  const m = await tx.workMonth.findUnique({
    where: { driverId_month: { driverId: dev.driverId, month: op.month } },
    select: { id: true, companyId: true },
  });
  if (!m || m.companyId !== dev.companyId) return 'CONFLICT';
  const confirm = op.type === 'MONTH_CONFIRM';
  const weeks = confirm ? (op.otherWeeks ?? []) : [];
  const mondays = new Set(monthMondays(op.month));
  if (weeks.some((w) => !mondays.has(w.monday))) return 'CONFLICT';
  const done = await tx.workMonth.updateMany({
    where: { id: m.id, status: 'CLOSED', version: op.version },
    data: confirm
      ? {
          status: 'CONFIRMED',
          confirmedAt: now,
          confirmedDeviceId: dev.deviceId,
          otherEmployer: op.otherEmployer,
        }
      : { status: 'DISPUTED', disputedAt: now, disputeNote: op.note },
  });
  if (done.count !== 1) return 'CONFLICT';
  if (confirm) {
    // Отговорът е за седмиците на месеца (тези, които завършват в него): новото потвърждение след повторно
    // отваряне ги заменя, а „нямам друг работодател“ маха обявеното преди.
    await tx.otherEmployerWeek.deleteMany({
      where: { driverId: dev.driverId, monday: { in: [...mondays].map(dbDate) } },
    });
    await tx.otherEmployerWeek.createMany({
      data: weeks.map((w) => ({
        companyId: dev.companyId,
        driverId: dev.driverId,
        monday: dbDate(w.monday),
        minutes: w.minutes,
        deviceId: dev.deviceId,
        reportedAt: now,
        purgeAt: purgeAtOf(op.month),
      })),
    });
  }
  await audit(tx, {
    companyId: dev.companyId,
    action: confirm ? 'payroll.month_confirm' : 'payroll.month_dispute',
    entity: 'WorkMonth',
    entityId: m.id,
    actorDeviceId: dev.deviceId,
    subjectDriverId: dev.driverId,
    // Само кой месец и коя версия: часовете при другия работодател са в таблицата си, със срока си.
    meta: { month: op.month, version: op.version },
  });
  return 'APPLIED';
}
