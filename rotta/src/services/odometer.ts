import { z } from 'zod';
import type { DeviceContext } from '../http/guards.js';
import type { Tx } from '../http/deps.js';
import { audit } from './audit.js';
import { lockTrip } from './trip-lock.js';

/** Показанието на таблото при старт и край на курса (SPEC инв. 60). Скорост не се пази. */

export const MAX_TRIP_KM = 2000;

export const OdometerOp = z.strictObject({
  opId: z.uuid(),
  type: z.literal('ODOMETER'),
  tripId: z.uuid(),
  kind: z.enum(['START', 'END']),
  km: z.number().int().min(0).max(9_999_999),
  readAt: z.iso.datetime({ offset: true }).transform((d) => new Date(d)),
});
export type OdometerOp = z.infer<typeof OdometerOp>;

export async function applyOdometer(
  tx: Tx,
  dev: DeviceContext,
  op: OdometerOp,
  now: Date,
): Promise<'APPLIED' | 'CONFLICT' | 'NOT_FOUND'> {
  await lockTrip(tx, op.tripId, dev.companyId);
  const trip = await tx.trip.findFirst({
    where: { id: op.tripId, companyId: dev.companyId, driverId: dev.driverId },
    select: { id: true, vehicleId: true, odometerStartKm: true, odometerEndKm: true },
  });
  if (!trip) return 'NOT_FOUND';
  const start = op.kind === 'START' ? op.km : trip.odometerStartKm;
  const end = op.kind === 'END' ? op.km : trip.odometerEndKm;
  const taken = op.kind === 'START' ? trip.odometerStartKm !== null : trip.odometerEndKm !== null;
  const sane = start === null || end === null || (end >= start && end - start <= MAX_TRIP_KM);
  if (taken || !sane) return 'CONFLICT';
  // Условно: две показания едновременно не се презаписват.
  const done = await tx.trip.updateMany({
    where:
      op.kind === 'START'
        ? { id: trip.id, odometerStartKm: null }
        : { id: trip.id, odometerEndKm: null },
    data: op.kind === 'START' ? { odometerStartKm: op.km } : { odometerEndKm: op.km },
  });
  if (done.count !== 1) return 'CONFLICT';
  if (trip.vehicleId) {
    // Брояч на превозното средство: само напред — късно прочетен стар курс не го връща назад.
    await tx.vehicle.updateMany({
      where: { id: trip.vehicleId, OR: [{ odometerKm: null }, { odometerKm: { lt: op.km } }] },
      data: { odometerKm: op.km, odometerAt: op.readAt > now ? now : op.readAt },
    });
  }
  await audit(tx, {
    companyId: dev.companyId,
    action: 'trip.odometer',
    entity: 'Trip',
    entityId: trip.id,
    actorDeviceId: dev.deviceId,
    subjectDriverId: dev.driverId,
    meta: { kind: op.kind, km: op.km },
  });
  return 'APPLIED';
}

/** Един курс в историята или в отчета: спирките, показанията, км по таблото и по маршрута. */
export const historySelect = {
  id: true,
  date: true,
  reference: true,
  status: true,
  odometerStartKm: true,
  odometerEndKm: true,
  vehicle: { select: { plate: true } },
  checklistRun: { select: { issues: true } },
  stops: { select: { status: true, legDistanceM: true } },
} as const;

interface HistorySource {
  id: string;
  date: Date;
  reference: string | null;
  status: string;
  odometerStartKm: number | null;
  odometerEndKm: number | null;
  vehicle: { plate: string } | null;
  checklistRun: { issues: number } | null;
  stops: { status: string; legDistanceM: number | null }[];
}

export function historyRow(t: HistorySource) {
  const legs = t.stops.map((s) => s.legDistanceM).filter((m): m is number => m !== null);
  return {
    id: t.id,
    date: t.date.toISOString().slice(0, 10),
    reference: t.reference,
    status: t.status,
    plate: t.vehicle?.plate ?? null,
    stops: {
      done: t.stops.filter((s) => s.status === 'DONE').length,
      failed: t.stops.filter((s) => s.status === 'FAILED').length,
      total: t.stops.length,
    },
    odometerStartKm: t.odometerStartKm,
    odometerEndKm: t.odometerEndKm,
    drivenKm:
      t.odometerStartKm !== null && t.odometerEndKm !== null
        ? t.odometerEndKm - t.odometerStartKm
        : null,
    routeKm: legs.length ? Math.round(legs.reduce((a, b) => a + b, 0) / 100) / 10 : null,
    checklistIssues: t.checklistRun?.issues ?? null,
  };
}
