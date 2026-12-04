import { Router } from 'express';
import { romeDate } from '../../domain/deadlines.js';
import { romeDayStart } from '../../domain/worktime/time.js';
import { nextAllowed } from '../../domain/worktime/punches.js';
import { latestSnapshot } from '../../payroll/close.js';
import { loadPayrollSettings } from '../../payroll/config.js';
import { computeFor, worktimeInputs } from '../../payroll/data.js';
import { HOURS_INFO_VERSION } from '../../services/shift.js';
import { notFound } from '../errors.js';
import { deviceOf, deviceSession } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';
import { monthParam } from './payroll.js';
import { monthPdf } from './payroll-export.js';

/**
 * Часовете на шофьора в приложението (SPEC инв. 91): само своите — месецът по дни, днешните отметки и коя може да е
 * следващата, и състоянието на потвърждението. Копието на месеца в PDF се сваля винаги, щом месецът е затворен
 * (чл. 8, ал. 2 D.Lgs. 234/2007; CCNL чл. 11, ал. 8) — и при оспорен.
 */
export function driverHoursRoutes(deps: AppDeps): Router {
  const r = Router();
  const auth = deviceSession(deps);

  r.get('/hours/:month', auth, async (req, res) => {
    const dev = deviceOf(res);
    const month = monthParam(req);
    const settings = await loadPayrollSettings(deps.db, dev.companyId);
    if (!settings.enabled || !settings.useApp) {
      res.json({ enabled: false });
      return;
    }
    const now = nowOf(deps);
    const today = romeDate(now);
    const [driver, m, last, todays] = await Promise.all([
      deps.db.driver.findFirst({
        where: { id: dev.driverId, companyId: dev.companyId },
        select: { hoursInfoVersion: true },
      }),
      deps.db.workMonth.findUnique({
        where: { driverId_month: { driverId: dev.driverId, month } },
        select: {
          status: true,
          version: true,
          confirmedAt: true,
          otherEmployer: true,
          disputedAt: true,
        },
      }),
      deps.db.shiftPunch.findFirst({
        where: { driverId: dev.driverId, companyId: dev.companyId, voidedAt: null },
        orderBy: [{ at: 'desc' }, { receivedAt: 'desc' }],
        select: { kind: true, at: true },
      }),
      deps.db.shiftPunch.findMany({
        where: {
          driverId: dev.driverId,
          companyId: dev.companyId,
          voidedAt: null,
          at: { gte: romeDayStart(today) },
        },
        orderBy: [{ at: 'asc' }, { receivedAt: 'asc' }],
        select: { kind: true, at: true, source: true },
      }),
    ]);
    if (!driver) throw notFound();
    const closed =
      m && m.status !== 'OPEN'
        ? await latestSnapshot(deps.db, dev.companyId, dev.driverId, month)
        : null;
    const input = closed
      ? null
      : (await worktimeInputs(deps.db, dev.companyId, [dev.driverId], month, settings, now)).get(
          dev.driverId,
        );
    const result = closed ? closed.snapshot.result : input ? computeFor(input) : null;
    res.json({
      enabled: true,
      infoVersion: HOURS_INFO_VERSION,
      infoAcknowledged: driver.hoursInfoVersion === HOURS_INFO_VERSION,
      month,
      status: m?.status ?? 'OPEN',
      version: m?.version ?? 0,
      confirmedAt: m?.confirmedAt ?? null,
      otherEmployer: m?.otherEmployer ?? null,
      disputedAt: m?.disputedAt ?? null,
      days: result?.days ?? [],
      totals: result?.totals ?? null,
      today: todays,
      lastPunch: last,
      nextAllowed: nextAllowed(last?.kind ?? null),
    });
  });

  r.get('/hours/:month/pdf', auth, async (req, res) => {
    const dev = deviceOf(res);
    const month = monthParam(req);
    const pdf = await monthPdf(deps, dev.companyId, dev.driverId, month, nowOf(deps));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ore-${month}-${pdf.version}.pdf"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(pdf.body);
  });

  return r;
}
