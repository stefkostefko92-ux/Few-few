import { Router } from 'express';
import { z } from 'zod';
import { monthRange, romeMonth, shiftMonth } from '../../domain/month.js';
import { lastDayOf } from '../../domain/worktime/time.js';
import type { Warning } from '../../domain/worktime/types.js';
import type { DayRow, WorktimeResult } from '../../domain/worktime/compute.js';
import { loadPayrollSettings } from '../../payroll/config.js';
import { closeDriverMonth, latestSnapshot } from '../../payroll/close.js';
import { computeFor, lockMonth, worktimeInputs } from '../../payroll/data.js';
import { audit } from '../../services/audit.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireExactly, requireRole, requireRoleOr } from '../guards.js';
import { driverEventsOf, nowOf, type AppDeps } from '../deps.js';
import { monthParam, presenzeOn } from './payroll.js';
import { payrollEditRoutes } from './payroll-edit.js';
import { payrollExportRoutes } from './payroll-export.js';

/** Presenze — месеците: решетката, денят на шофьора, затварянето и отварянето (SPEC инв. 91). */

const ReopenBody = z.strictObject({ reason: z.string().trim().min(3).max(300) });

const readers = requireRoleOr('MANAGER', 'PAYROLL');

type GridDay = Pick<DayRow, 'date' | 'workMin' | 'source'> & { warnings: number };

const gridDays = (r: WorktimeResult): GridDay[] =>
  r.days.map((d) => ({
    date: d.date,
    workMin: d.workMin,
    source: d.source,
    warnings: d.warnings.length,
  }));

const allWarnings = (r: WorktimeResult): Warning[] => [
  ...new Set([
    ...r.warnings,
    ...r.weeks.flatMap((w) => w.warnings),
    ...r.days.flatMap((d) => d.warnings),
  ]),
];

/** Кои шофьори има в месеца: активните и тези с данни в него. */
async function monthDrivers(
  deps: AppDeps,
  companyId: string,
  month: string,
  employeesOnly: boolean,
) {
  const { from, to } = monthRange(month);
  const day0 = new Date(`${month}-01T00:00:00Z`);
  const dayN = new Date(`${lastDayOf(month)}T00:00:00Z`);
  return deps.db.driver.findMany({
    where: {
      companyId,
      ...(employeesOnly ? { employment: 'EMPLOYEE' as const } : {}),
      OR: [
        { active: true },
        { shiftPunches: { some: { voidedAt: null, at: { gte: from, lt: to } } } },
        { workAdjustments: { some: { voidedAt: null, date: { gte: day0, lte: dayN } } } },
        { tachoActivities: { some: { start: { lt: to }, end: { gt: from } } } },
        { workMonths: { some: { month } } },
      ],
    },
    select: { id: true, firstName: true, lastName: true, payrollCode: true, employment: true },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
  });
}

export function payrollMonthRoutes(deps: AppDeps): Router {
  const r = Router();
  const on = presenzeOn(deps);

  r.get('/payroll/months/:month', readers, on, async (req, res) => {
    const companyId = companyOf(res);
    const month = monthParam(req);
    const now = nowOf(deps);
    const settings = await loadPayrollSettings(deps.db, companyId);
    const drivers = await monthDrivers(deps, companyId, month, false);
    const ids = drivers.map((d) => d.id);
    const [months, inputs] = await Promise.all([
      deps.db.workMonth.findMany({
        where: { companyId, month, driverId: { in: ids } },
        select: {
          driverId: true,
          status: true,
          version: true,
          closes: { select: { version: true, json: true } },
        },
      }),
      worktimeInputs(deps.db, companyId, ids, month, settings, now),
    ]);
    const rows = [];
    for (const d of drivers) {
      const m = months.find((x) => x.driverId === d.id);
      const closed =
        m && m.status !== 'OPEN' ? await latestSnapshot(deps.db, companyId, d.id, month) : null;
      const input = inputs.get(d.id);
      const result = closed ? closed.snapshot.result : input ? computeFor(input) : null;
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
    await audit(deps.db, {
      companyId,
      action: 'payroll.read',
      entity: 'WorkMonth',
      actorUserId: officeOf(res).userId,
      meta: { month, drivers: rows.length },
    });
    res.json({
      month,
      closable: month < romeMonth(now),
      // Входът за LUL — до края на следващия месец (чл. 39, ал. 3 DL 112/2008).
      closeBy: lastDayOf(shiftMonth(month, 1)),
      drivers: rows,
    });
  });

  r.get('/payroll/drivers/:id/months/:month', readers, on, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const month = monthParam(req);
    const driver = await deps.db.driver.findFirst({
      where: { id, companyId },
      select: { id: true, firstName: true, lastName: true, payrollCode: true, employment: true },
    });
    if (!driver) throw notFound();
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
          date: {
            gte: new Date(`${month}-01T00:00:00Z`),
            lte: new Date(`${lastDayOf(month)}T00:00:00Z`),
          },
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
    const input = (
      await worktimeInputs(deps.db, companyId, [id], month, settings, nowOf(deps))
    ).get(id);
    const result = closed ? closed.snapshot.result : input ? computeFor(input) : null;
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
        date: date.toISOString().slice(0, 10),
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

  r.post('/payroll/months/:month/close', requireRole('ADMIN'), on, async (req, res) => {
    const companyId = companyOf(res);
    const month = monthParam(req);
    const o = officeOf(res);
    const now = nowOf(deps);
    if (month >= romeMonth(now)) throw conflict('MONTH_NOT_OVER');
    const settings = await loadPayrollSettings(deps.db, companyId);
    const drivers = await monthDrivers(deps, companyId, month, true);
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

  r.use(payrollEditRoutes(deps, on));
  r.use(payrollExportRoutes(deps, on));
  return r;
}
