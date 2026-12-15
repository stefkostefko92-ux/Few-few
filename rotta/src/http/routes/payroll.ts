import { Router, type NextFunction, type Request, type Response } from 'express';
import { Prisma } from '@prisma/client';
import { MonthParam } from '../../domain/month.js';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { CONTRACT_VERSION } from '../../contract/document.js';
import {
  ConfigBody,
  DEFAULT_CODES,
  configJson,
  loadPayrollSettings,
  lockPayrollSettings,
  settingsOfRow,
} from '../../payroll/config.js';
import {
  disciplinaryOf,
  forbidsDisciplinary,
  lockDisciplinary,
} from '../../payroll/disciplinary.js';
import { loadDriverInfo, requireInfoContact } from '../../payroll/info.js';
import { audit } from '../../services/audit.js';
import { badRequest, conflict, notFound, parse, uuidParam, conflictOnUnique } from '../errors.js';
import {
  companyOf,
  employeesOnly,
  officeOf,
  presenzeReaders,
  requireExactly,
  requireRole,
} from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';
import { recordAcceptance } from '../../services/acceptance.js';

/**
 * Presenze — настройките, включването и шофьорите (SPEC инв. 91). Месеците, отметките и износът са в
 * payroll-months.ts.
 */

export const EnableBody = z.strictObject({
  acceptContractVersion: z.string().max(20),
  password: z.string().max(256).optional(),
  totpCode: z.string().max(10).optional(),
});
export const DisableBody = z.strictObject({
  password: z.string().max(256).optional(),
  totpCode: z.string().max(10).optional(),
});
const DriverBody = z.strictObject({
  payrollCode: z.string().trim().min(1).max(20).nullable(),
  employment: z.enum(['EMPLOYEE', 'SELF_EMPLOYED', 'AGENCY']),
  // Трасфертист по договор (SPEC инв. 93); без поле — остава.
  trasfertista: z.boolean().optional(),
  // Параметър G1 (CCNL Logistica, чл. 11 quinquies, ал. 7): сумата е по фирмено споразумение; без поле — остава.
  payrollG1: z.boolean().optional(),
});

export const monthParam = (req: Request): string => {
  const v = MonthParam.safeParse(req.params.month);
  if (!v.success) throw badRequest('INVALID_MONTH');
  return v.data;
};

/** Изключен модул: всичко освен настройките, включването и шофьорите → 409 PRESENZE_OFF. */
export function presenzeOn(deps: AppDeps) {
  return async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    const s = await loadPayrollSettings(deps.db, companyOf(res));
    if (!s.enabled) throw conflict('PRESENZE_OFF');
    next();
  };
}

