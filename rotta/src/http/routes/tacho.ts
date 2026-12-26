import express, { Router } from 'express';
import { z } from 'zod';
import { audit } from '../../services/audit.js';
import { CardFileError } from '../../tacho/card.js';
import { analyze } from '../../tacho/hos.js';
import { AlreadyImported, importCard, readTachoFile } from '../../tacho/store.js';
import { badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Тахографът в офиса (SPEC инв. 69): MANAGER+ внася файла от картата на шофьор, вижда времената по дни и
 * възможните нарушения (ориентировъчно) и сваля оригиналния файл. Всяко четене на времената е в одита.
 */
const UploadQuery = z.strictObject({
  driverId: z.uuid(),
  name: z
    .string()
    .trim()
    .max(120)
    .regex(/^[\w .()-]+$/)
    .default('carta.ddd'),
});
const Range = z
  .strictObject({ from: z.iso.date(), to: z.iso.date() })
  .refine(
    (r) => r.from <= r.to && Date.parse(r.to) - Date.parse(r.from) <= 62 * 86_400_000,
    'RANGE',
  );
const DAY = 86_400_000;

export function tachoRoutes(deps: AppDeps): Router {
  const r = Router();
  const mgr = requireRole('MANAGER');

  const driverOf = async (companyId: string, id: string) => {
    const d = await deps.db.driver.findFirst({ where: { id, companyId } });
    if (!d) throw notFound();
    return d;
  };

  r.post('/tacho/files', mgr, express.raw({ type: () => true, limit: '2mb' }), async (req, res) => {
    const companyId = companyOf(res);
    const q = parse(UploadQuery, req.query);
    await driverOf(companyId, q.driverId);
    const data: unknown = req.body;
    if (!Buffer.isBuffer(data) || data.length === 0) throw badRequest('NOT_DRIVER_CARD');
    try {
      const out = await importCard(deps, {
        companyId,
        driverId: q.driverId,
        userId: officeOf(res).userId,
        fileName: q.name,
        data,
        now: nowOf(deps),
      });
      res.status(201).json({
        id: out.id,
        activities: out.activities,
        nameMatches: out.nameMatches,
        cardNumber: out.card.cardNumber,
        holder: [out.card.firstNames, out.card.surname].filter(Boolean).join(' ') || null,
        expiry: out.card.expiry,
        periodFrom: out.card.activities[0]?.start ?? null,
        periodTo: out.card.activities.at(-1)?.end ?? null,
      });
    } catch (e) {
      if (e instanceof CardFileError)
        throw badRequest(e.code === 'NOT_DRIVER_CARD' ? 'NOT_DRIVER_CARD' : 'CARD_FILE');
      if (e instanceof AlreadyImported) throw conflict('ALREADY_IMPORTED');
      throw e;
    }
  });

  r.get('/tacho/files', mgr, async (req, res) => {
    const companyId = companyOf(res);
    const { driverId } = parse(z.strictObject({ driverId: z.uuid().optional() }), req.query);
    const files = await deps.db.tachoFile.findMany({
      where: { companyId, ...(driverId ? { driverId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        driverId: true,
        fileName: true,
        cardNumber: true,
        generation: true,
        downloadedAt: true,
        periodFrom: true,
        periodTo: true,
        createdAt: true,
      },
    });
    res.json({ files });
  });

  r.get('/tacho/files/:id/download', mgr, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const f = await deps.db.tachoFile.findFirst({ where: { id, companyId } });
    if (!f) throw notFound();
    const data = await readTachoFile(deps.config, f);
    await audit(deps.db, {
      companyId,
      action: 'tacho.download',
      entity: 'TachoFile',
      entityId: id,
      actorUserId: officeOf(res).userId,
      subjectDriverId: f.driverId,
    });
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${f.fileName.replace(/"/g, '')}"`);
    res.send(data);
  });

  r.get('/tacho/drivers/:id', mgr, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const range = parse(Range, req.query);
    await driverOf(companyId, id);
    const from = Date.parse(`${range.from}T00:00:00Z`);
    const to = Date.parse(`${range.to}T00:00:00Z`) + DAY;
    // Контекст около периода: почивките и седмиците започват преди него.
    const rows = await deps.db.tachoActivity.findMany({
      where: {
        driverId: id,
        companyId,
        end: { gt: new Date(from - 15 * DAY) },
        start: { lt: new Date(to + DAY) },
      },
      orderBy: { start: 'asc' },
    });
    const all = rows.map((a) => ({ start: a.start, end: a.end, kind: a.kind, crew: a.crew }));
    const { days, infringements } = analyze(all);
    const inside = (t: number) => t >= from && t < to;
    await audit(deps.db, {
      companyId,
      action: 'tacho.read',
      entity: 'Driver',
      entityId: id,
      actorUserId: officeOf(res).userId,
      subjectDriverId: id,
      meta: range,
    });
    const last = await deps.db.tachoFile.findFirst({
      where: { driverId: id, companyId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, downloadedAt: true },
    });
    res.json({
      days: days.filter((d) => d.date >= range.from && d.date <= range.to),
      infringements: infringements.filter((i) => inside(Date.parse(i.at))),
      activities: all
        .filter((a) => a.end.getTime() > from && a.start.getTime() < to)
        .map((a) => ({ start: a.start, end: a.end, kind: a.kind })),
      lastImport: last,
    });
  });

  return r;
}
