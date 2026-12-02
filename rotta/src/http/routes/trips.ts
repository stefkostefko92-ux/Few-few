import { Router } from 'express';
import { z } from 'zod';
import { centsSchema } from '../../domain/money.js';
import { audit, diff } from '../../services/audit.js';
import { enqueue } from '../../jobs/queue.js';
import { badRequest, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { eventsOf, type AppDeps, type Tx } from '../deps.js';

const optText = (max: number) => z.string().trim().max(max).nullable().optional();
const dateOnly = z.iso.date().transform((d) => new Date(`${d}T00:00:00Z`));
const instant = z.iso.datetime({ offset: true }).transform((d) => new Date(d));

/** Полетата за планиране — пише ги само офисът (SPEC инв. 11). „collectedCents“ не е тук. */
const StopFields = {
  seq: z.number().int().min(1).max(500).optional(),
  kind: z.enum(['PICKUP', 'DELIVERY']),
  customerId: z.uuid().nullable().optional(),
  name: z.string().trim().min(1).max(200),
  address: z.string().trim().min(1).max(300),
  city: optText(120),
  postalCode: optText(16),
  province: optText(8),
  country: z.string().trim().length(2).toUpperCase().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  windowFrom: instant.nullable().optional(),
  windowTo: instant.nullable().optional(),
  requiredAt: instant.nullable().optional(),
  notes: optText(1000),
  consignorName: optText(200),
  consigneeName: optText(200),
  goodsDescription: optText(500),
  packageCount: z.number().int().min(0).max(100_000).nullable().optional(),
  grossWeightGrams: z.number().int().min(0).max(100_000_000).nullable().optional(),
  expectedCents: centsSchema.nullable().optional(),
};
const StopBody = z.strictObject(StopFields);
const StopPatch = z.strictObject(StopFields).partial();

const TripFields = {
  date: dateOnly,
  reference: optText(64),
  driverId: z.uuid().nullable().optional(),
  vehicleId: z.uuid().nullable().optional(),
  trailerId: z.uuid().nullable().optional(),
  notes: optText(1000),
};
const TripBody = z.strictObject({ ...TripFields, stops: z.array(StopBody).max(200).optional() });
const TripPatch = z
  .strictObject({
    ...TripFields,
    status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']),
  })
  .partial();

/** Период за планирането: до 31 дни (SPEC инв. 48). */
const RangeQuery = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((q) => q.from <= q.to && Date.parse(q.to) - Date.parse(q.from) <= 30 * 86_400_000);

/** Всяко id от входа трябва да е на същата фирма — иначе 404 (инв. 1). */
async function assertOwned(
  tx: Tx,
  companyId: string,
  refs: { driverId?: string | null; vehicleId?: string | null; trailerId?: string | null },
): Promise<void> {
  if (refs.driverId && !(await tx.driver.findFirst({ where: { id: refs.driverId, companyId } }))) {
    throw notFound();
  }
  if (
    refs.vehicleId &&
    !(await tx.vehicle.findFirst({ where: { id: refs.vehicleId, companyId } }))
  ) {
    throw notFound();
  }
  if (
    refs.trailerId &&
    !(await tx.trailer.findFirst({ where: { id: refs.trailerId, companyId } }))
  ) {
    throw notFound();
  }
}

async function assertCustomer(
  tx: Tx,
  companyId: string,
  customerId?: string | null,
): Promise<void> {
  if (customerId && !(await tx.customer.findFirst({ where: { id: customerId, companyId } }))) {
    throw notFound();
  }
}

const tripInclude = {
  stops: {
    orderBy: { seq: 'asc' as const },
    include: {
      parcels: true,
      attachments: { select: { id: true, kind: true, createdAt: true, sizeBytes: true } },
    },
  },
  driver: { select: { id: true, firstName: true, lastName: true } },
  vehicle: { select: { id: true, plate: true } },
  trailer: { select: { id: true, plate: true } },
};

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
          stops: {
            create: (body.stops ?? []).map((s, i) => ({ ...s, seq: s.seq ?? i + 1, companyId })),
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
        data: { ...body, seq: body.seq ?? (max._max.seq ?? 0) + 1, tripId, companyId },
      });
      await audit(tx, {
        companyId,
        action: 'stop.create',
        entity: 'Stop',
        entityId: s.id,
        actorUserId: officeOf(res).userId,
      });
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
        data: { ...body, version: { increment: 1 } },
      });
      await audit(tx, {
        companyId,
        action: 'stop.update',
        entity: 'Stop',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: diff(before, body) ?? {},
      });
      return s;
    });
    tripChanged(companyId, stop.tripId);
    res.json({ stop });
  });

  return r;
}
