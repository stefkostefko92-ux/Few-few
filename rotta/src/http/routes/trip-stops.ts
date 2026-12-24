import { Router } from 'express';
import { audit, diff } from '../../services/audit.js';
import { signalDrivers, syncTripDrivers } from '../../services/driver-events.js';
import { keepReturnLast } from '../../services/return-stop.js';
import { lockTrip } from '../../services/trip-lock.js';
import { placeData, scheduleRouting } from '../../routing/jobs.js';
import { badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { driverEventsOf, eventsOf, nowOf, settingsOf, type AppDeps, type Tx } from '../deps.js';
import {
  StopBody,
  StopPatch,
  assertCustomer,
  palletsValid,
  withPalletTerms,
} from './trip-schema.js';

/** Спирките на курса от офиса: нова спирка и промяна на спирка (SPEC инв. 11, 54, 89). */
export function tripStopRoutes(deps: AppDeps): Router {
  const r = Router();

  /** След успешната транзакция: офисът опреснява курса, а телефоните на шофьорите синхронизират (инв. 79). */
  const tripChanged = (companyId: string, tripId: string, drivers: Set<string>): void => {
    eventsOf(deps).emit(companyId, { type: 'trip', tripId });
    signalDrivers(driverEventsOf(deps), companyId, drivers);
  };

  /**
   * A stop changed by the office is a change of the trip for the phone: the version moves (so the driver is
   * told "trip changed") and the driver gets the sync signal (SPEC inv. 54).
   */
  async function tripTouched(tx: Tx, tripId: string, drivers: Set<string>): Promise<void> {
    const t = await tx.trip.update({
      where: { id: tripId },
      data: { version: { increment: 1 } },
      select: { driverId: true, date: true, status: true },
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
  }

  r.post('/trips/:id/stops', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const tripId = uuidParam(req);
    const body = parse(StopBody, req.body);
    const drivers = new Set<string>();
    const stop = await deps.db.$transaction(async (tx) => {
      const trip = await tx.trip.findFirst({ where: { id: tripId, companyId } });
      if (!trip) throw notFound();
      // Редът на спирките е на курса: два паралелни записа не взимат едно и също `seq` (Rientro остава последна).
      await lockTrip(tx, tripId, companyId);
      await assertCustomer(tx, companyId, body.customerId);
      const max = await tx.stop.aggregate({ where: { tripId }, _max: { seq: true } });
      const s = await tx.stop.create({
        data: {
          ...body,
          ...placeData(body),
          seq: body.seq ?? (max._max.seq ?? 0) + 1,
          tripId,
          companyId,
        },
      });
      await keepReturnLast(tx, tripId);
      await audit(tx, {
        companyId,
        action: 'stop.create',
        entity: 'Stop',
        entityId: s.id,
        actorUserId: officeOf(res).userId,
      });
      await tripTouched(tx, tripId, drivers);
      await scheduleRouting(tx, await settingsOf(deps).routing(), tripId);
      return s;
    });
    tripChanged(companyId, tripId, drivers);
    res.status(201).json({ stop });
  });

  r.patch('/stops/:id', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(StopPatch, req.body);
    if (!Object.keys(body).length) throw badRequest('EMPTY_PATCH');
    const drivers = new Set<string>();
    const stop = await deps.db.$transaction(async (tx) => {
      const before = await tx.stop.findFirst({ where: { id, companyId } });
      if (!before) throw notFound();
      // Курсът преди спирката — същият ред като STOP_READ и PUT, без взаимно блокиране.
      await lockTrip(tx, before.tripId, companyId);
      // Rientro остава Rientro: без друг вид, клиент и наложен платеж (инв. 89).
      if (
        before.kind === 'RETURN' &&
        (body.kind !== undefined || body.customerId || body.expectedCents)
      ) {
        throw conflict('RETURN_FIXED');
      }
      await assertCustomer(tx, companyId, body.customerId);
      // Палетите се проверяват заедно с това, което вече е на спирката (инв. 100; иначе CHECK → 500).
      const pallets = withPalletTerms({ ...before, ...body });
      if (!palletsValid(pallets)) throw badRequest('PALLETS');
      if (before.palletsReturned !== null && (pallets.palletCount ?? 0) < before.palletsReturned) {
        throw conflict('PALLETS_RETURNED');
      }
      const s = await tx.stop.update({
        where: { id },
        data: {
          ...body,
          palletTerms: pallets.palletTerms,
          // Без палети няма и върнати: нулата не остава сама (ревюто от 06.12.2026).
          ...(pallets.palletType == null && before.palletsReturned !== null
            ? { palletsReturned: null }
            : {}),
          ...placeData(body, before),
          version: { increment: 1 },
        },
      });
      await audit(tx, {
        companyId,
        action: 'stop.update',
        entity: 'Stop',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: diff(before, body) ?? {},
      });
      await keepReturnLast(tx, s.tripId);
      await tripTouched(tx, s.tripId, drivers);
      await scheduleRouting(tx, await settingsOf(deps).routing(), s.tripId);
      return s;
    });
    tripChanged(companyId, stop.tripId, drivers);
    res.json({ stop });
  });

  return r;
}
