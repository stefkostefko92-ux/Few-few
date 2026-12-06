import { isAdrTrip } from '../../domain/adr.js';
import { adrView } from '../../services/adr.js';
import { Router } from 'express';
import { tripSpanS } from '../../domain/plan.js';
import { audit, diff } from '../../services/audit.js';
import { attachCommesse, releaseCommesse } from '../../services/commesse.js';
import { signalDrivers, syncTripDrivers } from '../../services/driver-events.js';
import { forgetReadsOnDriverChange } from '../../services/stop-read.js';
import { placeData, scheduleRouting } from '../../routing/jobs.js';
import { applyReturnFlag, ensureReturn, returnFor } from '../../services/return-stop.js';
import { badRequest, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { driverEventsOf, eventsOf, nowOf, settingsOf, type AppDeps } from '../deps.js';
import {
  RangeQuery,
  TripBody,
  TripPatch,
  assertCustomer,
  assertOwned,
  assertPlanned,
  tripInclude,
} from './trip-schema.js';

/** Най-много курсове в един списък; по-новите са първи. */
const LIST_MAX = 500;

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
        stops: {
          select: { legDurationS: true, kind: true, dangerousGoods: true },
          orderBy: { seq: 'asc' },
        },
        commesse: {
          select: { number: true, year: true },
          orderBy: [{ year: 'asc' }, { number: 'asc' }],
        },
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: LIST_MAX + 1,
    });
    // Над тавана офисът го разбира (`truncated`), вместо да вижда мълчаливо само част от периода.
    const truncated = trips.length > LIST_MAX;
    // Краят по план се смята от спирките, не се пази (SPEC инв. 85).
    res.json({
      trips: trips
        .slice(0, LIST_MAX)
        .map(({ stops, ...t }) => ({ ...t, durationS: tripSpanS(stops), adr: isAdrTrip(stops) })),
      truncated,
    });
  });

  r.post('/trips', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const { commessaIds, returnToBase, ...body } = parse(TripBody, req.body);
    const drivers = new Set<string>();
    const trip = await deps.db.$transaction(async (tx) => {
      await assertOwned(tx, companyId, body);
      const depot = await returnFor(tx, companyId, returnToBase);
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
      // „Rientro in sede“ — след всичко останало (инв. 89).
      if (depot) await ensureReturn(tx, companyId, created.id, depot);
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
    res.json({ trip: { ...trip, adr: await adrView(deps.db, trip, trip.stops) } });
  });

  r.patch('/trips/:id', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const { returnToBase, ...body } = parse(TripPatch, req.body);
    const drivers = new Set<string>();
    const trip = await deps.db.$transaction(async (tx) => {
      const before = await tx.trip.findFirst({ where: { id, companyId } });
      if (!before) throw notFound();
      assertPlanned(before, body);
      await assertOwned(tx, companyId, body);
      // Статусът на курса НЕ отваря сесия за проследяване — само устройството я отваря (H4).
      await tx.trip.update({ where: { id }, data: { ...body, version: { increment: 1 } } });
      if (returnToBase !== undefined) {
        await applyReturnFlag(tx, companyId, id, returnToBase);
        await scheduleRouting(tx, await settingsOf(deps).routing(), id);
      }
      const t = await tx.trip.findUniqueOrThrow({ where: { id }, include: tripInclude });
      await audit(tx, {
        companyId,
        action: 'trip.update',
        entity: 'Trip',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { ...diff(before, body), ...(returnToBase === undefined ? {} : { returnToBase }) },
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

  return r;
}
