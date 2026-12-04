import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { romeMonth } from '../../domain/month.js';
import { PUNCH_KINDS } from '../../domain/worktime/types.js';
import { lockOpenMonths, punchOrderValid } from '../../payroll/close.js';
import { lockDriver, lockMonth, purgeAtOf } from '../../payroll/data.js';
import { PUNCH_FUTURE_MS } from '../../services/shift.js';
import { audit } from '../../services/audit.js';
import { badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { driverEventsOf, eventsOf, nowOf, type AppDeps } from '../deps.js';

/**
 * Presenze — поправките на офиса (SPEC инв. 91): отметка с причина (и заместване на стара), анулиране на отметки,
 * поправка на минутите на деня. Нищо не се трие; всичко влиза в одита. Само в отворен месец.
 */

const reason = z.string().trim().min(3).max(300);
const PunchBody = z.strictObject({
  driverId: z.uuid(),
  kind: z.enum(PUNCH_KINDS),
  at: z.iso.datetime({ offset: true }),
  reason,
  replaces: z.uuid().optional(),
});
const VoidBody = z.strictObject({ ids: z.array(z.uuid()).min(1).max(20), reason });
const AdjustmentBody = z.strictObject({
  driverId: z.uuid(),
  date: z.iso.date(),
  category: z.enum(['WORK', 'AVAILABLE']),
  minutes: z
    .number()
    .int()
    .min(-1440)
    .max(1440)
    .refine((m) => m !== 0, 'нула минути'),
  reason,
});
const VoidOneBody = z.strictObject({ reason });

export function payrollEditRoutes(deps: AppDeps, on: RequestHandler): Router {
  const r = Router();
  const manager = requireRole('MANAGER');

  const changed = (companyId: string, driverId: string): void => {
    eventsOf(deps).emit(companyId, { type: 'payroll', driverId });
    driverEventsOf(deps).signal(companyId, [driverId]);
  };

  r.post('/payroll/punches', manager, on, async (req, res) => {
    const companyId = companyOf(res);
    const body = parse(PunchBody, req.body);
    const o = officeOf(res);
    const now = nowOf(deps);
    const at = new Date(body.at);
    if (at.getTime() > now.getTime() + PUNCH_FUTURE_MS) throw conflict('PUNCH_FUTURE');
    const id = await deps.db.$transaction(async (tx) => {
      if (!(await lockDriver(tx, companyId, body.driverId))) throw notFound();
      const old = body.replaces
        ? await tx.shiftPunch.findFirst({
            where: { id: body.replaces, companyId, driverId: body.driverId },
            select: { id: true, at: true, voidedAt: true },
          })
        : null;
      if (body.replaces && !old) throw notFound();
      if (old?.voidedAt) throw conflict('ALREADY_VOID');
      const times = old ? [at, old.at] : [at];
      if (!(await lockOpenMonths(tx, companyId, body.driverId, times)))
        throw conflict('MONTH_CLOSED');
      const without = old ? [old.id] : [];
      if (!(await punchOrderValid(tx, body.driverId, times, without, { kind: body.kind, at }))) {
        throw conflict('PUNCH_ORDER');
      }
      if (old) {
        await tx.shiftPunch.update({
          where: { id: old.id },
          data: { voidedAt: now, voidedById: o.userId, voidReason: body.reason },
        });
      }
      const row = await tx.shiftPunch.create({
        data: {
          companyId,
          driverId: body.driverId,
          kind: body.kind,
          at,
          source: 'OFFICE',
          createdById: o.userId,
          reason: body.reason,
          receivedAt: now,
          purgeAt: purgeAtOf(romeMonth(at)),
        },
        select: { id: true },
      });
      await audit(tx, {
        companyId,
        action: 'payroll.punch',
        entity: 'ShiftPunch',
        entityId: row.id,
        actorUserId: o.userId,
        subjectDriverId: body.driverId,
        meta: {
          kind: body.kind,
          at: at.toISOString(),
          reason: body.reason,
          replaces: old?.id ?? null,
        },
      });
      return row.id;
    });
    changed(companyId, body.driverId);
    res.status(201).json({ id });
  });

  r.post('/payroll/punches/void', manager, on, async (req, res) => {
    const companyId = companyOf(res);
    const body = parse(VoidBody, req.body);
    const ids = [...new Set(body.ids)];
    const o = officeOf(res);
    const now = nowOf(deps);
    const driverId = await deps.db.$transaction(async (tx) => {
      const rows = await tx.shiftPunch.findMany({
        where: { id: { in: ids }, companyId },
        select: { id: true, driverId: true, at: true, voidedAt: true },
      });
      if (rows.length !== ids.length) throw notFound();
      const drivers = new Set(rows.map((p) => p.driverId));
      if (drivers.size !== 1) throw badRequest('MIXED_DRIVERS');
      const driverId = rows[0]!.driverId;
      if (!(await lockDriver(tx, companyId, driverId))) throw notFound();
      if (rows.some((p) => p.voidedAt)) throw conflict('ALREADY_VOID');
      const times = rows.map((p) => p.at);
      if (!(await lockOpenMonths(tx, companyId, driverId, times))) throw conflict('MONTH_CLOSED');
      if (!(await punchOrderValid(tx, driverId, times, ids, null))) throw conflict('PUNCH_ORDER');
      const done = await tx.shiftPunch.updateMany({
        where: { id: { in: ids }, companyId, voidedAt: null },
        data: { voidedAt: now, voidedById: o.userId, voidReason: body.reason },
      });
      if (done.count !== ids.length) throw conflict('ALREADY_VOID');
      await audit(tx, {
        companyId,
        action: 'payroll.punch_void',
        entity: 'ShiftPunch',
        actorUserId: o.userId,
        subjectDriverId: driverId,
        meta: { ids, reason: body.reason },
      });
      return driverId;
    });
    changed(companyId, driverId);
    res.json({ voided: ids.length });
  });

  r.post('/payroll/adjustments', manager, on, async (req, res) => {
    const companyId = companyOf(res);
    const body = parse(AdjustmentBody, req.body);
    const o = officeOf(res);
    const month = body.date.slice(0, 7);
    const id = await deps.db.$transaction(async (tx) => {
      if (!(await lockDriver(tx, companyId, body.driverId))) throw notFound();
      if ((await lockMonth(tx, companyId, body.driverId, month)).status !== 'OPEN')
        throw conflict('MONTH_CLOSED');
      const row = await tx.workAdjustment.create({
        data: {
          companyId,
          driverId: body.driverId,
          date: new Date(`${body.date}T00:00:00Z`),
          category: body.category,
          minutes: body.minutes,
          reason: body.reason,
          createdById: o.userId,
          purgeAt: purgeAtOf(month),
        },
        select: { id: true },
      });
      await audit(tx, {
        companyId,
        action: 'payroll.adjust',
        entity: 'WorkAdjustment',
        entityId: row.id,
        actorUserId: o.userId,
        subjectDriverId: body.driverId,
        meta: {
          date: body.date,
          category: body.category,
          minutes: body.minutes,
          reason: body.reason,
        },
      });
      return row.id;
    });
    changed(companyId, body.driverId);
    res.status(201).json({ id });
  });

  r.post('/payroll/adjustments/:id/void', manager, on, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(VoidOneBody, req.body);
    const o = officeOf(res);
    const now = nowOf(deps);
    const driverId = await deps.db.$transaction(async (tx) => {
      const row = await tx.workAdjustment.findFirst({
        where: { id, companyId },
        select: { driverId: true, date: true, voidedAt: true },
      });
      if (!row) throw notFound();
      if (!(await lockDriver(tx, companyId, row.driverId))) throw notFound();
      const month = row.date.toISOString().slice(0, 7);
      if ((await lockMonth(tx, companyId, row.driverId, month)).status !== 'OPEN')
        throw conflict('MONTH_CLOSED');
      const done = await tx.workAdjustment.updateMany({
        where: { id, companyId, voidedAt: null },
        data: { voidedAt: now, voidedById: o.userId, voidReason: body.reason },
      });
      if (!done.count) throw conflict('ALREADY_VOID');
      await audit(tx, {
        companyId,
        action: 'payroll.adjust_void',
        entity: 'WorkAdjustment',
        entityId: id,
        actorUserId: o.userId,
        subjectDriverId: row.driverId,
        meta: { reason: body.reason },
      });
      return row.driverId;
    });
    changed(companyId, driverId);
    res.json({ ok: true });
  });

  return r;
}
