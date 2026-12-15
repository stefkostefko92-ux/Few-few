import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { planStopOrder } from '../../services/stop-order.js';
import { notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, settingsOf, type AppDeps } from '../deps.js';

/**
 * „Ottimizza l’ordine“ (SPEC инв. 99): предложение за реда на спирките, без запис. Редът се сменя само когато
 * диспечерът го приеме в редактора и запише курса (`PUT /trips/:id`).
 */

const OptimizeBody = z.strictObject({ order: z.array(z.uuid()).max(500).optional() });

export function tripOptimizeRoutes(deps: AppDeps): Router {
  const r = Router();
  // Сметката до 98 спирки държи процеса до около секунда, плюс матрица в OSRM: до 20 предложения в минута на човек.
  const limiter = rateLimit({
    windowMs: 60_000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (_req, res) => officeOf(res).userId,
    handler: (_req, res) => {
      res.status(429).json({ error: 'RATE_LIMITED' });
    },
  });

  r.post('/trips/:id/optimize', requireRole('DISPATCHER'), limiter, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(OptimizeBody, req.body ?? {});
    const trip = await deps.db.trip.findFirst({
      where: { id, companyId },
      include: { stops: { orderBy: { seq: 'asc' } } },
    });
    if (!trip) throw notFound();
    const osrmUrl = (await settingsOf(deps).routing()).osrmUrl;
    res.json({ plan: await planStopOrder(trip, osrmUrl, nowOf(deps), body.order) });
  });

  return r;
}
