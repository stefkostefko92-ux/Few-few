import { z } from 'zod';
import type { DeviceContext } from '../http/guards.js';
import type { Tx } from '../http/deps.js';
import { audit } from './audit.js';

/** Сигнал „закъснение“ от шофьора (SPEC инв. 57). */

export const DELAY_REASONS = ['TRAFFIC', 'LOADING', 'VEHICLE', 'CUSTOMER', 'OTHER'] as const;

export const StopDelayOp = z.strictObject({
  opId: z.uuid(),
  type: z.literal('STOP_DELAY'),
  stopId: z.uuid(),
  reason: z.enum(DELAY_REASONS),
  minutes: z.number().int().min(5).max(600),
  note: z.string().trim().max(500).optional(),
  reportedAt: z.iso.datetime({ offset: true }).transform((d) => new Date(d)),
});
export type StopDelayOp = z.infer<typeof StopDelayOp>;

export type DelayResult = 'APPLIED' | 'CONFLICT' | 'NOT_FOUND';

export async function applyDelay(
  tx: Tx,
  dev: DeviceContext,
  op: StopDelayOp,
  now: Date,
): Promise<DelayResult> {
  const stop = await tx.stop.findFirst({
    where: { id: op.stopId, companyId: dev.companyId, trip: { driverId: dev.driverId } },
    select: { id: true, status: true },
  });
  if (!stop) return 'NOT_FOUND';
  // Часът на телефона не може да е в бъдещето.
  const at = op.reportedAt > now ? now : op.reportedAt;
  const done = await tx.stop.updateMany({
    where: { id: stop.id, status: 'PENDING' },
    data: {
      delayReason: op.reason,
      delayNote: op.note || null,
      delayAt: at,
      delayEtaAt: new Date(at.getTime() + op.minutes * 60_000),
    },
  });
  if (done.count !== 1) return 'CONFLICT';
  await audit(tx, {
    companyId: dev.companyId,
    action: 'stop.delay',
    entity: 'Stop',
    entityId: stop.id,
    actorDeviceId: dev.deviceId,
    subjectDriverId: dev.driverId,
    meta: { reason: op.reason, minutes: op.minutes },
  });
  return 'APPLIED';
}
