import { z } from 'zod';
import type { DeviceContext } from '../http/guards.js';
import type { Tx } from '../http/deps.js';

/**
 * „Letta“ (SPEC инв. 86): шофьорът е отворил детайла на спирката и е видял версия `version`. Пише се само по-нова
 * версия, не над текущата, само за PENDING спирка на този шофьор. Одит няма — четенето не променя данни.
 */
export const StopReadOp = z.strictObject({
  opId: z.uuid(),
  type: z.literal('STOP_READ'),
  stopId: z.uuid(),
  version: z.number().int().min(0),
  readAt: z.iso.datetime({ offset: true }).transform((d) => new Date(d)),
});
export type StopReadOp = z.infer<typeof StopReadOp>;

export async function applyStopRead(
  tx: Tx,
  dev: DeviceContext,
  op: StopReadOp,
  now: Date,
): Promise<'APPLIED' | 'NOT_FOUND'> {
  const stop = await tx.stop.findFirst({
    where: { id: op.stopId, companyId: dev.companyId, trip: { driverId: dev.driverId } },
    select: { id: true },
  });
  if (!stop) return 'NOT_FOUND';
  // Условен запис: две четения едно след друго не връщат по-новото назад.
  await tx.stop.updateMany({
    where: {
      id: stop.id,
      status: 'PENDING',
      version: { gte: op.version },
      OR: [{ readVersion: null }, { readVersion: { lt: op.version } }],
    },
    data: { readAt: op.readAt > now ? now : op.readAt, readVersion: op.version },
  });
  return 'APPLIED';
}

/**
 * Друг шофьор не е чел спирките на курса: при смяна на шофьора прочитането на предишния се забравя, иначе офисът
 * би видял „Letta“, която новият шофьор не е дал (SPEC инв. 86).
 */
export async function forgetReadsOnDriverChange(
  tx: Tx,
  tripId: string,
  before: string | null,
  after: string | null,
): Promise<void> {
  if (before === after) return;
  await tx.stop.updateMany({
    where: { tripId, readAt: { not: null } },
    data: { readAt: null, readVersion: null },
  });
}
