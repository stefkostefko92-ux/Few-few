import { Router, type NextFunction, type Request, type Response } from 'express';
import { MonthParam } from '../../domain/month.js';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { CONTRACT_VERSION } from '../../contract/document.js';
import {
  ConfigBody,
  DEFAULT_CODES,
  configJson,
  forbidsDisciplinary,
  loadPayrollSettings,
  lockDisciplinary,
  settingsOfRow,
} from '../../payroll/config.js';
import { HOURS_INFO_VERSION } from '../../services/shift.js';
import { audit } from '../../services/audit.js';
import { HttpError, badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireExactly, requireRole, requireRoleOr } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Presenze — настройките, включването и шофьорите (SPEC инв. 91). Месеците, отметките и износът са в
 * payroll-months.ts.
 */

const EnableBody = z.strictObject({
  acceptContractVersion: z.string().max(20),
  password: z.string().max(256).optional(),
  totpCode: z.string().max(10).optional(),
});
const DisableBody = z.strictObject({
  password: z.string().max(256).optional(),
  totpCode: z.string().max(10).optional(),
});
const DriverBody = z.strictObject({
  payrollCode: z.string().trim().min(1).max(20).nullable(),
  employment: z.enum(['EMPLOYEE', 'SELF_EMPLOYED', 'AGENCY']),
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
    const s = await loadPayrollSettings(deps.db, companyOf(res));
    res.json({
      config: configJson(s),
      enabled: s.enabled,
      acceptedContractVersion: s.contractVersion,
      contractVersion: CONTRACT_VERSION,
      hoursInfoVersion: HOURS_INFO_VERSION,
    });
  });

  r.put('/payroll/config', requireRole('ADMIN'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(ConfigBody, req.body);
    const data = { ...body, codes: { ...body.codes }, updatedById: o.userId };
    const saved = await deps.db.$transaction(async (tx) => {
      const beforeRow = await tx.payrollConfig.findUnique({ where: { companyId } });
      const row = await tx.payrollConfig.upsert({
        where: { companyId },
        create: { companyId, ...data },
        update: data,
      });
      const after = settingsOfRow(row);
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
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, body.password, body.totpCode, now);
    await deps.db.$transaction(async (tx) => {
      const enabled = { enabledAt: now, enabledById: o.userId, contractVersion: CONTRACT_VERSION };
      const row = await tx.payrollConfig.upsert({
        where: { companyId },
        create: { companyId, codes: { ...DEFAULT_CODES }, ...enabled },
        update: enabled,
      });
      if (forbidsDisciplinary(settingsOfRow(row))) await lockDisciplinary(tx, companyId, o.userId);
      await audit(tx, {
        companyId,
        action: 'payroll.enable',
        entity: 'PayrollConfig',
        entityId: companyId,
        actorUserId: o.userId,
        meta: { contractVersion: CONTRACT_VERSION },
      });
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
        data: { enabledAt: null, enabledById: null, contractVersion: null },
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

  r.get('/payroll/drivers', requireRoleOr('MANAGER', 'PAYROLL'), async (_req, res) => {
    const rows = await deps.db.driver.findMany({
      where: { companyId: companyOf(res) },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        active: true,
        payrollCode: true,
        employment: true,
        hoursInfoVersion: true,
      },
      orderBy: [{ active: 'desc' }, { lastName: 'asc' }, { firstName: 'asc' }],
    });
    res.json({
      drivers: rows.map(({ hoursInfoVersion, ...d }) => ({
        ...d,
        infoAcknowledged: hoursInfoVersion === HOURS_INFO_VERSION,
      })),
    });
  });

  r.put('/payroll/drivers/:id', requireRole('ADMIN'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(DriverBody, req.body);
    const before = await deps.db.driver.findFirst({
      where: { id, companyId },
      select: { payrollCode: true, employment: true },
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
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new HttpError(409, 'PAYROLL_CODE_TAKEN');
      }
      throw e;
    }
    res.json({ ok: true });
  });

  return r;
}
