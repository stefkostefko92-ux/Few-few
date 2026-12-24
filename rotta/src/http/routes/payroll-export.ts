import { Router, type RequestHandler, type Response } from 'express';
import { kindsById } from '../../payroll/absences.js';
import { loadPayrollSettings, type PayrollSettings } from '../../payroll/config.js';
import { monthDrivers } from '../../payroll/data.js';
import { currentClose, parseSnapshot, type Snapshot } from '../../payroll/snapshot.js';
import { payrollCsv, type PayrollExport } from '../../payroll/export/csv.js';
import { payrollXlsx } from '../../payroll/export/xlsx.js';
import { monthSheet } from '../../payroll/sheet.js';
import { audit, auditMany } from '../../services/audit.js';
import { conflict, forbidden, notFound, uuidParam } from '../errors.js';
import {
  companyOf,
  employeesOnly,
  officeOf,
  presenzeReaders,
  seesAbsenceKinds,
} from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';
import { monthParam } from './payroll.js';

/**
 * Presenze — износът за консултанта (SPEC инв. 91): CSV и XLSX на месеца и месечният PDF на шофьора. Само от
 * снимките на затворените месеци; всяко изтегляне влиза в одита.
 */

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Последните снимки на месеца за всички служители. Служител с отворен (или повторно отворен) месец → 409
 * NOT_CLOSED: консултантът не получава файл без него. Кодът на перо на отсъствието издава вида му (SPEC инв. 92):
 * който не вижда вида (MANAGER), не получава файла при включени отсъствия или отсъствие в месеца → 403.
 */
async function closedMonth(
  deps: AppDeps,
  res: Response,
  month: string,
  settings: PayrollSettings,
): Promise<{ data: PayrollExport; withKinds: string[] }> {
  const companyId = companyOf(res);
  const kinds = seesAbsenceKinds(res);
  if (settings.absences && !kinds) throw forbidden();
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
  const snaps: Snapshot[] = [];
  for (const m of months) {
    const c = currentClose(m);
    if (c && employees.some((e) => e.id === m.driverId)) snaps.push(parseSnapshot(c.json));
  }
  if (!snaps.length) throw conflict('NOT_CLOSED');
  const ids = snaps.flatMap((s) => s.result.absences.map((a) => a.id));
  if (ids.length && !kinds) throw forbidden();
  const kindOf = await kindsById(deps.db, companyId, ids, deps.config.mediaKey);
  const withKinds = snaps.filter((s) => s.result.absences.length).map((s) => s.driver.id);
  const data: PayrollExport = {
    month,
    drivers: snaps.map((s) => ({
      payrollCode: s.driver.payrollCode,
      lastName: s.driver.lastName,
      firstName: s.driver.firstName,
      days: s.result.days,
      absences: s.result.absences.flatMap((a) => {
        const kind = kindOf.get(a.id);
        return kind ? [{ date: a.date, minutes: a.minutes, kind }] : [];
      }),
      trasferte: s.trasferte ?? [],
    })),
    trasferte: snaps.some((s) => s.trasferte !== undefined),
  };
  return { data, withKinds };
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

  // Файлът носи вида: ред за всеки шофьор с отсъствие, както при четенето (чл. 15 GDPR, SPEC инв. 92).
  const kindsRead = (res: Response, format: string, month: string, driverIds: string[]) =>
    auditMany(
      deps.db,
      driverIds.map((driverId) => ({
        companyId: companyOf(res),
        action: 'payroll.absence_read',
        entity: 'Absence',
        actorUserId: officeOf(res).userId,
        subjectDriverId: driverId,
        meta: { month, format },
      })),
    );

  r.get('/payroll/months/:month/export.csv', presenzeReaders, on, async (req, res) => {
    const companyId = companyOf(res);
    const month = monthParam(req);
    const settings = await loadPayrollSettings(deps.db, companyId);
    const { data, withKinds } = await closedMonth(deps, res, month, settings);
    await logged(res, 'csv', month, { drivers: data.drivers.length });
    await kindsRead(res, 'csv', month, withKinds);
    attachment(res, 'text/csv; charset=utf-8', `presenze-${month}.csv`);
    // BOM — Excel на италиански отваря UTF-8 правилно.
    res.send(`﻿${payrollCsv(data, settings)}\r\n`);
  });

  r.get('/payroll/months/:month/export.xlsx', presenzeReaders, on, async (req, res) => {
    const companyId = companyOf(res);
    const month = monthParam(req);
    const settings = await loadPayrollSettings(deps.db, companyId);
    const { data, withKinds } = await closedMonth(deps, res, month, settings);
    await logged(res, 'xlsx', month, { drivers: data.drivers.length });
    await kindsRead(res, 'xlsx', month, withKinds);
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
    const pdf = await monthSheet(
      deps.db,
      companyId,
      id,
      month,
      nowOf(deps),
      seesAbsenceKinds(res) ? deps.config.mediaKey : null,
    );
    await logged(res, 'pdf', month, { driverId: id, version: pdf.version });
    if (pdf.kindsShown) await kindsRead(res, 'pdf', month, [id]);
    attachment(res, 'application/pdf', `presenze-${month}-${pdf.version}.pdf`);
    res.send(pdf.body);
  });

  return r;
}
