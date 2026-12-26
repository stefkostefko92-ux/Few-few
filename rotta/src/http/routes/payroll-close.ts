import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { monthRange, romeMonth } from '../../domain/month.js';
import { loadPayrollSettings } from '../../payroll/config.js';
import { closeDriverMonth, latestSnapshot } from '../../payroll/close.js';
import { lockMonth, monthDrivers } from '../../payroll/data.js';
import { audit } from '../../services/audit.js';
import { RETAIN_DAYS } from '../../tacho/store.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireExactly, requireRole } from '../guards.js';
import { driverEventsOf, nowOf, type AppDeps } from '../deps.js';
import { monthParam } from './payroll.js';

/** Presenze — затварянето на месеца и повторното отваряне (SPEC инв. 91). */

const ReopenBody = z.strictObject({ reason: z.string().trim().min(3).max(300) });
const DAY_MS = 86_400_000;

export function payrollCloseRoutes(deps: AppDeps, on: RequestHandler): Router {
  const r = Router();

  r.post('/payroll/months/:month/close', requireRole('ADMIN'), on, async (req, res) => {
    const companyId = companyOf(res);
    const month = monthParam(req);
    const o = officeOf(res);
    const now = nowOf(deps);
    if (month >= romeMonth(now)) throw conflict('MONTH_NOT_OVER');
    const settings = await loadPayrollSettings(deps.db, companyId);
    const drivers = await monthDrivers(deps.db, companyId, month, true);
    const closed: string[] = [];
    for (const d of drivers) {
      const ok = await deps.db.$transaction(
        (tx) => closeDriverMonth(tx, companyId, d, month, settings, o.userId, now),
        { timeout: 30_000 },
      );
      if (ok) closed.push(d.id);
    }
    // Телефонът показва „Conferma il mese“ веднага (инв. 79).
    if (closed.length) driverEventsOf(deps).signal(companyId, closed);
    res.json({ month, closed: closed.length, skipped: drivers.length - closed.length });
  });

  r.post(
    '/payroll/drivers/:id/months/:month/reopen',
    requireExactly('OWNER'),
    on,
    async (req, res) => {
      const companyId = companyOf(res);
      const id = uuidParam(req);
      const month = monthParam(req);
      const body = parse(ReopenBody, req.body);
      const o = officeOf(res);
      const now = nowOf(deps);
      if (!(await deps.db.driver.findFirst({ where: { id, companyId }, select: { id: true } })))
        throw notFound();
      // Дейностите от тахографа се пазят 395 дни: новото затваряне на по-стар месец би броило без тях (чл. 5,
      // ал. 1, г) GDPR — точност). Месец само с отметки и поправки се отваря винаги.
      const last = await latestSnapshot(deps.db, companyId, id, month);
      const usedTacho = last?.snapshot.result.days.some(
        (d) => d.source === 'TACHO' || d.source === 'MIXED',
      );
      if (usedTacho && monthRange(month).from.getTime() < now.getTime() - RETAIN_DAYS * DAY_MS) {
        throw conflict('TACHO_EXPIRED');
      }
      await deps.db.$transaction(async (tx) => {
        const m = await lockMonth(tx, companyId, id, month);
        if (m.status === 'OPEN') throw conflict('NOT_CLOSED');
        await tx.workMonth.update({
          where: { id: m.id },
          data: {
            status: 'OPEN',
            reopenedAt: now,
            reopenedById: o.userId,
            reopenReason: body.reason,
          },
        });
        await audit(tx, {
          companyId,
          action: 'payroll.reopen',
          entity: 'WorkMonth',
          entityId: m.id,
          actorUserId: o.userId,
          subjectDriverId: id,
          meta: { month, version: m.version, from: m.status },
        });
      });
      driverEventsOf(deps).signal(companyId, [id]);
      res.json({ ok: true });
    },
  );

  return r;
}
