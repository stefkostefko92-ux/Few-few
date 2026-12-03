import { Router } from 'express';
import { z } from 'zod';
import { placeData, scheduleRouting } from '../../routing/jobs.js';
import { audit } from '../../services/audit.js';
import { signalDrivers, syncDriver } from '../../services/driver-events.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { driverEventsOf, eventsOf, nowOf, settingsOf, type AppDeps } from '../deps.js';
import {
  StopFields,
  TripFields,
  assertCustomer,
  assertOwned,
  assertPlanned,
  tripInclude,
} from './trip-schema.js';

/**
 * Записът на курса от редактора наведнъж (SPEC инв. 55): курсът, променените и новите спирки в една транзакция,
 * с подадения ред. Приключена спирка не се пипа; курс в ход не сменя деня и шофьора.
 */
const SaveStop = z.strictObject({
  ...StopFields,
  id: z.uuid().optional(),
  seq: z.number().int().min(1).max(500),
});
const SaveBody = z.strictObject({ ...TripFields, stops: z.array(SaveStop).max(200) });

export function tripSaveRoutes(deps: AppDeps): Router {
  const r = Router();

  r.put('/trips/:id', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const { stops, ...fields } = parse(SaveBody, req.body);
    const drivers = new Set<string>();
    const trip = await deps.db.$transaction(async (tx) => {
      const before = await tx.trip.findFirst({ where: { id, companyId } });
      if (!before) throw notFound();
      assertPlanned(before, fields);
      await assertOwned(tx, companyId, fields);
      await tx.trip.update({ where: { id }, data: { ...fields, version: { increment: 1 } } });
      let created = 0;
      let updated = 0;
      for (const { id: stopId, ...stop } of stops) {
        await assertCustomer(tx, companyId, stop.customerId);
        if (stopId) {
          const existing = await tx.stop.findFirst({
            where: { id: stopId, tripId: id, companyId },
          });
          if (!existing) throw notFound();
          if (existing.status !== 'PENDING') throw conflict('STOP_CLOSED');
          await tx.stop.update({
            where: { id: stopId },
            data: { ...stop, ...placeData(stop, existing), version: { increment: 1 } },
          });
          updated++;
        } else {
          await tx.stop.create({ data: { ...stop, ...placeData(stop), tripId: id, companyId } });
          created++;
        }
      }
      await audit(tx, {
        companyId,
        action: 'trip.save',
        entity: 'Trip',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { created, updated },
      });
      const t = await tx.trip.findUniqueOrThrow({ where: { id }, include: tripInclude });
      await syncDriver(tx, before.driverId, drivers);
      await syncDriver(tx, t.driverId, drivers);
      await scheduleRouting(tx, await settingsOf(deps).routing(), id);
      return t;
    });
    eventsOf(deps).emit(companyId, { type: 'trip', tripId: id });
    signalDrivers(driverEventsOf(deps), companyId, drivers);
    res.json({ trip, savedAt: nowOf(deps) });
  });

  return r;
}
