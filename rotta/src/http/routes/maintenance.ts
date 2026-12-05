import express, { Router } from 'express';
import { z } from 'zod';
import { romeDate } from '../../domain/deadlines.js';
import { MAINTENANCE_KINDS } from '../../domain/maintenance.js';
import { centsSchema } from '../../domain/money.js';
import { audit } from '../../services/audit.js';
import {
  addMaintenancePhoto,
  assertLinkableReport,
  deleteMaintenanceRecord,
  deleteMaintenancePhoto,
  maintenanceInclude,
  maintenanceView,
  ownedRecord,
} from '../../services/maintenance-records.js';
import { HttpError, badRequest, conflictOnUnique, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';
import { assertFiles, imageError, sendImage } from './files.js';

/**
 * Сервизът (SPEC инв. 94): MANAGER и нагоре четат и пишат (сумите са като в маржа). Субектът е точно един камион
 * или ремарке от фирмата; записът няма шофьор. Снимките се четат само през записа.
 */

const day = z.iso.date();
const workshop = z
  .string()
  .trim()
  .max(120)
  .nullable()
  .optional()
  .transform((v) => (v === '' ? null : v));
const fields = {
  kind: z.enum(MAINTENANCE_KINDS),
  performedOn: day,
  description: z.string().trim().min(1).max(500),
  workshop,
  costCents: centsSchema.nullable().optional(),
  odometerKm: z.number().int().min(0).max(9_999_999).nullable().optional(),
};
const CreateBody = z
  .strictObject({
    ...fields,
    vehicleId: z.uuid().optional(),
    trailerId: z.uuid().optional(),
    reportId: z.uuid().optional(),
  })
  .refine((b) => Boolean(b.vehicleId) !== Boolean(b.trailerId), 'SUBJECT');
const PatchBody = z.strictObject({
  kind: fields.kind.optional(),
  performedOn: day.optional(),
  description: fields.description.optional(),
  workshop,
  costCents: fields.costCents,
  odometerKm: fields.odometerKm,
});
const ListQuery = z.object({
  vehicleId: z.uuid().optional(),
  trailerId: z.uuid().optional(),
  from: day.optional(),
  to: day.optional(),
});
const MAX_ROWS = 500;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);

