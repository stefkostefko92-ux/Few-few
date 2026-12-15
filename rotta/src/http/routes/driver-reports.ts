import { Router } from 'express';
import {
  ReportQuery,
  decodeCursor,
  listReports,
  openReports,
  takeReport,
} from '../../services/driver-reports.js';
import { HttpError, badRequest, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { eventsOf, nowOf, type AppDeps } from '../deps.js';

/**
 * „Segnalazioni“ (SPEC инв. 81): всяка роля в офиса чете; DISPATCHER и нагоре поема. Обхватът е фирмата от сесията —
 * чужд сигнал е 404.
 */
export function driverReportRoutes(deps: AppDeps): Router {
  const r = Router();
  const events = eventsOf(deps);

  r.get('/reports', requireRole('VIEWER'), async (req, res) => {
    const q = parse(ReportQuery, req.query);
    const cursor = q.cursor === undefined ? null : decodeCursor(q.cursor);
    if (q.cursor !== undefined && !cursor) throw badRequest('BAD_CURSOR');
    res.json(await listReports(deps.db, companyOf(res), q, cursor));
  });

  r.get('/reports/summary', requireRole('VIEWER'), async (_req, res) => {
    res.json({ open: await openReports(deps.db, companyOf(res)) });
  });

  r.post('/reports/:id/take', requireRole('DISPATCHER'), async (req, res) => {
    const id = uuidParam(req);
    const companyId = companyOf(res);
    const out = await takeReport(deps.db, companyId, id, officeOf(res).userId, nowOf(deps));
    if (out === 'NOT_FOUND') throw notFound();
    if (out === 'ALREADY_TAKEN') throw new HttpError(409, 'ALREADY_TAKEN');
    // Изскачащият прозорец изчезва във всички раздели на офиса (инв. 47 — само сигнал). `taken` казва, че не е нов:
    // по реда на четенията клиентът не може да го познае надеждно (ревюто на Кодаджията, 03.12.2026).
    events.emit(companyId, { type: 'report', reportId: id, taken: true });
    res.json({ ok: true });
  });

  return r;
}
