import { z } from 'zod';
import type { DeviceContext } from '../http/guards.js';
import type { Tx } from '../http/deps.js';
import { MonthParam, romeMonth } from '../domain/month.js';
import { nextAllowed } from '../domain/worktime/punches.js';
import { PUNCH_KINDS } from '../domain/worktime/types.js';
import { loadPayrollSettings } from '../payroll/config.js';
import { lockDriver, lockMonth, purgeAtOf } from '../payroll/data.js';
import { audit } from './audit.js';

/**
 * Операциите на телефона за часовете (SPEC инв. 91): отметката на смяната, потвърждението на информацията и на
 * месеца, оспорването. Без позиция — поле в повече дава 400 за целия пакет.
 */

/** Версията на информацията преди първата отметка; нова версия иска ново потвърждение. */
export const HOURS_INFO_VERSION = '2026-12';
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
});
export const MonthConfirmOp = z.strictObject({
  opId: z.uuid(),
  type: z.literal('MONTH_CONFIRM'),
  month: MonthParam,
  version: z.number().int().min(1),
  /** Работил ли е при друг работодател (чл. 4, ал. 4 D.Lgs. 234/2007). */
  otherEmployer: z.boolean(),
});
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
  if (!settings.enabled) return 'CONFLICT';
  if (op.at.getTime() > now.getTime() + PUNCH_FUTURE_MS) return 'CONFLICT';
  if (!(await lockDriver(tx, dev.companyId, dev.driverId))) return 'NOT_FOUND';
  const driver = await tx.driver.findUniqueOrThrow({
    where: { id: dev.driverId },
    select: { hoursInfoVersion: true },
  });
  if (driver.hoursInfoVersion !== HOURS_INFO_VERSION) return 'CONFLICT';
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
  if (!settings.enabled || op.version !== HOURS_INFO_VERSION) return 'CONFLICT';
  await tx.driver.update({
    where: { id: dev.driverId },
    data: { hoursInfoVersion: op.version, hoursInfoAt: now },
  });
  await audit(tx, {
    companyId: dev.companyId,
    action: 'payroll.info_ack',
    entity: 'Driver',
    entityId: dev.driverId,
    actorDeviceId: dev.deviceId,
    subjectDriverId: dev.driverId,
    meta: { version: op.version },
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
  await audit(tx, {
    companyId: dev.companyId,
    action: confirm ? 'payroll.month_confirm' : 'payroll.month_dispute',
    entity: 'WorkMonth',
    entityId: m.id,
    actorDeviceId: dev.deviceId,
    subjectDriverId: dev.driverId,
    meta: confirm
      ? { month: op.month, version: op.version, otherEmployer: op.otherEmployer }
      : { month: op.month, version: op.version },
  });
  return 'APPLIED';
}
