import { Router } from 'express';
import { romeMonth, shiftMonth, monthRange } from '../../domain/month.js';
import { withOtherWeeks } from '../../domain/worktime/limits.js';
import { dbDatesUntilMonthEnd, isoDate, lastDayOf } from '../../domain/worktime/time.js';
import type { Warning } from '../../domain/worktime/types.js';
import {
  computeWorktime,
  type DayRow,
  type WorktimeResult,
} from '../../domain/worktime/compute.js';
import { loadPayrollSettings } from '../../payroll/config.js';
import { latestSnapshot } from '../../payroll/close.js';
import { monthDrivers, worktimeInputs } from '../../payroll/data.js';
import { currentClose, parseSnapshot } from '../../payroll/snapshot.js';
import { monthOtherWeeks } from '../../payroll/driver-month.js';
import { audit, auditMany } from '../../services/audit.js';
import { notFound, uuidParam } from '../errors.js';
import { companyOf, employeesOnly, officeOf, presenzeReaders } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';
import { monthParam, presenzeOn } from './payroll.js';
import { payrollAbsenceRoutes } from './payroll-absences.js';
import { payrollCloseRoutes } from './payroll-close.js';
import { payrollEditRoutes } from './payroll-edit.js';
import { payrollExportRoutes } from './payroll-export.js';
import { payrollTrasferteRoutes } from './payroll-trasferte.js';

/** Presenze — месеците: решетката и денят на шофьора (SPEC инв. 91); затварянето е в payroll-close. */

type GridDay = Pick<DayRow, 'date' | 'workMin' | 'source' | 'absenceMin'> & { warnings: number };

const gridDays = (r: WorktimeResult): GridDay[] =>
  r.days.map((d) => ({
    date: d.date,
    workMin: d.workMin,
    source: d.source,
    // Минутите на отсъствието, без вида: решетката я виждат и MANAGER, и консултантът (инв. 92).
    absenceMin: d.absenceMin,
    warnings: d.warnings.length,
  }));

const allWarnings = (r: WorktimeResult): Warning[] => [
  ...new Set([
    ...r.warnings,
    ...r.weeks.flatMap((w) => w.warnings),
    ...r.days.flatMap((d) => d.warnings),
  ]),
];

