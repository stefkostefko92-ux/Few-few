import { Router } from 'express';
import { z } from 'zod';
import { scheduleRouting } from '../../routing/jobs.js';
import { audit } from '../../services/audit.js';
import { attachCommesse } from '../../services/commesse.js';
import { keepReturnLast } from '../../services/return-stop.js';
import { signalDrivers, syncTripDrivers } from '../../services/driver-events.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { driverEventsOf, eventsOf, nowOf, settingsOf, type AppDeps } from '../deps.js';
import { TripBody, tripInclude } from './trip-schema.js';

/** 1–50 различни commesse наведнъж (SPEC инв. 84) — същото правило като в `POST /trips`. */
const AddBody = z.strictObject({ commessaIds: TripBody.shape.commessaIds.unwrap() });

/** Commesse в съществуващ курс: добавяне и махане — само докато курсът е PLANNED (SPEC инв. 84). */
export function tripCommesseRoutes(deps: AppDeps): Router {
  const r = Router();

  r.post('/trips/:id/commesse', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const tripId = uuidParam(req);
    const { commessaIds } = parse(AddBody, req.body);
    const drivers = new Set<string>();
    const trip = await deps.db.$transaction(async (tx) => {
      const t = await tx.trip.findFirst({ where: { id: tripId, companyId } });
      if (!t) throw notFound();
      if (t.status !== 'PLANNED') throw conflict('TRIP_STARTED');
      const last = await tx.stop.aggregate({ where: { tripId }, _max: { seq: true } });
      await attachCommesse(tx, companyId, tripId, commessaIds, last._max.seq ?? 0);
      await keepReturnLast(tx, tripId);
      await tx.trip.update({ where: { id: tripId }, data: { version: { increment: 1 } } });
      await audit(tx, {
        companyId,
        action: 'trip.commesse.add',
        entity: 'Trip',
        entityId: tripId,
        actorUserId: officeOf(res).userId,
        meta: { commesse: commessaIds },
      });
      await syncTripDrivers(
        tx,
        {
          created: false,
          beforeDriverId: t.driverId,
          afterDriverId: t.driverId,
          date: t.date,
          status: t.status,
        },
        drivers,
        nowOf(deps),
      );
      await scheduleRouting(tx, await settingsOf(deps).routing(), tripId);
      return tx.trip.findUniqueOrThrow({ where: { id: tripId }, include: tripInclude });
    });
    eventsOf(deps).emit(companyId, { type: 'trip', tripId });
    signalDrivers(driverEventsOf(deps), companyId, drivers);
    res.json({ trip });
  });

  r.delete('/trips/:id/commesse/:commessaId', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const tripId = uuidParam(req);
    const commessaId = uuidParam(req, 'commessaId');
    const drivers = new Set<string>();
    const trip = await deps.db.$transaction(async (tx) => {
      const t = await tx.trip.findFirst({ where: { id: tripId, companyId } });
      if (!t) throw notFound();
      if (t.status !== 'PLANNED') throw conflict('TRIP_STARTED');
      const c = await tx.commessa.findFirst({ where: { id: commessaId, companyId, tripId } });
      if (!c) throw notFound();
      // Първо се трият чакащите (заключва ги), после се брои остатъкът: спирка, приключена междувременно от
      // телефона, остава и цялото махане се връща.
      await tx.stop.deleteMany({ where: { tripId, commessaId, status: 'PENDING' } });
      const closed = await tx.stop.count({ where: { tripId, commessaId } });
      if (closed) throw conflict('STOP_CLOSED');
      const freed = await tx.commessa.updateMany({
        where: { id: commessaId, companyId, tripId },
        data: { tripId: null, version: { increment: 1 } },
      });
      if (freed.count !== 1) throw conflict('COMMESSA_TAKEN');
      await tx.trip.update({ where: { id: tripId }, data: { version: { increment: 1 } } });
      await audit(tx, {
        companyId,
        action: 'trip.commesse.remove',
        entity: 'Trip',
        entityId: tripId,
        actorUserId: officeOf(res).userId,
        meta: { commessaId },
      });
      await syncTripDrivers(
        tx,
        {
          created: false,
          beforeDriverId: t.driverId,
          afterDriverId: t.driverId,
          date: t.date,
          status: t.status,
        },
        drivers,
        nowOf(deps),
      );
      await scheduleRouting(tx, await settingsOf(deps).routing(), tripId);
      return tx.trip.findUniqueOrThrow({ where: { id: tripId }, include: tripInclude });
    });
    eventsOf(deps).emit(companyId, { type: 'trip', tripId });
    signalDrivers(driverEventsOf(deps), companyId, drivers);
    res.json({ trip });
  });

  return r;
}
