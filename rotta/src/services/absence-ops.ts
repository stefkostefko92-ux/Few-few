import { z } from 'zod';
import { NOTICE_KINDS, REQUEST_KINDS } from '../domain/worktime/absence.js';
import type { DeviceContext } from '../http/guards.js';
import type { Tx } from '../http/deps.js';
import { cancelAbsence, insertAbsence } from '../payroll/absences.js';
import { loadPayrollSettings } from '../payroll/config.js';
import { loadDriverInfo } from '../payroll/info.js';

/**
 * Отсъствията от телефона (SPEC инв. 92): заявка за отпуск, съобщение за болничен или злополука, отмяна на своята
 * заявка. Без поле за бележка или диагноза — поле в повече дава 400 за целия пакет.
 */

const day = z.iso.date();

export const AbsenceRequestOp = z.strictObject({
  opId: z.uuid(),
  type: z.literal('ABSENCE_REQUEST'),
  kind: z.enum(REQUEST_KINDS),
  fromDate: day,
  toDate: day,
  minutes: z.number().int().optional(),
});
export const MalattiaNoticeOp = z.strictObject({
  opId: z.uuid(),
  type: z.literal('MALATTIA_NOTICE'),
  kind: z.enum(NOTICE_KINDS),
  fromDate: day,
  toDate: day,
  /** Протоколът на удостоверението (PUC) — по избор; никога диагноза. */
  protocol: z.string().trim().max(30).optional(),
});
export const AbsenceCancelOp = z.strictObject({
  opId: z.uuid(),
  type: z.literal('ABSENCE_CANCEL'),
  absenceId: z.uuid(),
});
export type AbsenceOp =
  | z.infer<typeof AbsenceRequestOp>
  | z.infer<typeof MalattiaNoticeOp>
  | z.infer<typeof AbsenceCancelOp>;

type Status = 'APPLIED' | 'CONFLICT' | 'NOT_FOUND';

export async function applyAbsenceOp(
  tx: Tx,
  dev: DeviceContext,
  op: AbsenceOp,
  now: Date,
  mediaKey: string,
): Promise<Status> {
  const settings = await loadPayrollSettings(tx, dev.companyId);
  if (!settings.absences) return 'CONFLICT';
  if (op.type === 'ABSENCE_CANCEL') {
    const r = await cancelAbsence(
      tx,
      dev.companyId,
      op.absenceId,
      { deviceId: dev.deviceId, driverId: dev.driverId },
      now,
    );
    if (r.ok) return 'APPLIED';
    return r.error === 'NOT_FOUND' ? 'NOT_FOUND' : 'CONFLICT';
  }
  // Новият запис — само с потвърдена текуща информация: тя казва какво се пази за отсъствията.
  const [info, driver] = await Promise.all([
    loadDriverInfo(tx, dev.companyId, settings),
    tx.driver.findFirst({
      where: { id: dev.driverId, companyId: dev.companyId },
      select: { hoursInfoVersion: true },
    }),
  ]);
  if (!info || !driver || driver.hoursInfoVersion !== info.version) return 'CONFLICT';
  const notice = op.type === 'MALATTIA_NOTICE';
  const r = await insertAbsence(tx, dev.companyId, mediaKey, {
    driverId: dev.driverId,
    kind: op.kind,
    fromDate: op.fromDate,
    toDate: op.toDate,
    minutes: notice ? null : (op.minutes ?? null),
    protocol: notice && op.protocol ? op.protocol : null,
    // Болничният и злополуката се съобщават, не се одобряват.
    status: notice ? 'APPROVED' : 'REQUESTED',
    origin: 'DRIVER',
    deviceId: dev.deviceId,
    createdById: null,
  });
  return r.ok ? 'APPLIED' : 'CONFLICT';
}
