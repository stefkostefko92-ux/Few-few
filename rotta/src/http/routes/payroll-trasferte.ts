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
import { dayLengthMin, isoDate } from '../../domain/worktime/time.js';
import { latestSnapshot } from '../../payroll/close.js';
import { loadPayrollSettings, lockPayrollSettings } from '../../payroll/config.js';
import { lockDriver, lockMonth, purgeAtOf } from '../../payroll/data.js';
import { basePlace, liveTrasferte, monthTrasfertaCorrections } from '../../payroll/trasferte.js';
import { audit } from '../../services/audit.js';
import { HttpError, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, presenzeReaders, requireExactly, requireRole } from '../guards.js';
import { driverEventsOf, eventsOf, nowOf, type AppDeps, type Tx } from '../deps.js';
import { DisableBody, EnableBody, monthParam } from './payroll.js';
import { recordAcceptance } from '../../services/acceptance.js';

/**
 * Presenze — командировките (SPEC инв. 93): включването, дните на шофьора (на живо или от снимката), поправката на
 * деня с причина и анулирането ѝ. Причината и стойностите са само в записа; одитът пази идентификаторите.
 */

const reason = z.string().trim().min(3).max(300);
/** До 25 часа — денят на смяната на часа; точната граница е дължината на конкретния ден (`DAY_LENGTH`). */
const dayMin = z.number().int().min(0).max(1500);
const CorrectionBody = z
  .strictObject({
    driverId: z.uuid(),
    date: z.iso.date(),
    awayMin: dayMin.nullable().optional(),
    abroadMin: dayMin.nullable().optional(),
    overnight: z.boolean().nullable().optional(),
    excluded: z.boolean().optional(),
    mealProvided: z.boolean().optional(),
    lodgingProvided: z.boolean().optional(),
    mealAtBase: z.boolean().optional(),
    reason,
  })
  .refine(
    (b) => b.abroadMin == null || b.awayMin == null || b.abroadMin <= b.awayMin,
    'в чужбина повече от извън седалището',
  );
const VoidBody = z.strictObject({ reason });

/** Изключени командировки → 409 TRASFERTE_OFF. */
function trasferteOn(deps: AppDeps) {
  return async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!(await loadPayrollSettings(deps.db, companyOf(res))).trasferte) {
      throw conflict('TRASFERTE_OFF');
    }
    next();
  };
}

/**
 * Записът минава след заключване на настройките (като включването и изключването): поправка, пусната заедно с
 * `/disable`, не се записва след него.
 */
async function lockTrasferteOn(tx: Tx, companyId: string): Promise<void> {
  await lockPayrollSettings(tx, companyId);
  if (!(await loadPayrollSettings(tx, companyId)).trasferte) throw conflict('TRASFERTE_OFF');
}

/** Командировките са само на служителите: самонаетите и тези от агенция не са в заплатите на фирмата. */
async function employeeOf(db: AppDeps['db'], companyId: string, id: string) {
  const d = await db.driver.findFirst({
    where: { id, companyId },
    select: { id: true, firstName: true, lastName: true, payrollCode: true, employment: true },
  });
  if (!d || d.employment !== 'EMPLOYEE') throw notFound();
  return d;
}

