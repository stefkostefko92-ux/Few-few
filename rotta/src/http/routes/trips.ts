import { Router } from 'express';
import { audit, diff } from '../../services/audit.js';
import { enqueue } from '../../jobs/queue.js';
import { placeData, scheduleRouting } from '../../routing/jobs.js';
import { badRequest, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { eventsOf, settingsOf, type AppDeps, type Tx } from '../deps.js';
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

  const tripChanged = (companyId: string, tripId: string): void =>
    eventsOf(deps).emit(companyId, { type: 'trip', tripId });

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
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    res.json({ trips });
  });

  r.post('/trips', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const body = parse(TripBody, req.body);
    const trip = await deps.db.$transaction(async (tx) => {
      await assertOwned(tx, companyId, body);
      for (const s of body.stops ?? []) await assertCustomer(tx, companyId, s.customerId);
      const t = await tx.trip.create({
        data: {
          companyId,
          date: body.date,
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
      if (t.driverId) await enqueue(tx, 'PUSH_SYNC', { driverId: t.driverId });
      await scheduleRouting(tx, await settingsOf(deps).routing(), t.id);
      return t;
    });
    tripChanged(companyId, trip.id);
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
      for (const driverId of new Set([before.driverId, t.driverId])) {
        if (driverId) await enqueue(tx, 'PUSH_SYNC', { driverId });
      }
      return t;
    });
    tripChanged(companyId, id);
    res.json({ trip });
  });

  /**
   * A stop changed by the office is a change of the trip for the phone: the version moves (so the driver is
   * told "trip changed") and the driver gets the sync signal (SPEC inv. 54).
   */
  async function tripTouched(tx: Tx, tripId: string): Promise<void> {
    const t = await tx.trip.update({
      where: { id: tripId },
      data: { version: { increment: 1 } },
      select: { driverId: true },
    });
    if (t.driverId) await enqueue(tx, 'PUSH_SYNC', { driverId: t.driverId });
  }

  r.post('/trips/:id/stops', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const tripId = uuidParam(req);
    const body = parse(StopBody, req.body);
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
      await tripTouched(tx, tripId);
      await scheduleRouting(tx, await settingsOf(deps).routing(), tripId);
      return s;
    });
    tripChanged(companyId, tripId);
    res.status(201).json({ stop });
  });

  r.patch('/stops/:id', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(StopPatch, req.body);
    if (!Object.keys(body).length) throw badRequest('EMPTY_PATCH');
    const stop = await deps.db.$transaction(async (tx) => {
      const before = await tx.stop.findFirst({ where: { id, companyId } });
      if (!before) throw notFound();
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
      await tripTouched(tx, s.tripId);
      await scheduleRouting(tx, await settingsOf(deps).routing(), s.tripId);
      return s;
    });
    tripChanged(companyId, stop.tripId);
    res.json({ stop });
  });

  return r;
}
