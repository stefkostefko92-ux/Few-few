import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { audit } from '../../services/audit.js';
import { Reauth } from '../../settings/schema.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import { officeOf, requirePlatformAdmin } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Мастър панелът → „Accise gasolio“ (SPEC инв. 103): сумата за възстановяване на 1000 литра по подпериод от
 * информатива на ADM, преписана ръчно. Никога автоматично и никога твърдо в кода; периодите не се застъпват
 * (EXCLUDE в базата).
 */

const Body = z
  .strictObject({
    fromDate: z.iso.date(),
    toDate: z.iso.date(),
    centsPer1000L: z.number().int().min(1).max(100_000),
    admProtocol: z.string().trim().min(1).max(60),
    publishedOn: z.iso.date(),
    sourceUrl: z
      .url({ protocol: /^https$/ })
      .max(500)
      .refine((u) => u.startsWith('https://'), { message: 'HTTPS_ONLY' }),
    ...Reauth.shape,
  })
  .refine((b) => b.fromDate <= b.toDate, { path: ['toDate'], message: 'BEFORE_FROM' });

type Row = Prisma.ExciseRefundRateGetPayload<object>;
const day = (d: Date) => d.toISOString().slice(0, 10);
const view = (r: Row) => ({
  id: r.id,
  fromDate: day(r.fromDate),
  toDate: day(r.toDate),
  centsPer1000L: r.centsPer1000L,
  admProtocol: r.admProtocol,
  publishedOn: day(r.publishedOn),
  sourceUrl: r.sourceUrl,
});
const isOverlap = (e: unknown): boolean =>
  e instanceof Error && /ExciseRefundRate_no_overlap|23P01/.test(e.message);

export function masterExciseRoutes(deps: AppDeps): Router {
  const r = Router();
  r.use('/master/excise-rates', requirePlatformAdmin);

  r.get('/master/excise-rates', async (_req, res) => {
    const rows = await deps.db.exciseRefundRate.findMany({ orderBy: { fromDate: 'desc' } });
    res.json({ items: rows.map(view) });
  });

  r.post('/master/excise-rates', async (req, res) => {
    const { password, totpCode, ...b } = parse(Body, req.body);
    const userId = officeOf(res).userId;
    await requireReauth(deps.db, deps.config.totpKey, userId, password, totpCode, nowOf(deps));
    try {
      const row = await deps.db.$transaction(async (tx) => {
        const saved = await tx.exciseRefundRate.create({
          data: {
            fromDate: new Date(`${b.fromDate}T00:00:00Z`),
            toDate: new Date(`${b.toDate}T00:00:00Z`),
            centsPer1000L: b.centsPer1000L,
            admProtocol: b.admProtocol,
            publishedOn: new Date(`${b.publishedOn}T00:00:00Z`),
            sourceUrl: b.sourceUrl,
            updatedById: userId,
          },
        });
        await audit(tx, {
          companyId: null,
          action: 'excise_rate.set',
          entity: 'ExciseRefundRate',
          entityId: saved.id,
          actorUserId: userId,
          meta: { ...b },
        });
        return saved;
      });
      res.status(201).json({ item: view(row) });
    } catch (e) {
      if (isOverlap(e)) throw conflict('RATE_OVERLAP');
      throw e;
    }
  });

  r.delete('/master/excise-rates/:id', async (req, res) => {
    const id = uuidParam(req);
    const { password, totpCode } = parse(Reauth, req.body ?? {});
    const userId = officeOf(res).userId;
    await requireReauth(deps.db, deps.config.totpKey, userId, password, totpCode, nowOf(deps));
    await deps.db.$transaction(async (tx) => {
      const found = await tx.exciseRefundRate.findUnique({ where: { id } });
      if (!found) throw notFound();
      await tx.exciseRefundRate.delete({ where: { id } });
      await audit(tx, {
        companyId: null,
        action: 'excise_rate.delete',
        entity: 'ExciseRefundRate',
        entityId: id,
        actorUserId: userId,
        meta: {
          fromDate: day(found.fromDate),
          toDate: day(found.toDate),
          centsPer1000L: found.centsPer1000L,
        },
      });
    });
    res.json({ ok: true });
  });

  return r;
}
