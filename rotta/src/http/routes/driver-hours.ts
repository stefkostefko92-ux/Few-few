import { Router } from 'express';
import { romeDate } from '../../domain/deadlines.js';
import { dbDate, isoDate, lastDayOf, romeDayStart } from '../../domain/worktime/time.js';
import { nextAllowed } from '../../domain/worktime/punches.js';
import { latestSnapshot } from '../../payroll/close.js';
import { loadPayrollSettings } from '../../payroll/config.js';
import { computeWorktime } from '../../domain/worktime/compute.js';
import { worktimeInputs } from '../../payroll/data.js';
import { monthMondays } from '../../domain/worktime/time.js';
import { monthCorrections, monthOtherWeeks } from '../../payroll/driver-month.js';
import { kindOf, touching } from '../../payroll/absences.js';
import { loadDriverInfo } from '../../payroll/info.js';
import { monthSheet } from '../../payroll/sheet.js';
import { notFound } from '../errors.js';
import { deviceOf, deviceSession } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';
import { monthParam } from './payroll.js';

/**
 * Часовете на шофьора в приложението (SPEC инв. 91): само своите — информацията преди отметките, месецът по дни,
 * поправките на офиса с причината, обявените часове при друг работодател, днешните отметки и коя може да е
 * следващата. Копието на месеца в PDF се сваля винаги, щом месецът е затворен (чл. 8, ал. 2 D.Lgs. 234/2007;
 * CCNL чл. 11, ал. 8) — и при оспорен.
 */
export function driverHoursRoutes(deps: AppDeps): Router {
  const r = Router();
  const auth = deviceSession(deps);

  r.get('/hours/:month', auth, async (req, res) => {
    const dev = deviceOf(res);
    const month = monthParam(req);
    const [settings, driver] = await Promise.all([
      loadPayrollSettings(deps.db, dev.companyId),
      deps.db.driver.findFirst({
        where: { id: dev.driverId, companyId: dev.companyId },
        select: { hoursInfoVersion: true, employment: true, trasfertista: true },
      }),
    ]);
    if (!driver) throw notFound();
    // Самонаетият и този от агенция не са в заплатите на фирмата: табът „Ore“ не се показва.
    if (!settings.enabled || driver.employment !== 'EMPLOYEE') {
      res.json({ enabled: false });
      return;
    }
    // Без контакт за правата информацията не е пълна: табът не се показва, докато офисът не го въведе.
    const info = await loadDriverInfo(deps.db, dev.companyId, settings);
    if (!info) {
      res.json({ enabled: false });
      return;
    }
    const punches = settings.useApp;
    const now = nowOf(deps);
    const today = romeDate(now);
    const [m, last, todays, corrections, otherWeeks, absences] = await Promise.all([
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
      punches
        ? deps.db.shiftPunch.findFirst({
            where: { driverId: dev.driverId, companyId: dev.companyId, voidedAt: null },
            orderBy: [{ at: 'desc' }, { receivedAt: 'desc' }],
            select: { kind: true, at: true },
          })
        : null,
      punches
        ? deps.db.shiftPunch.findMany({
            where: {
              driverId: dev.driverId,
              companyId: dev.companyId,
              voidedAt: null,
              at: { gte: romeDayStart(today) },
            },
            orderBy: [{ at: 'asc' }, { receivedAt: 'asc' }],
            select: { kind: true, at: true, source: true },
          })
        : [],
      monthCorrections(deps.db, dev.companyId, dev.driverId, month),
      monthOtherWeeks(deps.db, dev.companyId, dev.driverId, month),
      // Своите отсъствия в месеца, във всяко състояние (SPEC инв. 92); протоколът — само „има“. Текущият месец
      // носи и следващите: заявката за отпуск през следващ месец се вижда и се отменя още сега.
      settings.absences
        ? deps.db.absence.findMany({
            where: {
              companyId: dev.companyId,
              driverId: dev.driverId,
              ...(month >= today.slice(0, 7)
                ? { toDate: { gte: dbDate(`${month}-01`) } }
                : touching(`${month}-01`, lastDayOf(month))),
            },
            orderBy: [{ fromDate: 'asc' }, { createdAt: 'asc' }],
          })
        : null,
    ]);
    const closed =
      m && m.status !== 'OPEN'
        ? await latestSnapshot(deps.db, dev.companyId, dev.driverId, month)
        : null;
    const input = closed
      ? null
      : (await worktimeInputs(deps.db, dev.companyId, [dev.driverId], month, settings, now)).get(
          dev.driverId,
        );
    const result = closed ? closed.snapshot.result : input ? computeWorktime(input) : null;
    const declared = new Map(otherWeeks.map((w) => [w.monday, w.minutes]));
    res.json({
      enabled: true,
      punches,
      // Договорът решава напомнянето за болничния (чл. 63 само при CCNL Logistica).
      ccnl: settings.ccnl,
      // Трасфертист по договор — сменя етикета на режима; шофьорът го вижда, но не е в отпечатъка (SPEC инв. 93).
      info: {
        ...info,
        acknowledged: driver.hoursInfoVersion === info.version,
        trasfertista: settings.trasferte ? driver.trasfertista : null,
      },
      month,
      status: m?.status ?? 'OPEN',
      version: m?.version ?? 0,
      confirmedAt: m?.confirmedAt ?? null,
      otherEmployer: m?.otherEmployer ?? null,
      disputedAt: m?.disputedAt ?? null,
      weeks: monthMondays(month).map((monday) => ({
        monday,
        otherMinutes: declared.get(monday) ?? null,
      })),
      days: result?.days ?? [],
      totals: result?.totals ?? null,
      today: todays,
      lastPunch: last,
      nextAllowed: punches ? nextAllowed(last?.kind ?? null) : [],
      corrections,
      absences:
        absences?.map((a) => ({
          id: a.id,
          kind: kindOf(a, deps.config.mediaKey),
          fromDate: isoDate(a.fromDate),
          toDate: isoDate(a.toDate),
          minutes: a.minutes,
          status: a.status,
          origin: a.origin,
          protocol: a.protocolEnc !== null,
        })) ?? null,
    });
  });

  r.get('/hours/:month/pdf', auth, async (req, res) => {
    const dev = deviceOf(res);
    const month = monthParam(req);
    // Своите видове шофьорът ги знае: листът ги показва.
    const pdf = await monthSheet(
      deps.db,
      dev.companyId,
      dev.driverId,
      month,
      nowOf(deps),
      deps.config.mediaKey,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ore-${month}-${pdf.version}.pdf"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(pdf.body);
  });

  return r;
}
