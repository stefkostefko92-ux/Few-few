import { Router } from 'express';
import { tripSpanS } from '../../domain/plan.js';
import { audit, diff } from '../../services/audit.js';
import { attachCommesse, releaseCommesse } from '../../services/commesse.js';
import { signalDrivers, syncTripDrivers } from '../../services/driver-events.js';
import { forgetReadsOnDriverChange } from '../../services/stop-read.js';
import { lockTrip } from '../../services/trip-lock.js';
import { placeData, scheduleRouting } from '../../routing/jobs.js';
import { badRequest, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { driverEventsOf, eventsOf, nowOf, settingsOf, type AppDeps, type Tx } from '../deps.js';
import {
  RangeQuery,
  StopBody,
  StopPatch,
  TripBody,
  TripPatch,
  assertCustomer,
  assertOwned,
  assertPlanned,
  tripInclude,
} from './trip-schema.js';

export function tripRoutes(deps: AppDeps): Router {
  const r = Router();

  /** След успешната транзакция: офисът опреснява курса, а телефоните на шофьорите синхронизират (инв. 79). */
  const tripChanged = (companyId: string, tripId: string, drivers: Set<string>): void => {
    eventsOf(deps).emit(companyId, { type: 'trip', tripId });
    signalDrivers(driverEventsOf(deps), companyId, drivers);
  };

  r.get('/trips', requireRole('VIEWER'), async (req, res) => {
    const companyId = companyOf(res);
    const date =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? new Date(`${req.query.date}T00:00:00Z`)
        : undefined;
    let range: { gte: Date; lte: Date } | undefined;
    if (req.query.from !== undefined || req.query.to !== undefined) {
      const q = RangeQuery.safeParse(req.query);
      if (!q.success) throw badRequest('BAD_RANGE');
      range = {
        gte: new Date(`${q.data.from}T00:00:00Z`),
        lte: new Date(`${q.data.to}T00:00:00Z`),
      };
    }
    const trips = await deps.db.trip.findMany({
      where: { companyId, ...(range ? { date: range } : date ? { date } : {}) },
      include: {
        driver: { select: { id: true, firstName: true, lastName: true } },
        vehicle: { select: { id: true, plate: true } },
        _count: { select: { stops: true } },
        stops: { select: { legDurationS: true }, orderBy: { seq: 'asc' } },
        commesse: {
          select: { number: true, year: true },
          orderBy: [{ year: 'asc' }, { number: 'asc' }],
        },
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    // Краят по план се смята от спирките, не се пази (SPEC инв. 85).
    res.json({ trips: trips.map(({ stops, ...t }) => ({ ...t, durationS: tripSpanS(stops) })) });
  });

  r.post('/trips', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const { commessaIds, ...body } = parse(TripBody, req.body);
    const drivers = new Set<string>();
    const trip = await deps.db.$transaction(async (tx) => {
      await assertOwned(tx, companyId, body);
      for (const s of body.stops ?? []) await assertCustomer(tx, companyId, s.customerId);
      const created = await tx.trip.create({
        data: {
          companyId,
          date: body.date,
          startMinute: body.startMinute ?? null,
          reference: body.reference ?? null,
          driverId: body.driverId ?? null,
          vehicleId: body.vehicleId ?? null,
          trailerId: body.trailerId ?? null,
          notes: body.notes ?? null,
          customerId: body.customerId ?? null,
          priceCents: body.priceCents ?? null,
          stops: {
            create: (body.stops ?? []).map((s, i) => ({
              ...s,
              ...placeData(s),
              seq: s.seq ?? i + 1,
              companyId,
            })),
          },
        },
        include: { stops: { select: { seq: true } } },
      });
      // Спирките на commesse — след ръчните, в подадения ред (инв. 84).
      if (commessaIds) {
        const last = Math.max(0, ...created.stops.map((s) => s.seq));
        await attachCommesse(tx, companyId, created.id, commessaIds, last);
        await audit(tx, {
          companyId,
          action: 'trip.commesse.add',
          entity: 'Trip',
          entityId: created.id,
          actorUserId: officeOf(res).userId,
          meta: { commesse: commessaIds },
        });
      }
      const t = await tx.trip.findUniqueOrThrow({
        where: { id: created.id },
        include: tripInclude,
      });
      await audit(tx, {
        companyId,
        action: 'trip.create',
        entity: 'Trip',
        entityId: t.id,
        actorUserId: officeOf(res).userId,
        meta: { stops: t.stops.length },
      });
      await syncTripDrivers(
        tx,
        {
          created: true,
          beforeDriverId: null,
          afterDriverId: t.driverId,
          date: t.date,
          status: t.status,
        },
        drivers,
        nowOf(deps),
      );
      await scheduleRouting(tx, await settingsOf(deps).routing(), t.id);
      return t;
    });
    tripChanged(companyId, trip.id, drivers);
    res.status(201).json({ trip });
  });

  r.get('/trips/:id', requireRole('VIEWER'), async (req, res) => {
    const trip = await deps.db.trip.findFirst({
      where: { id: uuidParam(req), companyId: companyOf(res) },
      include: tripInclude,
    });
    if (!trip) throw notFound();
    res.json({ trip });
  });

  r.patch('/trips/:id', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(TripPatch, req.body);
    const drivers = new Set<string>();
    const trip = await deps.db.$transaction(async (tx) => {
      const before = await tx.trip.findFirst({ where: { id, companyId } });
      if (!before) throw notFound();
      assertPlanned(before, body);
      await assertOwned(tx, companyId, body);
      // Статусът на курса НЕ отваря сесия за проследяване — само устройството я отваря (H4).
      const t = await tx.trip.update({
        where: { id },
        data: { ...body, version: { increment: 1 } },
        include: tripInclude,
      });
      await audit(tx, {
        companyId,
        action: 'trip.update',
        entity: 'Trip',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: diff(before, body) ?? {},
      });
      // Отказан курс връща свободни commesse, чиито спирки в него не са пипнати (инв. 84).
      if (body.status === 'CANCELLED' && before.status !== 'CANCELLED') {
        const released = await releaseCommesse(tx, companyId, id);
        if (released.length) {
          await audit(tx, {
            companyId,
            action: 'trip.commesse.release',
            entity: 'Trip',
            entityId: id,
            actorUserId: officeOf(res).userId,
            meta: { commesse: released },
          });
        }
      }
      await forgetReadsOnDriverChange(tx, id, before.driverId, t.driverId);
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
      return t;
    });
    tripChanged(companyId, id, drivers);
    res.json({ trip });
  });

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
      await assertCustomer(tx, companyId, body.customerId);
      const s = await tx.stop.update({
        where: { id },
        data: { ...body, ...placeData(body, before), version: { increment: 1 } },
      });
      await audit(tx, {
        companyId,
        action: 'stop.update',
        entity: 'Stop',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: diff(before, body) ?? {},
      });
      await tripTouched(tx, s.tripId, drivers);
      await scheduleRouting(tx, await settingsOf(deps).routing(), s.tripId);
      return s;
    });
    tripChanged(companyId, stop.tripId, drivers);
    res.json({ stop });
  });

  return r;
}