export function maintenanceRoutes(deps: AppDeps): Router {
  const r = Router();
  const MIN = requireRole('MANAGER');
  const raw = express.raw({ type: () => true, limit: deps.config.maxImageBytes });
  const notFuture = (d: string | undefined) => {
    if (d && d > romeDate(nowOf(deps))) throw badRequest('FUTURE_DATE');
  };

  r.get('/maintenance', MIN, async (req, res) => {
    const q = parse(ListQuery, req.query);
    const rows = await deps.db.maintenanceRecord.findMany({
      where: {
        companyId: companyOf(res),
        ...(q.vehicleId ? { vehicleId: q.vehicleId } : {}),
        ...(q.trailerId ? { trailerId: q.trailerId } : {}),
        ...(q.from || q.to
          ? {
              performedOn: {
                ...(q.from ? { gte: asDate(q.from) } : {}),
                ...(q.to ? { lte: asDate(q.to) } : {}),
              },
            }
          : {}),
      },
      orderBy: [{ performedOn: 'desc' }, { createdAt: 'desc' }],
      take: MAX_ROWS,
      include: maintenanceInclude,
    });
    res.json({ items: rows.map(maintenanceView), truncated: rows.length === MAX_ROWS });
  });

  r.post('/maintenance', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const b = parse(CreateBody, req.body);
    notFuture(b.performedOn);
    if (b.trailerId && b.odometerKm != null) throw badRequest('KM_VEHICLE_ONLY');
    const owner = b.vehicleId
      ? await deps.db.vehicle.findFirst({ where: { companyId, id: b.vehicleId } })
      : await deps.db.trailer.findFirst({ where: { companyId, id: b.trailerId! } });
    if (!owner) throw notFound();
    if (b.reportId) await assertLinkableReport(deps.db, companyId, b.reportId);
    const userId = officeOf(res).userId;
    const row = await deps.db
      .$transaction(async (tx) => {
        const created = await tx.maintenanceRecord.create({
          data: {
            companyId,
            vehicleId: b.vehicleId ?? null,
            trailerId: b.trailerId ?? null,
            reportId: b.reportId ?? null,
            kind: b.kind,
            performedOn: asDate(b.performedOn),
            description: b.description,
            workshop: b.workshop ?? null,
            costCents: b.costCents ?? null,
            odometerKm: b.odometerKm ?? null,
            createdById: userId,
          },
          include: maintenanceInclude,
        });
        // Без описанието и сумата (инв. 94): одитът казва кой и кога, не какво е платено.
        await audit(tx, {
          companyId,
          action: 'maintenance.create',
          entity: 'MaintenanceRecord',
          entityId: created.id,
          actorUserId: userId,
          meta: {
            kind: b.kind,
            subject: b.vehicleId ? 'VEHICLE' : 'TRAILER',
            subjectId: owner.id,
            performedOn: b.performedOn,
            ...(b.reportId ? { reportId: b.reportId } : {}),
          },
        });
        return created;
      })
      .catch(conflictOnUnique('REPORT_LINKED'));
    res.status(201).json({ item: maintenanceView(row) });
  });

  r.patch('/maintenance/:id', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const b = parse(PatchBody, req.body);
    notFuture(b.performedOn);
    const current = await ownedRecord(deps.db, companyId, id);
    if (!current.vehicleId && b.odometerKm != null) throw badRequest('KM_VEHICLE_ONLY');
    await deps.db.$transaction(async (tx) => {
      const { count } = await tx.maintenanceRecord.updateMany({
        where: { id, companyId },
        data: {
          ...(b.kind ? { kind: b.kind } : {}),
          ...(b.performedOn ? { performedOn: asDate(b.performedOn) } : {}),
          ...(b.description ? { description: b.description } : {}),
          ...(b.workshop !== undefined ? { workshop: b.workshop } : {}),
          ...(b.costCents !== undefined ? { costCents: b.costCents } : {}),
          ...(b.odometerKm !== undefined ? { odometerKm: b.odometerKm } : {}),
        },
      });
      // Изтрит междувременно → 404, не 500.
      if (count === 0) throw notFound();
      await audit(tx, {
        companyId,
        action: 'maintenance.update',
        entity: 'MaintenanceRecord',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { fields: Object.keys(b).sort() },
      });
    });
    res.json({ ok: true });
  });

  r.delete('/maintenance/:id', MIN, async (req, res) => {
    await deleteMaintenanceRecord(deps.db, deps.config, {
      companyId: companyOf(res),
      recordId: uuidParam(req),
      userId: officeOf(res).userId,
    });
    res.json({ ok: true });
  });

  r.post('/maintenance/:id/photos', MIN, raw, async (req, res) => {
    assertFiles(res);
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'EMPTY_BODY');
    const stored = await addMaintenancePhoto(deps.db, deps.config, {
      companyId: companyOf(res),
      recordId: uuidParam(req),
      userId: officeOf(res).userId,
      raw: req.body,
    }).catch(imageError);
    res.status(201).json({ id: stored.id });
  });

  r.get('/maintenance/:id/photos/:photoId', MIN, async (req, res) => {
    assertFiles(res);
    const att = await deps.db.attachment.findFirst({
      where: {
        id: uuidParam(req, 'photoId'),
        companyId: companyOf(res),
        maintenanceId: uuidParam(req),
      },
    });
    if (!att) throw notFound();
    await sendImage(deps, res, att);
  });

  r.delete('/maintenance/:id/photos/:photoId', MIN, async (req, res) => {
    await deleteMaintenancePhoto(deps.db, deps.config, {
      companyId: companyOf(res),
      recordId: uuidParam(req),
      photoId: uuidParam(req, 'photoId'),
      userId: officeOf(res).userId,
    });
    res.json({ ok: true });
  });

  return r;
}
