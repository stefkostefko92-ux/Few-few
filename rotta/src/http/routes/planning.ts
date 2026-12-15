import { Router } from 'express';
import { z } from 'zod';
import { billingOf, pickDayTrip, syncedBilling, tripSpanS } from '../../domain/plan.js';
import { isoDate } from '../../domain/worktime/time.js';
import { absentOn } from '../../payroll/absences.js';
import { loadPayrollSettings } from '../../payroll/config.js';
import { scheduleRouting } from '../../routing/jobs.js';
import { audit } from '../../services/audit.js';
import { attachCommesse } from '../../services/commesse.js';
import { ensureReturn, keepReturnLast, returnFor } from '../../services/return-stop.js';
import { signalDrivers, syncTripDrivers } from '../../services/driver-events.js';
import { notFound, parse } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { driverEventsOf, eventsOf, nowOf, settingsOf, type AppDeps, type Tx } from '../deps.js';
import { TripBody, dateOnly, startMinute, tripInclude } from './trip-schema.js';

const PlanBody = z.strictObject({
  commessaIds: TripBody.shape.commessaIds.unwrap(),
  date: dateOnly,
  driverId: z.uuid().nullable(),
  startMinute,
});

/**
 * Курсът на деня на шофьора за пусната commessa (SPEC инв. 85). Редът на шофьора се заключва до края на
 * транзакцията — две едновременни пускания за същия ден не правят два курса.
 */
async function dayTrip(
  tx: Tx,
  companyId: string,
  driverId: string,
  date: Date,
  minute: number | null,
) {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id"::text FROM "Driver" WHERE "id" = ${driverId}::uuid AND "companyId" = ${companyId}::uuid FOR UPDATE`;
  if (!locked.length) throw notFound();
  const trips = await tx.trip.findMany({
    where: { companyId, driverId, date, status: 'PLANNED' },
    select: {
      id: true,
      startMinute: true,
      createdAt: true,
      customerId: true,
      priceCents: true,
      stops: { select: { legDurationS: true }, orderBy: { seq: 'asc' } },
    },
  });
  return pickDayTrip(
    trips.map((t) => ({ ...t, durationS: tripSpanS(t.stops) })),
    minute,
  );
}

/** Камионът на шофьора за деня по разпределението (инв. 77); при два — последно даденият. */
async function assignedVehicle(tx: Tx, companyId: string, driverId: string, date: Date) {
  const a = await tx.vehicleAssignment.findFirst({
    where: {
      companyId,
      driverId,
      fromDate: { lte: date },
      OR: [{ toDate: null }, { toDate: { gte: date } }],
      vehicle: { active: true },
    },
    orderBy: [{ fromDate: 'desc' }, { createdAt: 'desc' }],
    select: { vehicleId: true },
  });
  return a?.vehicleId ?? null;
}

const linkedBilling = async (tx: Tx, companyId: string, tripId: string) =>
  billingOf(
    await tx.commessa.findMany({
      where: { companyId, tripId },
      select: { customerId: true, priceCents: true },
    }),
  );

/** Планът по часове: commessa, пусната върху шофьор и час, влиза в курса му за деня (SPEC инв. 85). */
export function planningRoutes(deps: AppDeps): Router {
  const r = Router();

  r.post('/planning/commesse', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const actorUserId = officeOf(res).userId;
    const body = parse(PlanBody, req.body);
    const drivers = new Set<string>();
    const result = await deps.db.$transaction(async (tx) => {
      const found = body.driverId
        ? await dayTrip(tx, companyId, body.driverId, body.date, body.startMinute)
        : null;
      let tripId: string;
      let before = billingOf([]);
      let billing: { customerId: string | null; priceCents: number | null };
      if (found) {
        tripId = found.id;
        before = await linkedBilling(tx, companyId, tripId);
        billing = { customerId: found.customerId, priceCents: found.priceCents };
      } else {
        const created = await tx.trip.create({
          data: {
            companyId,
            date: body.date,
            startMinute: body.startMinute,
            driverId: body.driverId,
            vehicleId: body.driverId
              ? await assignedVehicle(tx, companyId, body.driverId, body.date)
              : null,
          },
          select: { id: true },
        });
        tripId = created.id;
        billing = before;
      }
      const last = await tx.stop.aggregate({ where: { tripId }, _max: { seq: true } });
      const first = last._max.seq ?? 0;
      const stops = (await attachCommesse(tx, companyId, tripId, body.commessaIds, first)) - first;
      // Нов курс завършва с „Rientro in sede“; в заварен тя остава последна (инв. 89).
      const depot = found ? null : await returnFor(tx, companyId, undefined);
      if (depot) await ensureReturn(tx, companyId, tripId, depot);
      else await keepReturnLast(tx, tripId);
      const after = await linkedBilling(tx, companyId, tripId);
      await tx.trip.update({
        where: { id: tripId },
        data: {
          ...syncedBilling(billing, before, after),
          ...(found && found.startMinute === null ? { startMinute: body.startMinute } : {}),
          version: { increment: 1 },
        },
      });
      if (!found) {
        await audit(tx, {
          companyId,
          action: 'trip.create',
          entity: 'Trip',
          entityId: tripId,
          actorUserId,
          meta: { stops, via: 'planning' },
        });
      }
      await audit(tx, {
        companyId,
        action: 'trip.commesse.add',
        entity: 'Trip',
        entityId: tripId,
        actorUserId,
        meta: { commesse: body.commessaIds, via: 'planning' },
      });
      // Нов курс от „Piano“ е нов за шофьора; добавена commessa — промяна на курса му за деня (инв. 87).
      await syncTripDrivers(
        tx,
        {
          created: !found,
          beforeDriverId: body.driverId,
          afterDriverId: body.driverId,
          date: body.date,
          status: 'PLANNED',
        },
        drivers,
        nowOf(deps),
      );
      await scheduleRouting(tx, await settingsOf(deps).routing(), tripId);
      const trip = await tx.trip.findUniqueOrThrow({ where: { id: tripId }, include: tripInclude });
      return { trip, created: !found };
    });
    eventsOf(deps).emit(companyId, { type: 'trip', tripId: result.trip.id });
    signalDrivers(driverEventsOf(deps), companyId, drivers);
    // Отсъстващ шофьор (инв. 92): само предупреждение — курсът остава, решава диспечерът.
    const absent =
      body.driverId !== null &&
      (await loadPayrollSettings(deps.db, companyId)).absences &&
      (await absentOn(deps.db, companyId, body.driverId, isoDate(body.date)));
    res
      .status(result.created ? 201 : 200)
      .json({ ...result, warnings: absent ? ['DRIVER_ABSENT'] : [] });
  });

  return r;
}
