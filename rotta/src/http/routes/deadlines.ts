import { Router } from 'express';
import { z } from 'zod';
import type { DeadlineKind } from '@prisma/client';
import {
  addDays,
  daysBetween,
  DEADLINE_KINDS,
  REPEAT_DEFAULT,
  romeDate,
  type DeadlineSubject,
} from '../../domain/deadlines.js';
import { KM_SOON, kmLeftOf, nextDueKm } from '../../domain/maintenance.js';
import { audit } from '../../services/audit.js';
import { badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Сроковете (SPEC инв. 68): DISPATCHER+ ги вижда (планирането), MANAGER+ ги пише. Субектът е точно един и е на
 * същата фирма (иначе 404); видът трябва да е за този субект. Километрите — само за камион (инв. 94).
 */
const ALL_KINDS = [
  ...new Set([...DEADLINE_KINDS.VEHICLE, ...DEADLINE_KINDS.TRAILER, ...DEADLINE_KINDS.DRIVER]),
] as [DeadlineKind, ...DeadlineKind[]];
const day = z.iso.date();
const label = z.string().trim().min(1).max(120).nullable().optional();
const repeat = z.number().int().min(1).max(3650).nullable().optional();
const dueKm = z.number().int().min(1).max(9_999_999).nullable().optional();
const repeatKm = z.number().int().min(1).max(1_000_000).nullable().optional();

const CreateBody = z
  .strictObject({
    kind: z.enum(ALL_KINDS),
    vehicleId: z.uuid().optional(),
    trailerId: z.uuid().optional(),
    driverId: z.uuid().optional(),
    dueOn: day,
    label,
    repeatDays: repeat,
    dueKm,
    repeatKm,
  })
  .refine((b) => [b.vehicleId, b.trailerId, b.driverId].filter(Boolean).length === 1, 'SUBJECT');
const PatchBody = z.strictObject({
  dueOn: day.optional(),
  label,
  repeatDays: repeat,
  dueKm,
  repeatKm,
});
const hasKm = (b: { dueKm?: number | null; repeatKm?: number | null }) =>
  b.dueKm != null || b.repeatKm != null;

const subjectOf = (b: { vehicleId?: string | null; trailerId?: string | null }): DeadlineSubject =>
  b.vehicleId ? 'VEHICLE' : b.trailerId ? 'TRAILER' : 'DRIVER';

export function deadlineRoutes(deps: AppDeps): Router {
  const r = Router();
  const read = requireRole('DISPATCHER');
  const write = requireRole('MANAGER');
  const today = () => romeDate(nowOf(deps));

  const load = async (companyId: string) => {
    const rows = await deps.db.deadline.findMany({
      where: { companyId },
      orderBy: [{ dueOn: 'asc' }, { createdAt: 'asc' }],
      include: {
        vehicle: { select: { plate: true, active: true, odometerKm: true } },
        trailer: { select: { plate: true, active: true } },
        driver: { select: { firstName: true, lastName: true, active: true } },
      },
    });
    const t = today();
    return rows.map(({ vehicle, trailer, driver, ...d }) => {
      const dueOn = d.dueOn.toISOString().slice(0, 10);
      return {
        ...d,
        dueOn,
        daysLeft: daysBetween(t, dueOn),
        kmLeft: kmLeftOf(d.dueKm, vehicle?.odometerKm ?? null),
        subject: {
          type: subjectOf(d),
          label: vehicle?.plate ?? trailer?.plate ?? `${driver!.firstName} ${driver!.lastName}`,
          active: (vehicle ?? trailer ?? driver)!.active,
        },
      };
    });
  };

  r.get('/deadlines', read, async (_req, res) => {
    res.json({ items: await load(companyOf(res)) });
  });

  r.get('/deadlines/summary', read, async (_req, res) => {
    const items = (await load(companyOf(res))).filter((i) => i.subject.active);
    // Кое дойде първо — датата или километрите (инв. 94).
    const overdue = (i: (typeof items)[number]) => i.daysLeft < 0 || (i.kmLeft ?? 0) < 0;
    const soon = (i: (typeof items)[number]) =>
      i.daysLeft <= 30 || (i.kmLeft !== null && i.kmLeft <= KM_SOON);
    res.json({
      overdue: items.filter(overdue).length,
      soon: items.filter((i) => !overdue(i) && soon(i)).length,
    });
  });

  r.post('/deadlines', write, async (req, res) => {
    const companyId = companyOf(res);
    const b = parse(CreateBody, req.body);
    const subject = subjectOf(b);
    if (!(DEADLINE_KINDS[subject] as readonly string[]).includes(b.kind))
      throw badRequest('KIND_SUBJECT');
    if (subject !== 'VEHICLE' && hasKm(b)) throw badRequest('KM_VEHICLE_ONLY');
    const where = { companyId };
    const owner = b.vehicleId
      ? await deps.db.vehicle.findFirst({ where: { ...where, id: b.vehicleId } })
      : b.trailerId
        ? await deps.db.trailer.findFirst({ where: { ...where, id: b.trailerId } })
        : await deps.db.driver.findFirst({ where: { ...where, id: b.driverId! } });
    if (!owner) throw notFound();
    const item = await deps.db.$transaction(async (tx) => {
      const d = await tx.deadline.create({
        data: {
          companyId,
          kind: b.kind,
          vehicleId: b.vehicleId ?? null,
          trailerId: b.trailerId ?? null,
          driverId: b.driverId ?? null,
          dueOn: new Date(`${b.dueOn}T00:00:00Z`),
          label: b.label ?? null,
          repeatDays: b.repeatDays === undefined ? (REPEAT_DEFAULT[b.kind] ?? null) : b.repeatDays,
          dueKm: b.dueKm ?? null,
          repeatKm: b.repeatKm ?? null,
        },
      });
      await audit(tx, {
        companyId,
        action: 'deadline.create',
        entity: 'Deadline',
        entityId: d.id,
        actorUserId: officeOf(res).userId,
        meta: { kind: b.kind, dueOn: b.dueOn, ...(b.dueKm ? { dueKm: b.dueKm } : {}) },
      });
      return d;
    });
    res.status(201).json({ item: { ...item, dueOn: b.dueOn } });
  });

  const owned = async (companyId: string, id: string) => {
    const d = await deps.db.deadline.findFirst({ where: { id, companyId } });
    if (!d) throw notFound();
    return d;
  };

  r.patch('/deadlines/:id', write, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const b = parse(PatchBody, req.body);
    const d = await owned(companyId, id);
    if (!d.vehicleId && hasKm(b)) throw badRequest('KM_VEHICLE_ONLY');
    await deps.db.$transaction(async (tx) => {
      await tx.deadline.update({
        where: { id },
        data: {
          // Нова дата — нов срок с нови напомняния; същата дата (повторно запазване) пази пратения праг.
          ...(b.dueOn
            ? {
                dueOn: new Date(`${b.dueOn}T00:00:00Z`),
                ...(b.dueOn !== d.dueOn.toISOString().slice(0, 10) ? { remindedStage: null } : {}),
              }
            : {}),
          ...(b.label !== undefined ? { label: b.label } : {}),
          ...(b.repeatDays !== undefined ? { repeatDays: b.repeatDays } : {}),
          ...(b.dueKm !== undefined
            ? { dueKm: b.dueKm, ...(b.dueKm !== d.dueKm ? { remindedKmStage: null } : {}) }
            : {}),
          ...(b.repeatKm !== undefined ? { repeatKm: b.repeatKm } : {}),
        },
      });
      await audit(tx, {
        companyId,
        action: 'deadline.update',
        entity: 'Deadline',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: {
          ...(b.dueOn ? { dueOn: b.dueOn } : {}),
          ...(b.dueKm !== undefined ? { dueKm: b.dueKm } : {}),
        },
      });
    });
    res.json({ ok: true });
  });

  /**
   * Повтарящият се срок е изпълнен: датата става днес + repeatDays, километрите — последното показание + repeatKm
   * (инв. 94). Праговете на преместеното се нулират. Еднократен праг по км (`dueKm` без `repeatKm`) е изпълнен и
   * отпада — иначе срокът остава „просрочен“ по километри завинаги.
   */
  r.post('/deadlines/:id/done', write, async (_req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(_req);
    const d = await owned(companyId, id);
    if (!d.repeatDays && !d.repeatKm) throw conflict('NOT_REPEATING');
    let nextKm: number | null = d.repeatKm ? d.dueKm : null;
    if (d.repeatKm) {
      const v = d.vehicleId
        ? await deps.db.vehicle.findFirst({
            where: { id: d.vehicleId, companyId },
            select: { odometerKm: true },
          })
        : null;
      nextKm = nextDueKm(v?.odometerKm ?? null, d.repeatKm);
      if (nextKm === null) throw conflict('NO_ODOMETER');
    }
    const next = d.repeatDays ? addDays(today(), d.repeatDays) : d.dueOn.toISOString().slice(0, 10);
    await deps.db.$transaction(async (tx) => {
      await tx.deadline.update({
        where: { id },
        data: {
          ...(d.repeatDays ? { dueOn: new Date(`${next}T00:00:00Z`), remindedStage: null } : {}),
          ...(d.repeatKm || d.dueKm !== null ? { dueKm: nextKm, remindedKmStage: null } : {}),
        },
      });
      await audit(tx, {
        companyId,
        action: 'deadline.done',
        entity: 'Deadline',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { next, ...(d.repeatKm || d.dueKm !== null ? { nextKm } : {}) },
      });
    });
    res.json({ dueOn: next, dueKm: nextKm });
  });

  r.delete('/deadlines/:id', write, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const d = await owned(companyId, id);
    await deps.db.$transaction(async (tx) => {
      await tx.deadline.delete({ where: { id } });
      await audit(tx, {
        companyId,
        action: 'deadline.delete',
        entity: 'Deadline',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { kind: d.kind },
      });
    });
    res.json({ ok: true });
  });

  return r;
}
