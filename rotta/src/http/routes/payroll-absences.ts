import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { CONTRACT_VERSION } from '../../contract/document.js';
import { MonthParam } from '../../domain/month.js';
import { ABSENCE_KINDS } from '../../domain/worktime/absence.js';
import { isoDate, lastDayOf } from '../../domain/worktime/time.js';
import {
  absenceBase,
  absenceFull,
  cancelAbsence,
  decideAbsence,
  insertAbsence,
  touching,
  type AbsenceRefusal,
} from '../../payroll/absences.js';
import { loadPayrollSettings, lockPayrollSettings } from '../../payroll/config.js';
import { audit, auditMany } from '../../services/audit.js';
import { badRequest, conflict, notFound, parse, uuidParam, type HttpError } from '../errors.js';
import {
  companyOf,
  employeesOnly,
  officeOf,
  presenzeReaders,
  requireExactly,
  requireRole,
  seesAbsenceKinds,
} from '../guards.js';
import { driverEventsOf, eventsOf, nowOf, type AppDeps } from '../deps.js';
import { DisableBody, EnableBody } from './payroll.js';
import { recordAcceptance } from '../../services/acceptance.js';

/**
 * Presenze — отсъствията в офиса (SPEC инв. 92): включването, списъкът на месеца, въвеждането, решението,
 * отмяната. Видът и протоколът — само за OWNER, ADMIN и консултанта; одитът пази само идентификаторите.
 */

const CreateBody = z.strictObject({
  driverId: z.uuid(),
  kind: z.enum(ABSENCE_KINDS),
  fromDate: z.iso.date(),
  toDate: z.iso.date(),
  minutes: z.number().int().optional(),
  protocol: z.string().trim().max(30).optional(),
});
const DecideBody = z.strictObject({ approve: z.boolean() });
const MonthQuery = z.object({ month: MonthParam });
const CalendarQuery = z.object({ from: z.iso.date(), to: z.iso.date() });
/** Календарът за „Piano“ — до два месеца наведнъж. */
const CALENDAR_MAX_DAYS = 62;
const DAY_MS = 86_400_000;

/** Правилата на записа са грешка в заявката (400); липсващ шофьор или запис — 404; останалото — 409. */
function refusal(e: AbsenceRefusal): HttpError {
  if (e === 'NOT_FOUND') return notFound();
  if (
    e === 'INVALID_RANGE' ||
    e === 'MINUTES_NOT_ALLOWED' ||
    e === 'PROTOCOL_NOT_ALLOWED' ||
    e === 'INVALID_PROTOCOL'
  ) {
    return badRequest(e);
  }
  return conflict(e);
}

/** Изключени отсъствия → 409 ABSENCES_OFF. */
export function absencesOn(deps: AppDeps) {
  return async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!(await loadPayrollSettings(deps.db, companyOf(res))).absences) {
      throw conflict('ABSENCES_OFF');
    }
    next();
  };
}

