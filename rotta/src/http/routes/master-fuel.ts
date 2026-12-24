import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { FUEL_CLASSES } from '../../domain/fuel-class.js';
import { audit } from '../../services/audit.js';
import { Reauth } from '../../settings/schema.js';
import { notFound, parse, uuidParam } from '../errors.js';
import { officeOf, requirePlatformAdmin } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Мастър панелът → „Carburante MIT“ (SPEC инв. 90): минималният и максималният процент на горивото по тримесечие
 * и клас, преписани ръчно от публикацията на MIT (чл. 83-bis, ал. 5-bis DL 112/2008). Никога автоматично.
 */

const bp = z.number().int().min(0).max(10_000);
const Body = z
  .strictObject({
    year: z.number().int().min(2026).max(2100),
    quarter: z.number().int().min(1).max(4),
    fuelClass: z.enum(FUEL_CLASSES),
    minBp: bp,
    maxBp: bp,
    // zod приема и „HTTPS://…“, и „https:host“; CHECK-ът в базата иска буквално „https://“.
    sourceUrl: z
      .url({ protocol: /^https$/ })
      .max(500)
      .refine((u) => u.startsWith('https://'), { message: 'HTTPS_ONLY' }),
    publishedOn: z.iso.date(),
    ...Reauth.shape,
  })
  .refine((b) => b.minBp <= b.maxBp, { path: ['minBp'], message: 'MIN_ABOVE_MAX' });

type Row = Prisma.FuelIncidenceGetPayload<object>;
const view = (r: Row) => ({
  id: r.id,
  year: r.year,
  quarter: r.quarter,
  fuelClass: r.fuelClass,
  minBp: r.minBp,
  maxBp: r.maxBp,
  sourceUrl: r.sourceUrl,
  publishedOn: r.publishedOn.toISOString().slice(0, 10),
  updatedAt: r.updatedAt.toISOString(),
});

export function masterFuelRoutes(deps: AppDeps): Router {
  const r = Router();
  r.use('/master/fuel-incidence', requirePlatformAdmin);

  r.get('/master/fuel-incidence', async (_req, res) => {
    const rows = await deps.db.fuelIncidence.findMany({
      orderBy: [{ year: 'desc' }, { quarter: 'desc' }, { fuelClass: 'asc' }],
    });
    res.json({ items: rows.map(view) });
  });

  /** Запис или замяна по година, тримесечие и клас. */
  r.put('/master/fuel-incidence', async (req, res) => {
    const { password, totpCode, ...b } = parse(Body, req.body);
    const userId = officeOf(res).userId;
    await requireReauth(deps.db, deps.config.totpKey, userId, password, totpCode, nowOf(deps));
    const data = {
      minBp: b.minBp,
      maxBp: b.maxBp,
      sourceUrl: b.sourceUrl,
      publishedOn: new Date(`${b.publishedOn}T00:00:00Z`),
      updatedById: userId,
    };
    const row = await deps.db.$transaction(async (tx) => {
      const saved = await tx.fuelIncidence.upsert({
        where: {
          year_quarter_fuelClass: { year: b.year, quarter: b.quarter, fuelClass: b.fuelClass },
        },
        create: { year: b.year, quarter: b.quarter, fuelClass: b.fuelClass, ...data },
        update: data,
      });
      await audit(tx, {
        companyId: null,
        action: 'fuel_incidence.set',
        entity: 'FuelIncidence',
        entityId: saved.id,
        actorUserId: userId,
        meta: { ...b },
      });
      return saved;
    });
    res.json({ item: view(row) });
  });

  r.delete('/master/fuel-incidence/:id', async (req, res) => {
    const id = uuidParam(req);
    const { password, totpCode } = parse(Reauth, req.body ?? {});
    const userId = officeOf(res).userId;
    await requireReauth(deps.db, deps.config.totpKey, userId, password, totpCode, nowOf(deps));
    await deps.db.$transaction(async (tx) => {
      const found = await tx.fuelIncidence.findUnique({ where: { id } });
      if (!found) throw notFound();
      await tx.fuelIncidence.delete({ where: { id } });
      await audit(tx, {
        companyId: null,
        action: 'fuel_incidence.delete',
        entity: 'FuelIncidence',
        entityId: id,
        actorUserId: userId,
        meta: {
          year: found.year,
          quarter: found.quarter,
          fuelClass: found.fuelClass,
          minBp: found.minBp,
          maxBp: found.maxBp,
        },
      });
    });
    res.json({ ok: true });
  });

  return r;
}