export function payrollRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/payroll/config', requireRole('MANAGER'), async (_req, res) => {
    const companyId = companyOf(res);
    const s = await loadPayrollSettings(deps.db, companyId);
    // Информацията точно както я вижда шофьорът: офисът проверява данните, преди те да му стигнат.
    const info = await loadDriverInfo(deps.db, companyId, s);
    res.json({
      config: configJson(s),
      enabled: s.enabled,
      acceptedContractVersion: s.contractVersion,
      contractVersion: CONTRACT_VERSION,
      // null — липсва контакт за правата: шофьорът не получава информация и не отмечва (уебът го казва).
      hoursInfoVersion: info?.version ?? null,
      info,
      // Отсъствията (инв. 92) — отделно включване със същата версия на договора.
      absences: { enabled: s.absences, contractVersion: s.absencesContractVersion },
      trasferte: { enabled: s.trasferte, contractVersion: s.trasferteContractVersion },
    });
  });

  r.put('/payroll/config', requireRole('ADMIN'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(ConfigBody, req.body);
    const now = nowOf(deps);
    const saved = await deps.db.$transaction(async (tx) => {
      // Едновременните записи на настройките минават един след друг: датата на дисциплинарната употреба и
      // заключването по CCNL се смятат от състоянието, което никой друг не пипа в момента.
      await lockPayrollSettings(tx, companyId);
      const beforeRow = await tx.payrollConfig.findUnique({ where: { companyId } });
      const { trasfertaRates, ...rest } = body;
      const data = {
        ...rest,
        // Без поле — ставките остават; null — само CCNL (SPEC инв. 93).
        ...(trasfertaRates === undefined
          ? {}
          : { trasfertaRates: trasfertaRates ?? Prisma.DbNull }),
        ...disciplinaryOf(body, settingsOfRow(beforeRow), now),
        // Кодовете, които заявката не носи (видовете отсъствие при по-стар клиент), остават.
        codes: { ...settingsOfRow(beforeRow).codes, ...body.codes },
        updatedById: o.userId,
      };
      const row = await tx.payrollConfig.upsert({
        where: { companyId },
        create: { companyId, ...data },
        update: data,
      });
      const after = settingsOfRow(row);
      await requireInfoContact(tx, companyId, after);
      if (forbidsDisciplinary(after)) await lockDisciplinary(tx, companyId, o.userId);
      await audit(tx, {
        companyId,
        action: 'payroll.config',
        entity: 'PayrollConfig',
        entityId: companyId,
        actorUserId: o.userId,
        meta: {
          before: beforeRow ? configJson(settingsOfRow(beforeRow)) : null,
          after: configJson(after),
        },
      });
      return after;
    });
    res.json({ config: configJson(saved), enabled: saved.enabled });
  });

  // Включва само OWNER, като приема версията на договора с описанието на тези данни; с повторен вход.
  r.post('/payroll/enable', requireExactly('OWNER'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(EnableBody, req.body);
    if (body.acceptContractVersion !== CONTRACT_VERSION) throw conflict('CONTRACT_VERSION');
    // Без контакт за правата информацията към шофьора не е пълна — първо данните, после повторният вход.
    const current = await loadPayrollSettings(deps.db, companyId);
    await requireInfoContact(deps.db, companyId, { ...current, enabled: true });
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, body.password, body.totpCode, now);
    await deps.db.$transaction(async (tx) => {
      // Същото заключване като записа на настройките и на данните на фирмата, и пак първо.
      await lockPayrollSettings(tx, companyId);
      const enabled = { enabledAt: now, enabledById: o.userId, contractVersion: CONTRACT_VERSION };
      const row = await tx.payrollConfig.upsert({
        where: { companyId },
        create: { companyId, codes: { ...DEFAULT_CODES }, ...enabled },
        update: enabled,
      });
      const after = settingsOfRow(row);
      await requireInfoContact(tx, companyId, after);
      if (forbidsDisciplinary(after)) await lockDisciplinary(tx, companyId, o.userId);
      await audit(tx, {
        companyId,
        action: 'payroll.enable',
        entity: 'PayrollConfig',
        entityId: companyId,
        actorUserId: o.userId,
        meta: { contractVersion: CONTRACT_VERSION },
      });
      await recordAcceptance(tx, { companyId, userId: o.userId, subject: 'PRESENZE', at: now });
    });
    res.json({ enabled: true, contractVersion: CONTRACT_VERSION });
  });

  // Изключването спира новите отметки; записите остават до срока си.
  r.post('/payroll/disable', requireExactly('OWNER'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(DisableBody, req.body);
    await requireReauth(
      deps.db,
      deps.config.totpKey,
      o.userId,
      body.password,
      body.totpCode,
      nowOf(deps),
    );
    await deps.db.$transaction(async (tx) => {
      const done = await tx.payrollConfig.updateMany({
        where: { companyId, enabledAt: { not: null } },
        // Без Presenze няма отсъствия и командировки: новото включване на модула не ги връща само.
        data: {
          enabledAt: null,
          enabledById: null,
          contractVersion: null,
          absencesEnabledAt: null,
          absencesEnabledById: null,
          absencesContractVersion: null,
          trasferteEnabledAt: null,
          trasferteEnabledById: null,
          trasferteContractVersion: null,
        },
      });
      if (!done.count) throw conflict('PRESENZE_OFF');
      await audit(tx, {
        companyId,
        action: 'payroll.disable',
        entity: 'PayrollConfig',
        entityId: companyId,
        actorUserId: o.userId,
      });
    });
    res.json({ enabled: false });
  });

  r.get('/payroll/drivers', presenzeReaders, async (_req, res) => {
    const companyId = companyOf(res);
    const info = await loadDriverInfo(
      deps.db,
      companyId,
      await loadPayrollSettings(deps.db, companyId),
    );
    const rows = await deps.db.driver.findMany({
      where: { companyId, ...(employeesOnly(res) ? { employment: 'EMPLOYEE' as const } : {}) },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        active: true,
        payrollCode: true,
        employment: true,
        trasfertista: true,
        payrollG1: true,
        hoursInfoVersion: true,
      },
      orderBy: [{ active: 'desc' }, { lastName: 'asc' }, { firstName: 'asc' }],
    });
    res.json({
      drivers: rows.map(({ hoursInfoVersion, ...d }) => ({
        ...d,
        infoAcknowledged: info !== null && hoursInfoVersion === info.version,
      })),
    });
  });

  r.put('/payroll/drivers/:id', requireRole('ADMIN'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(DriverBody, req.body);
    const before = await deps.db.driver.findFirst({
      where: { id, companyId },
      select: { payrollCode: true, employment: true, trasfertista: true, payrollG1: true },
    });
    if (!before) throw notFound();
    try {
      await deps.db.$transaction(async (tx) => {
        await tx.driver.update({ where: { id }, data: body });
        await audit(tx, {
          companyId,
          action: 'payroll.driver',
          entity: 'Driver',
          entityId: id,
          actorUserId: officeOf(res).userId,
          subjectDriverId: id,
          meta: { before, after: body },
        });
      });
    } catch (e) {
      conflictOnUnique('PAYROLL_CODE_TAKEN')(e);
    }
    res.json({ ok: true });
  });

  return r;
}
