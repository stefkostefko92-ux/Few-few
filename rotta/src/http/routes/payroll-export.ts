import { Router, type RequestHandler, type Response } from 'express';
import { loadPayrollSettings } from '../../payroll/config.js';
import { currentClose, monthDrivers, parseSnapshot } from '../../payroll/data.js';
import { payrollCsv, type PayrollExport } from '../../payroll/export/csv.js';
import { payrollXlsx } from '../../payroll/export/xlsx.js';
import { monthSheet } from '../../payroll/sheet.js';
import { audit } from '../../services/audit.js';
import { conflict, notFound, uuidParam } from '../errors.js';
import { companyOf, employeesOnly, officeOf, presenzeReaders } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';
import { monthParam } from './payroll.js';

/**
 * Presenze — износът за консултанта (SPEC инв. 91): CSV и XLSX на месеца и месечният PDF на шофьора. Само от
 * снимките на затворените месеци; всяко изтегляне влиза в одита.
 */

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Последните снимки на месеца за всички служители. Служител с отворен (или повторно отворен) месец → 409
 * NOT_CLOSED: консултантът не получава файл без него.
 */
async function closedMonth(
  deps: AppDeps,
  companyId: string,
  month: string,
): Promise<PayrollExport> {
  const [employees, months] = await Promise.all([
    monthDrivers(deps.db, companyId, month, true),
    deps.db.workMonth.findMany({
      where: { companyId, month, status: { not: 'OPEN' } },
      select: { driverId: true, version: true, closes: { select: { version: true, json: true } } },
    }),
  ]);
  if (!employees.length || employees.some((e) => !months.some((m) => m.driverId === e.id))) {
    throw conflict('NOT_CLOSED');
  }
  const drivers = [];
  for (const m of months) {
    const c = currentClose(m);
    if (!c || !employees.some((e) => e.id === m.driverId)) continue;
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

  r.get('/payroll/months/:month/export.csv', presenzeReaders, on, async (req, res) => {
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

  r.get('/payroll/months/:month/export.xlsx', presenzeReaders, on, async (req, res) => {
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

  r.get('/payroll/drivers/:id/months/:month/pdf', presenzeReaders, on, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const month = monthParam(req);
    if (employeesOnly(res)) {
      const d = await deps.db.driver.findFirst({
        where: { id, companyId },
        select: { employment: true },
      });
      if (d?.employment !== 'EMPLOYEE') throw notFound();
    }
    const pdf = await monthSheet(deps.db, companyId, id, month, nowOf(deps));
    await logged(res, 'pdf', month, { driverId: id, version: pdf.version });
    attachment(res, 'application/pdf', `presenze-${month}-${pdf.version}.pdf`);
    res.send(pdf.body);
  });

  return r;
}
