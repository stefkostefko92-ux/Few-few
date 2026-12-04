import { Router, type RequestHandler, type Response } from 'express';
import { latestSnapshot } from '../../payroll/close.js';
import { loadPayrollSettings } from '../../payroll/config.js';
import { parseSnapshot } from '../../payroll/data.js';
import { payrollCsv, type PayrollExport } from '../../payroll/export/csv.js';
import { monthSheetPdf } from '../../payroll/export/pdf.js';
import { payrollXlsx } from '../../payroll/export/xlsx.js';
import { audit } from '../../services/audit.js';
import { conflict, notFound, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRoleOr } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';
import { monthParam } from './payroll.js';

/**
 * Presenze — износът за консултанта (SPEC инв. 91): CSV и XLSX на месеца и месечният PDF на шофьора. Само от
 * снимките на затворените месеци; всяко изтегляне влиза в одита.
 */

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Последните снимки на затворените месеци на фирмата; празно → 409 NOT_CLOSED. */
async function closedMonth(
  deps: AppDeps,
  companyId: string,
  month: string,
): Promise<PayrollExport> {
  const months = await deps.db.workMonth.findMany({
    where: { companyId, month, status: { not: 'OPEN' } },
    select: { version: true, closes: { select: { version: true, json: true } } },
  });
  const drivers = [];
  for (const m of months) {
    const c = m.closes.find((x) => x.version === m.version);
    if (!c) continue;
    const s = parseSnapshot(c.json);
    drivers.push({
      payrollCode: s.driver.payrollCode,
      lastName: s.driver.lastName,
      firstName: s.driver.firstName,
      days: s.result.days,
    });
  }
  if (!drivers.length) throw conflict('NOT_CLOSED');
  return { month, drivers };
}

const attachment = (res: Response, type: string, name: string): void => {
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.setHeader('Cache-Control', 'no-store');
};

export function payrollExportRoutes(deps: AppDeps, on: RequestHandler): Router {
  const r = Router();
  const readers = requireRoleOr('MANAGER', 'PAYROLL');

  const logged = (
    res: Response,
    format: string,
    month: string,
    meta: Record<string, unknown> = {},
  ) =>
    audit(deps.db, {
      companyId: companyOf(res),
      action: 'payroll.export',
      entity: 'WorkMonth',
      actorUserId: officeOf(res).userId,
      ...(typeof meta.driverId === 'string' ? { subjectDriverId: meta.driverId } : {}),
      meta: { format, month, ...meta },
    });

  r.get('/payroll/months/:month/export.csv', readers, on, async (req, res) => {
    const companyId = companyOf(res);
    const month = monthParam(req);
    const [settings, data] = await Promise.all([
      loadPayrollSettings(deps.db, companyId),
      closedMonth(deps, companyId, month),
    ]);
    await logged(res, 'csv', month, { drivers: data.drivers.length });
    attachment(res, 'text/csv; charset=utf-8', `presenze-${month}.csv`);
    // BOM — Excel на италиански отваря UTF-8 правилно.
    res.send(`﻿${payrollCsv(data, settings)}\r\n`);
  });

  r.get('/payroll/months/:month/export.xlsx', readers, on, async (req, res) => {
    const companyId = companyOf(res);
    const month = monthParam(req);
    const [settings, data] = await Promise.all([
      loadPayrollSettings(deps.db, companyId),
      closedMonth(deps, companyId, month),
    ]);
    await logged(res, 'xlsx', month, { drivers: data.drivers.length });
    attachment(res, XLSX_TYPE, `presenze-${month}.xlsx`);
    res.send(payrollXlsx(data, settings.codes));
  });

  r.get('/payroll/drivers/:id/months/:month/pdf', readers, on, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const month = monthParam(req);
    const pdf = await monthPdf(deps, companyId, id, month, nowOf(deps));
    await logged(res, 'pdf', month, { driverId: id, version: pdf.version });
    attachment(res, 'application/pdf', `presenze-${month}-${pdf.version}.pdf`);
    res.send(pdf.body);
  });

  return r;
}

/** Месечният лист на един шофьор — за офиса и за самия шофьор (копието по чл. 8, ал. 2 D.Lgs. 234/2007). */
export async function monthPdf(
  deps: AppDeps,
  companyId: string,
  driverId: string,
  month: string,
  now: Date,
): Promise<{ body: Buffer; version: number }> {
  const [company, m] = await Promise.all([
    deps.db.company.findUnique({ where: { id: companyId }, select: { name: true } }),
    deps.db.workMonth.findFirst({
      where: { companyId, driverId, month },
      select: {
        status: true,
        confirmedAt: true,
        otherEmployer: true,
        disputedAt: true,
        disputeNote: true,
      },
    }),
  ]);
  if (!company) throw notFound();
  const last = await latestSnapshot(deps.db, companyId, driverId, month);
  if (!m || !last) throw conflict('NOT_CLOSED');
  const body = await monthSheetPdf({
    companyName: company.name,
    snapshot: last.snapshot,
    sha256: last.sha256,
    status: m.status,
    confirmedAt: m.confirmedAt,
    otherEmployer: m.otherEmployer,
    disputedAt: m.disputedAt,
    disputeNote: m.disputeNote,
    generatedAt: now,
  });
  return { body, version: last.snapshot.version };
}
