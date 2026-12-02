import { Router } from 'express';
import { z } from 'zod';
import { historyRow, historySelect } from '../../services/odometer.js';
import { badRequest, parse } from '../errors.js';
import { companyOf, deviceOf, deviceSession, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/** История на шофьора и отчет за км за офиса (SPEC инв. 60). */

const DAYS = 90;
/** До 92 календарни дни с двата края (`to` влиза); най-много MAX_ROWS курса, иначе `truncated`. */
const MAX_RANGE_DAYS = 92;
const MAX_ROWS = 5000;
const day = z.iso.date();
const RangeQuery = z.object({ from: day, to: day });

export function driverHistoryRoutes(deps: AppDeps): Router {
  const r = Router();
  r.get('/trip-history', deviceSession(deps), async (_req, res) => {
    const dev = deviceOf(res);
    const since = new Date(nowOf(deps).getTime() - DAYS * 86_400_000);
    const trips = await deps.db.trip.findMany({
      where: { companyId: dev.companyId, driverId: dev.driverId, date: { gte: since } },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 200,
      select: historySelect,
    });
    res.json({ trips: trips.map(historyRow) });
  });
  return r;
}

export function reportRoutes(deps: AppDeps): Router {
  const r = Router();
  r.get('/reports/km', requireRole('MANAGER'), async (req, res) => {
    const q = parse(RangeQuery, req.query);
    const from = new Date(`${q.from}T00:00:00.000Z`);
    const to = new Date(`${q.to}T00:00:00.000Z`);
    const days = (to.getTime() - from.getTime()) / 86_400_000;
    if (days < 0 || days + 1 > MAX_RANGE_DAYS) throw badRequest('RANGE');
    const trips = await deps.db.trip.findMany({
      where: { companyId: companyOf(res), date: { gte: from, lte: to } },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      take: MAX_ROWS + 1,
      select: {
        ...historySelect,
        driver: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    res.json({
      trips: trips.slice(0, MAX_ROWS).map((t) => ({ ...historyRow(t), driver: t.driver })),
      truncated: trips.length > MAX_ROWS,
    });
  });
  return r;
}
