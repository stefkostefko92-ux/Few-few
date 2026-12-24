import { Router } from 'express';
import { z } from 'zod';
import { changedKeys } from '../../domain/changes.js';
import { placeData, scheduleRouting } from '../../routing/jobs.js';
import { audit } from '../../services/audit.js';
import { signalDrivers, syncTripDrivers } from '../../services/driver-events.js';
import { applyReturnFlag, keepReturnLast } from '../../services/return-stop.js';
import { forgetReadsOnDriverChange } from '../../services/stop-read.js';
import { badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { driverEventsOf, eventsOf, nowOf, settingsOf, type AppDeps } from '../deps.js';
import {
  StopFields,
  TripFields,
  assertCustomer,
  assertOwned,
  assertPlanned,
  palletsValid,
  tripInclude,
  withPalletTerms,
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
    const { stops, returnToBase, ...fields } = parse(SaveBody, req.body);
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
          // Rientro се управлява само с флага (инв. 89) — редакторът не я праща като спирка.
          if (existing.kind === 'RETURN') throw conflict('RETURN_FIXED');
          // Палетите се проверяват заедно с това, което вече е на спирката (инв. 100; иначе CHECK → 500).
          const pallets = withPalletTerms({ ...existing, ...stop });
          if (!palletsValid(pallets)) throw badRequest('PALLETS');
          const data = {
            ...stop,
            ...(stop.palletType !== undefined ? { palletTerms: pallets.palletTerms } : {}),
            ...placeData(stop, existing),
          };
          // Непроменена спирка остава със същата версия — „Letta“ важи и след записа (инв. 86).
          if (changedKeys(existing, data).length === 0) continue;
          await tx.stop.update({
            where: { id: stopId },
            data: { ...data, version: { increment: 1 } },
          });
          updated++;
        } else {
          if (!palletsValid(stop)) throw badRequest('PALLETS');
          await tx.stop.create({
            data: { ...withPalletTerms(stop), ...placeData(stop), tripId: id, companyId },
          });
          created++;
        }
      }
      await applyReturnFlag(tx, companyId, id, returnToBase);
      await keepReturnLast(tx, id);
      await audit(tx, {
        companyId,
        action: 'trip.save',
        entity: 'Trip',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { created, updated, ...(returnToBase === undefined ? {} : { returnToBase }) },
      });
      const driverAfter = fields.driverId === undefined ? before.driverId : fields.driverId;
      await forgetReadsOnDriverChange(tx, id, before.driverId, driverAfter);
      const t = await tx.trip.findUniqueOrThrow({ where: { id }, include: tripInclude });
      await syncTripDrivers(
        tx,
        {
          created: false,
          beforeDriverId: before.driverId,
          afterDriverId: t.driverId,
          date: t.date,
          status: t.status,
        },
        drivers,
        nowOf(deps),
      );
      await scheduleRouting(tx, await settingsOf(deps).routing(), id);
      return t;
    });
    eventsOf(deps).emit(companyId, { type: 'trip', tripId: id });
    signalDrivers(driverEventsOf(deps), companyId, drivers);
    res.json({ trip, savedAt: nowOf(deps) });
  });

  return r;
}
