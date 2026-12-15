import type { DeviceContext } from '../http/guards.js';
import type { Tx } from '../http/deps.js';
import {
  AbsenceCancelOp,
  AbsenceRequestOp,
  MalattiaNoticeOp,
  applyAbsenceOp,
  type AbsenceOp,
} from './absence-ops.js';
import {
  applyHoursInfoAck,
  applyMonthAnswer,
  applyShiftPunch,
  HoursInfoAckOp,
  MonthConfirmOp,
  MonthDisputeOp,
  ShiftPunchOp,
} from './shift.js';

/** Операциите на телефона за часовете и отсъствията (SPEC инв. 91–92) — едно място за синхронизацията. */

export const HOURS_OPS = [
  ShiftPunchOp,
  HoursInfoAckOp,
  MonthConfirmOp,
  MonthDisputeOp,
  AbsenceRequestOp,
  MalattiaNoticeOp,
  AbsenceCancelOp,
] as const;

type HoursOp = ShiftPunchOp | HoursInfoAckOp | MonthConfirmOp | MonthDisputeOp | AbsenceOp;

const HOURS_TYPES: ReadonlySet<string> = new Set([
  'SHIFT_PUNCH',
  'HOURS_INFO_ACK',
  'MONTH_CONFIRM',
  'MONTH_DISPUTE',
  'ABSENCE_REQUEST',
  'MALATTIA_NOTICE',
  'ABSENCE_CANCEL',
]);

export const isHoursOp = <T extends { type: string }>(op: T): op is T & HoursOp =>
  HOURS_TYPES.has(op.type);

/** Видовете, след които офисът опреснява Presenze (SSE). */
export const OFFICE_HOURS_TYPES: ReadonlySet<string> = new Set(
  [...HOURS_TYPES].filter((t) => t !== 'HOURS_INFO_ACK'),
);

export async function applyHoursOp(
  tx: Tx,
  dev: DeviceContext,
  op: HoursOp,
  now: Date,
  mediaKey: string,
): Promise<'APPLIED' | 'CONFLICT' | 'NOT_FOUND'> {
  switch (op.type) {
    case 'SHIFT_PUNCH':
      return applyShiftPunch(tx, dev, op, now);
    case 'HOURS_INFO_ACK':
      return applyHoursInfoAck(tx, dev, op, now);
    case 'MONTH_CONFIRM':
    case 'MONTH_DISPUTE':
      return applyMonthAnswer(tx, dev, op, now);
    default:
      return applyAbsenceOp(tx, dev, op, now, mediaKey);
  }
}