export function payrollTrasferteRoutes(deps: AppDeps, on: RequestHandler): Router {
  const r = Router();
  const trOn = trasferteOn(deps);
  const manager = requireRole('MANAGER');

  const changed = (companyId: string, driverId: string): void => {
    eventsOf(deps).emit(companyId, { type: 'payroll', driverId });
    driverEventsOf(deps).signal(companyId, [driverId]);
  };

  // Включва само OWNER, при включен Presenze и попълнено седалище, с действащата версия на договора.
  r.post('/payroll/trasferte/enable', requireExactly('OWNER'), on, async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(EnableBody, req.body);
    if (body.acceptContractVersion !== CONTRACT_VERSION) throw conflict('CONTRACT_VERSION');
    // Без седалище няма от какво да се мери „извън“: първо адресът на базата, после повторният вход.
    if (!(await basePlace(deps.db, companyId))) throw new HttpError(422, 'DEPOT_MISSING');
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, body.password, body.totpCode, now);
    const version = await deps.db.$transaction(async (tx) => {
      await lockPayrollSettings(tx, companyId);
      const row = await tx.payrollConfig.findUnique({
        where: { companyId },
        select: { enabledAt: true, trasferteEnabledAt: true, trasferteContractVersion: true },
      });
      if (!row?.enabledAt) throw conflict('PRESENZE_OFF');
      // Вече включени: повторното включване не мести деня, от който се смята (SPEC инв. 93).
      if (row.trasferteEnabledAt) return row.trasferteContractVersion;
      await tx.payrollConfig.update({
        where: { companyId },
        data: {
          trasferteEnabledAt: now,
          trasferteEnabledById: o.userId,
          trasferteContractVersion: CONTRACT_VERSION,
        },
      });
      await audit(tx, {
        companyId,
        action: 'payroll.trasferte_enable',
        entity: 'PayrollConfig',
        entityId: companyId,
        actorUserId: o.userId,
        meta: { contractVersion: CONTRACT_VERSION },
      });
      await recordAcceptance(tx, { companyId, userId: o.userId, subject: 'TRASFERTE', at: now });
      return CONTRACT_VERSION;
    });
    res.json({ enabled: true, contractVersion: version });
  });

  // Изключването спира изчисляването и поправките; записите остават до срока си.
  r.post('/payroll/trasferte/disable', requireExactly('OWNER'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(DisableBody, req.body);
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, body.password, body.totpCode, now);
    await deps.db.$transaction(async (tx) => {
      await lockPayrollSettings(tx, companyId);
      const done = await tx.payrollConfig.updateMany({
        where: { companyId, trasferteEnabledAt: { not: null } },
        data: {
          trasferteEnabledAt: null,
          trasferteEnabledById: null,
          trasferteContractVersion: null,
        },
      });
      if (!done.count) throw conflict('TRASFERTE_OFF');
      await audit(tx, {
        companyId,
        action: 'payroll.trasferte_disable',
        entity: 'PayrollConfig',
        entityId: companyId,
        actorUserId: o.userId,
      });
    });
    res.json({ enabled: false });
  });

  r.get(
    '/payroll/drivers/:id/months/:month/trasferte',
    presenzeReaders,
    on,
    trOn,
    async (req, res) => {
      const companyId = companyOf(res);
      const id = uuidParam(req);
      const month = monthParam(req);
      const driver = await employeeOf(deps.db, companyId, id);
      const settings = await loadPayrollSettings(deps.db, companyId);
      const [m, corrections] = await Promise.all([
        deps.db.workMonth.findUnique({
          where: { driverId_month: { driverId: id, month } },
          select: { status: true },
        }),
        monthTrasfertaCorrections(deps.db, companyId, id, month),
      ]);
      const closed =
        m && m.status !== 'OPEN' ? await latestSnapshot(deps.db, companyId, id, month) : null;
      // Затворен месец — снимката (без командировки, ако модулът не е бил включен при затварянето).
      const live = closed
        ? null
        : await liveTrasferte(deps.db, companyId, id, month, settings, nowOf(deps));
      await audit(deps.db, {
        companyId,
        action: 'payroll.read',
        entity: 'WorkMonth',
        actorUserId: officeOf(res).userId,
        subjectDriverId: id,
        meta: { month, view: 'trasferte' },
      });
      res.json({
        driver: { id: driver.id, firstName: driver.firstName, lastName: driver.lastName },
        month,
        status: m?.status ?? 'OPEN',
        closed: closed !== null,
        baseMissing: !closed && live === null,
        days: closed ? (closed.snapshot.trasferte ?? []) : (live ?? []),
        corrections: corrections
          .filter((c) => c.date.toISOString().slice(0, 7) === month)
          .map((c) => ({ ...c, date: isoDate(c.date) })),
      });
    },
  );

  r.post('/payroll/trasferte/corrections', manager, on, async (req, res) => {
    const companyId = companyOf(res);
    const body = parse(CorrectionBody, req.body);
    const o = officeOf(res);
    const month = body.date.slice(0, 7);
    const limit = dayLengthMin(body.date);
    if ((body.awayMin ?? 0) > limit || (body.abroadMin ?? 0) > limit) {
      throw new HttpError(400, 'DAY_LENGTH');
    }
    await employeeOf(deps.db, companyId, body.driverId);
    const id = await deps.db.$transaction(async (tx) => {
      await lockTrasferteOn(tx, companyId);
      if (!(await lockDriver(tx, companyId, body.driverId))) throw notFound();
      if ((await lockMonth(tx, companyId, body.driverId, month)).status !== 'OPEN') {
        throw conflict('MONTH_CLOSED');
      }
      const row = await tx.trasfertaCorrection.create({
        data: {
          companyId,
          driverId: body.driverId,
          date: new Date(`${body.date}T00:00:00Z`),
          awayMin: body.awayMin ?? null,
          abroadMin: body.abroadMin ?? null,
          overnight: body.overnight ?? null,
          excluded: body.excluded ?? false,
          mealProvided: body.mealProvided ?? false,
          lodgingProvided: body.lodgingProvided ?? false,
          mealAtBase: body.mealAtBase ?? false,
          reason: body.reason,
          createdById: o.userId,
          purgeAt: purgeAtOf(month),
        },
        select: { id: true },
      });
      await audit(tx, {
        companyId,
        action: 'payroll.trasferta_correct',
        entity: 'TrasfertaCorrection',
        entityId: row.id,
        actorUserId: o.userId,
        subjectDriverId: body.driverId,
      });
      return row.id;
    });
    changed(companyId, body.driverId);
    res.status(201).json({ id });
  });

  r.post('/payroll/trasferte/corrections/:id/void', manager, on, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(VoidBody, req.body);
    const o = officeOf(res);
    const now = nowOf(deps);
    const driverId = await deps.db.$transaction(async (tx) => {
      await lockTrasferteOn(tx, companyId);
      const row = await tx.trasfertaCorrection.findFirst({
        where: { id, companyId },
        select: { driverId: true, date: true },
      });
      if (!row) throw notFound();
      if (!(await lockDriver(tx, companyId, row.driverId))) throw notFound();
      const month = row.date.toISOString().slice(0, 7);
      if ((await lockMonth(tx, companyId, row.driverId, month)).status !== 'OPEN') {
        throw conflict('MONTH_CLOSED');
      }
      const done = await tx.trasfertaCorrection.updateMany({
        where: { id, companyId, voidedAt: null },
        data: { voidedAt: now, voidedById: o.userId, voidReason: body.reason },
      });
      if (!done.count) throw conflict('ALREADY_VOID');
      await audit(tx, {
        companyId,
        action: 'payroll.trasferta_void',
        entity: 'TrasfertaCorrection',
        entityId: id,
        actorUserId: o.userId,
        subjectDriverId: row.driverId,
      });
      return row.driverId;
    });
    changed(companyId, driverId);
    res.json({ ok: true });
  });

  return r;
}