export function payrollAbsenceRoutes(deps: AppDeps, on: RequestHandler): Router {
  const r = Router();
  const absOn = absencesOn(deps);
  const key = deps.config.mediaKey;

  /** Шофьорът и офисът научават веднага: телефонът синхронизира, Presenze се опреснява. */
  const changed = (companyId: string, driverId: string): void => {
    driverEventsOf(deps).signal(companyId, [driverId]);
    eventsOf(deps).emit(companyId, { type: 'payroll', driverId });
  };

  // Включва само OWNER, при включен Presenze, с действащата версия на договора и повторен вход.
  r.post('/payroll/absences/enable', requireExactly('OWNER'), on, async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(EnableBody, req.body);
    if (body.acceptContractVersion !== CONTRACT_VERSION) throw conflict('CONTRACT_VERSION');
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, body.password, body.totpCode, now);
    await deps.db.$transaction(async (tx) => {
      await lockPayrollSettings(tx, companyId);
      const done = await tx.payrollConfig.updateMany({
        where: { companyId, enabledAt: { not: null } },
        data: {
          absencesEnabledAt: now,
          absencesEnabledById: o.userId,
          absencesContractVersion: CONTRACT_VERSION,
        },
      });
      if (!done.count) throw conflict('PRESENZE_OFF');
      await audit(tx, {
        companyId,
        action: 'payroll.absences_enable',
        entity: 'PayrollConfig',
        entityId: companyId,
        actorUserId: o.userId,
        meta: { contractVersion: CONTRACT_VERSION },
      });
      await recordAcceptance(tx, { companyId, userId: o.userId, subject: 'ASSENZE', at: now });
    });
    res.json({ enabled: true, contractVersion: CONTRACT_VERSION });
  });

  // Изключването спира новите записи; записите остават до срока си.
  r.post('/payroll/absences/disable', requireExactly('OWNER'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(DisableBody, req.body);
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, body.password, body.totpCode, now);
    await deps.db.$transaction(async (tx) => {
      await lockPayrollSettings(tx, companyId);
      const done = await tx.payrollConfig.updateMany({
        where: { companyId, absencesEnabledAt: { not: null } },
        data: { absencesEnabledAt: null, absencesEnabledById: null, absencesContractVersion: null },
      });
      if (!done.count) throw conflict('ABSENCES_OFF');
      await audit(tx, {
        companyId,
        action: 'payroll.absences_disable',
        entity: 'PayrollConfig',
        entityId: companyId,
        actorUserId: o.userId,
      });
    });
    res.json({ enabled: false });
  });

  r.get('/payroll/absences', presenzeReaders, on, absOn, async (req, res) => {
    const companyId = companyOf(res);
    const { month } = parse(MonthQuery, req.query);
    const kinds = seesAbsenceKinds(res);
    const rows = await deps.db.absence.findMany({
      where: {
        companyId,
        ...touching(`${month}-01`, lastDayOf(month)),
        // MANAGER — само одобрените, без вид, състояние и произход: „Assente“.
        ...(kinds ? {} : { status: 'APPROVED' as const }),
        ...(employeesOnly(res) ? { driver: { employment: 'EMPLOYEE' as const } } : {}),
      },
      orderBy: [{ fromDate: 'asc' }, { createdAt: 'asc' }],
    });
    if (kinds) {
      // По ред за всеки шофьор: той вижда кой е чел вида на отсъствията му (чл. 15 GDPR).
      await auditMany(
        deps.db,
        [...new Set(rows.map((a) => a.driverId))].map((driverId) => ({
          companyId,
          action: 'payroll.absence_read',
          entity: 'Absence',
          actorUserId: officeOf(res).userId,
          subjectDriverId: driverId,
          meta: { month },
        })),
      );
    }
    res.json({
      month,
      absences: rows.map((a) => (kinds ? absenceFull(a, key) : absenceBase(a))),
    });
  });

  r.post('/payroll/absences', requireRole('ADMIN'), on, absOn, async (req, res) => {
    const companyId = companyOf(res);
    const body = parse(CreateBody, req.body);
    const out = await deps.db.$transaction((tx) =>
      insertAbsence(tx, companyId, key, {
        driverId: body.driverId,
        kind: body.kind,
        fromDate: body.fromDate,
        toDate: body.toDate,
        minutes: body.minutes ?? null,
        protocol: body.protocol || null,
        status: 'APPROVED',
        origin: 'OFFICE',
        deviceId: null,
        createdById: officeOf(res).userId,
      }),
    );
    if (!out.ok) throw refusal(out.error);
    changed(companyId, body.driverId);
    res.status(201).json({ absence: absenceFull(out.absence, key) });
  });

  r.post('/payroll/absences/:id/decide', requireRole('ADMIN'), on, absOn, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const { approve } = parse(DecideBody, req.body);
    const out = await deps.db.$transaction((tx) =>
      decideAbsence(tx, companyId, id, approve, officeOf(res).userId, nowOf(deps)),
    );
    if (!out.ok) throw refusal(out.error);
    changed(companyId, out.absence.driverId);
    res.json({ absence: absenceFull(out.absence, key) });
  });

  r.post('/payroll/absences/:id/cancel', requireRole('ADMIN'), on, absOn, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const out = await deps.db.$transaction((tx) =>
      cancelAbsence(tx, companyId, id, { userId: officeOf(res).userId }, nowOf(deps)),
    );
    if (!out.ok) throw refusal(out.error);
    changed(companyId, out.absence.driverId);
    res.json({ absence: absenceFull(out.absence, key) });
  });

  // „Piano“ (DISPATCHER+): само одобрените, без вид, състояние и произход — „Assente“, нищо повече.
  r.get('/absences/calendar', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const { from, to } = parse(CalendarQuery, req.query);
    const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;
    if (span < 0 || span >= CALENDAR_MAX_DAYS) throw badRequest('INVALID_RANGE');
    if (!(await loadPayrollSettings(deps.db, companyId)).absences) {
      res.json({ enabled: false, absences: [] });
      return;
    }
    const rows = await deps.db.absence.findMany({
      where: { companyId, status: 'APPROVED', ...touching(from, to) },
      select: { driverId: true, fromDate: true, toDate: true, minutes: true },
      orderBy: [{ driverId: 'asc' }, { fromDate: 'asc' }],
    });
    res.json({
      enabled: true,
      absences: rows.map((a) => ({
        driverId: a.driverId,
        fromDate: isoDate(a.fromDate),
        toDate: isoDate(a.toDate),
        minutes: a.minutes,
      })),
    });
  });

  return r;
}
