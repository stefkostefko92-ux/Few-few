import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { romeDate } from '../../domain/deadlines.js';
import { audit } from '../../services/audit.js';
import { badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import type { AppDeps } from '../deps.js';

/**
 * Камионите по шофьори с история (SPEC инв. 77): DISPATCHER+ пише, VIEWER+ чете. Една и съща двойка не се
 * застъпва (EXCLUDE в базата + проверка тук). Започнатото разпределение само се приключва — историята трябва за
 * глоби, тахограф и щети; бъдещото може да се махне.
 */
const day = z.iso.date();
const AssignBody = z
  .strictObject({
    driverId: z.uuid(),
    fromDate: day,
    toDate: day.nullable().optional(),
    note: z.string().trim().max(200).nullable().optional(),
  })
  .refine((b) => !b.toDate || b.toDate >= b.fromDate, { path: ['toDate'] });
const PatchBody = z.strictObject({
  toDate: day.nullable().optional(),
  note: z.string().trim().max(200).nullable().optional(),
});
const DateQuery = z.object({ date: day });

const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

const isOverlap = (e: unknown): boolean =>
  (e instanceof Prisma.PrismaClientKnownRequestError ||
    e instanceof Prisma.PrismaClientUnknownRequestError) &&
  /VehicleAssignment_no_overlap|23P01/.test(e.message);

const view = (a: {
  id: string;
  fromDate: Date;
  toDate: Date | null;
  note: string | null;
  vehicle: { id: string; plate: string };
  driver: { id: string; firstName: string; lastName: string };
}) => ({
  id: a.id,
  fromDate: iso(a.fromDate),
  toDate: iso(a.toDate),
  note: a.note,
  vehicle: a.vehicle,
  driver: a.driver,
});
const include = {
  vehicle: { select: { id: true, plate: true } },
  driver: { select: { id: true, firstName: true, lastName: true } },
} as const;

/** Активно на дата: от ≤ дата и (без край или край ≥ дата). */
const activeOn = (d: Date) => ({
  fromDate: { lte: d },
  OR: [{ toDate: null }, { toDate: { gte: d } }],
});

export function assignmentRoutes(deps: AppDeps): Router {
  const r = Router();
  const W = requireRole('DISPATCHER');
  const R = requireRole('VIEWER');

  /** Кой с кой камион е на дата — за планирането (камионът се попълва сам). */
  r.get('/vehicle-assignments', R, async (req, res) => {
    const { date } = parse(DateQuery, req.query);
    const rows = await deps.db.vehicleAssignment.findMany({
      where: {
        companyId: companyOf(res),
        ...activeOn(asDate(date)),
        vehicle: { active: true },
        driver: { active: true },
      },
      include,
      orderBy: [{ fromDate: 'desc' }],
    });
    res.json({
      assignments: rows.map((a) => ({
        id: a.id,
        driverId: a.driverId,
        vehicleId: a.vehicleId,
        plate: a.vehicle.plate,
        fromDate: iso(a.fromDate),
        toDate: iso(a.toDate),
      })),
    });
  });

  r.get('/vehicles/:id/assignments', R, async (req, res) => {
    const companyId = companyOf(res);
    const vehicleId = uuidParam(req);
    if (
      !(await deps.db.vehicle.findFirst({
        where: { id: vehicleId, companyId },
        select: { id: true },
      }))
    ) {
      throw notFound();
    }
    const rows = await deps.db.vehicleAssignment.findMany({
      where: { companyId, vehicleId },
      include,
      orderBy: [{ fromDate: 'desc' }, { createdAt: 'desc' }],
    });
    res.json({ assignments: rows.map(view) });
  });

  r.get('/drivers/:id/assignments', R, async (req, res) => {
    const companyId = companyOf(res);
    const driverId = uuidParam(req);
    if (
      !(await deps.db.driver.findFirst({
        where: { id: driverId, companyId },
        select: { id: true },
      }))
    ) {
      throw notFound();
    }
    const rows = await deps.db.vehicleAssignment.findMany({
      where: { companyId, driverId },
      include,
      orderBy: [{ fromDate: 'desc' }, { createdAt: 'desc' }],
    });
    res.json({ assignments: rows.map(view) });
  });

  r.post('/vehicles/:id/assignments', W, async (req, res) => {
    const companyId = companyOf(res);
    const vehicleId = uuidParam(req);
    const body = parse(AssignBody, req.body);
    try {
      const created = await deps.db.$transaction(async (tx) => {
        const [vehicle, driver] = await Promise.all([
          tx.vehicle.findFirst({ where: { id: vehicleId, companyId }, select: { id: true } }),
          tx.driver.findFirst({ where: { id: body.driverId, companyId }, select: { id: true } }),
        ]);
        if (!vehicle || !driver) throw notFound();
        const a = await tx.vehicleAssignment.create({
          data: {
            companyId,
            vehicleId,
            driverId: body.driverId,
            fromDate: asDate(body.fromDate),
            toDate: body.toDate ? asDate(body.toDate) : null,
            note: body.note || null,
            createdById: officeOf(res).userId,
          },
          include,
        });
        await audit(tx, {
          companyId,
          action: 'vehicle.assign',
          entity: 'VehicleAssignment',
          entityId: a.id,
          actorUserId: officeOf(res).userId,
          subjectDriverId: a.driverId,
          meta: { vehicleId, fromDate: body.fromDate, toDate: body.toDate ?? null },
        });
        return a;
      });
      res.status(201).json({ assignment: view(created) });
    } catch (e) {
      if (isOverlap(e)) throw conflict('ASSIGNMENT_OVERLAP');
      throw e;
    }
  });

  r.patch('/vehicle-assignments/:id', W, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(PatchBody, req.body);
    try {
      const updated = await deps.db.$transaction(async (tx) => {
        const a = await tx.vehicleAssignment.findFirst({ where: { id, companyId } });
        if (!a) throw notFound();
        const toDate =
          body.toDate === undefined ? a.toDate : body.toDate ? asDate(body.toDate) : null;
        if (toDate && toDate < a.fromDate) throw badRequest('TO_BEFORE_FROM');
        const u = await tx.vehicleAssignment.update({
          where: { id },
          data: { toDate, ...(body.note === undefined ? {} : { note: body.note || null }) },
          include,
        });
        await audit(tx, {
          companyId,
          action: 'vehicle.assign.update',
          entity: 'VehicleAssignment',
          entityId: id,
          actorUserId: officeOf(res).userId,
          subjectDriverId: a.driverId,
          meta: { toDate: iso(toDate) },
        });
        return u;
      });
      res.json({ assignment: view(updated) });
    } catch (e) {
      if (isOverlap(e)) throw conflict('ASSIGNMENT_OVERLAP');
      throw e;
    }
  });

  r.delete('/vehicle-assignments/:id', W, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await deps.db.$transaction(async (tx) => {
      const a = await tx.vehicleAssignment.findFirst({ where: { id, companyId } });
      if (!a) throw notFound();
      // Започнатото преди днес е история — само се приключва (PATCH toDate). Днешното и бъдещото още нямат
      // изминал ден (дадено по грешка) — трие се, а одитът пази какво е било.
      if (iso(a.fromDate)! < romeDate(new Date())) throw conflict('ASSIGNMENT_STARTED');
      await tx.vehicleAssignment.delete({ where: { id } });
      await audit(tx, {
        companyId,
        action: 'vehicle.assign.delete',
        entity: 'VehicleAssignment',
        entityId: id,
        actorUserId: officeOf(res).userId,
        subjectDriverId: a.driverId,
        meta: { vehicleId: a.vehicleId, fromDate: iso(a.fromDate), toDate: iso(a.toDate) },
      });
    });
    res.json({ ok: true });
  });

  return r;
}