export function payrollMonthRoutes(deps: AppDeps): Router {
  const r = Router();
  const on = presenzeOn(deps);

  r.get('/payroll/months/:month', presenzeReaders, on, async (req, res) => {
    const companyId = companyOf(res);
    const month = monthParam(req);
    const now = nowOf(deps);
    const o = officeOf(res);
    // Консултантът прави заплатите само на служителите (чл. 5, ал. 1, в) GDPR).
    const drivers = await monthDrivers(deps.db, companyId, month, employeesOnly(res));
    const ids = drivers.map((d) => d.id);
    const months = await deps.db.workMonth.findMany({
      where: { companyId, month, driverId: { in: ids } },
      select: {
        driverId: true,
        status: true,
        version: true,
        closes: { select: { version: true, json: true } },
      },
    });
    const snapshotOf = (id: string): WorktimeResult | null => {
      const m = months.find((x) => x.driverId === id);
      const c = m && m.status !== 'OPEN' ? currentClose(m) : undefined;
      return c ? parseSnapshot(c.json).result : null;
    };
    // Сметката на живо — само за отворените; затворените са от снимката, без нови заявки.
    const open = ids.filter((id) => !snapshotOf(id));
    const inputs = open.length
      ? await worktimeInputs(
          deps.db,
          companyId,
          open,
          month,
          await loadPayrollSettings(deps.db, companyId),
          now,
        )
      : new Map();
    const rows = [];
    for (const d of drivers) {
      const m = months.find((x) => x.driverId === d.id);
      const input = inputs.get(d.id);
      const result = snapshotOf(d.id) ?? (input ? computeWorktime(input) : null);
      if (!result) continue;
      rows.push({
        ...d,
        status: m?.status ?? 'OPEN',
        version: m?.version ?? 0,
        days: gridDays(result),
        totals: result.totals,
        warnings: allWarnings(result),
      });
    }
    // По ред за всеки шофьор: шофьорът вижда кой е чел неговите часове (чл. 15 GDPR).
    await auditMany(
      deps.db,
      rows.map((row) => ({
        companyId,
        action: 'payroll.read',
        entity: 'WorkMonth',
        actorUserId: o.userId,
        subjectDriverId: row.id,
        meta: { month, view: 'grid' },
      })),
    );
    res.json({
      month,
      closable: month < romeMonth(now),
      // Входът за LUL — до края на следващия месец (чл. 39, ал. 3 DL 112/2008).
      closeBy: lastDayOf(shiftMonth(month, 1)),
      drivers: rows,
    });
  });

  r.get('/payroll/drivers/:id/months/:month', presenzeReaders, on, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const month = monthParam(req);
    const driver = await deps.db.driver.findFirst({
      where: { id, companyId },
      select: { id: true, firstName: true, lastName: true, payrollCode: true, employment: true },
    });
    if (!driver || (employeesOnly(res) && driver.employment !== 'EMPLOYEE')) {
      throw notFound();
    }
    const settings = await loadPayrollSettings(deps.db, companyId);
    const { from, to } = monthRange(month);
    const [m, punches, adjustments] = await Promise.all([
      deps.db.workMonth.findUnique({
        where: { driverId_month: { driverId: id, month } },
        select: {
          status: true,
          version: true,
          closedAt: true,
          confirmedAt: true,
          otherEmployer: true,
          disputedAt: true,
          disputeNote: true,
          reopenedAt: true,
          reopenReason: true,
          closes: {
            select: { version: true, sha256: true, closedAt: true },
            orderBy: { version: 'asc' },
          },
        },
      }),
      deps.db.shiftPunch.findMany({
        where: {
          companyId,
          driverId: id,
          at: { gte: new Date(from.getTime() - 86_400_000), lt: to },
        },
        select: {
          id: true,
          kind: true,
          at: true,
          source: true,
          reason: true,
          receivedAt: true,
          voidedAt: true,
          voidReason: true,
        },
        orderBy: [{ at: 'asc' }, { receivedAt: 'asc' }],
      }),
      deps.db.workAdjustment.findMany({
        where: {
          companyId,
          driverId: id,
          date: dbDatesUntilMonthEnd(month),
        },
        select: {
          id: true,
          date: true,
          category: true,
          minutes: true,
          reason: true,
          createdAt: true,
          voidedAt: true,
        },
        orderBy: { date: 'asc' },
      }),
    ]);
    const closed =
      m && m.status !== 'OPEN' ? await latestSnapshot(deps.db, companyId, id, month) : null;
    // Затворен месец: снимката, а часовете при друг работодател (обявени след затварянето) — до седмиците.
    const other = closed
      ? Object.fromEntries(
          (await monthOtherWeeks(deps.db, companyId, id, month)).map((w) => [w.monday, w.minutes]),
        )
      : {};
    const input = closed
      ? null
      : (await worktimeInputs(deps.db, companyId, [id], month, settings, nowOf(deps))).get(id);
    const result = closed
      ? { ...closed.snapshot.result, weeks: withOtherWeeks(closed.snapshot.result.weeks, other) }
      : input
        ? computeWorktime(input)
        : null;
    await audit(deps.db, {
      companyId,
      action: 'payroll.read',
      entity: 'WorkMonth',
      actorUserId: officeOf(res).userId,
      subjectDriverId: id,
      meta: { month },
    });
    res.json({
      driver,
      month,
      status: m?.status ?? 'OPEN',
      version: m?.version ?? 0,
      result,
      punches: punches.map(({ voidedAt, ...p }) => ({ ...p, voided: voidedAt !== null, voidedAt })),
      adjustments: adjustments.map(({ voidedAt, date, ...a }) => ({
        ...a,
        date: isoDate(date),
        voided: voidedAt !== null,
      })),
      closes: m?.closes ?? [],
      confirmation: m
        ? {
            confirmedAt: m.confirmedAt,
            otherEmployer: m.otherEmployer,
            disputedAt: m.disputedAt,
            disputeNote: m.disputeNote,
            reopenedAt: m.reopenedAt,
            reopenReason: m.reopenReason,
          }
        : null,
    });
  });

  r.use(payrollCloseRoutes(deps, on));
  r.use(payrollEditRoutes(deps, on));
  r.use(payrollExportRoutes(deps, on));
  r.use(payrollAbsenceRoutes(deps, on));
  r.use(payrollTrasferteRoutes(deps, on));
  return r;
}
