import { z } from 'zod';
import type { DeviceContext } from '../http/guards.js';
import type { Tx } from '../http/deps.js';
import { lockTrip } from './trip-lock.js';

/**
 * „Letta“ (SPEC инв. 86): шофьорът е отворил детайла на спирката и е видял версия `version`. Пази се само
 * версията, без час. Пише се само при включена настройка на фирмата, само по-нова версия, не над текущата,
 * само за PENDING спирка на този шофьор. Одит няма — четенето не променя данни. `written` е false, когато
 * нищо не е записано: тогава офисът не получава сигнал.
 */
export const StopReadOp = z.strictObject({
  opId: z.uuid(),
  type: z.literal('STOP_READ'),
  stopId: z.uuid(),
  version: z.number().int().min(0).max(2_147_483_647),
});
export type StopReadOp = z.infer<typeof StopReadOp>;

export async function applyStopRead(
  tx: Tx,
  dev: DeviceContext,
  op: StopReadOp,
): Promise<{ status: 'APPLIED' | 'NOT_FOUND'; written: boolean }> {
  // Само спирка на този шофьор — и при изключена настройка (прегледът 05.12.2026: иначе sync връща
  // състоянието на чужда спирка).
  const own = await tx.stop.findFirst({
    where: { id: op.stopId, companyId: dev.companyId, trip: { driverId: dev.driverId } },
    select: { id: true, tripId: true, company: { select: { readReceiptsSince: true } } },
  });
  if (!own) return { status: 'NOT_FOUND', written: false };
  // Изключена настройка: отговорът е същият, но нищо не се пази (privacy by default, чл. 25(2) GDPR).
  if (!own.company.readReceiptsSince) return { status: 'APPLIED', written: false };
  // Смяната на шофьора заключва курса: прочитането я изчаква и проверява шофьора след нея, иначе
  // прочитане на предишния шофьор би останало след forgetReadsOnDriverChange.
  await lockTrip(tx, own.tripId, dev.companyId);
  const stop = await tx.stop.findFirst({
    where: { id: own.id, trip: { driverId: dev.driverId } },
    select: { id: true },
  });
  if (!stop) return { status: 'NOT_FOUND', written: false };
  // Условен запис: две четения едно след друго не връщат по-новото назад.
  const r = await tx.stop.updateMany({
    where: {
      id: stop.id,
      status: 'PENDING',
      version: { gte: op.version },
      OR: [{ readVersion: null }, { readVersion: { lt: op.version } }],
    },
    data: { readVersion: op.version },
  });
  return { status: 'APPLIED', written: r.count === 1 };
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
    where: { tripId, readVersion: { not: null } },
    data: { readVersion: null },
  });
}
