import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { CONTRACT_VERSION } from '../../contract/document.js';
import { audit } from '../../services/audit.js';
import { APP_MODULES, isAppModule } from '../../services/modules.js';
import { conflict, notFound, parse } from '../errors.js';
import { companyOf, officeOf, requireExactly, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';
import { recordAcceptance } from '../../services/acceptance.js';
import { dropTelematics } from '../../telematics/account.js';

/**
 * Включване и изключване на модулите (SPEC инв. 102): само OWNER, с повторен вход и — при включване — с приемане
 * на действащата версия на договора. Състоянието и версията се проверяват преди повторния вход, за да не се хаби
 * кодът от TOTP.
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

const moduleParam = (raw: unknown) => {
  const m = typeof raw === 'string' ? raw : '';
  if (!isAppModule(m)) throw notFound();
  return m;
};

export function moduleRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/modules', requireRole('DISPATCHER'), async (_req, res) => {
    const rows = await deps.db.moduleConsent.findMany({ where: { companyId: companyOf(res) } });
    const by = new Map(rows.map((x) => [x.module, x]));
    res.json({
      contractVersion: CONTRACT_VERSION,
      modules: APP_MODULES.map((module) => {
        const on = by.get(module);
        return {
          module,
          enabled: Boolean(on),
          contractVersion: on?.contractVersion ?? null,
          enabledAt: on?.enabledAt.toISOString() ?? null,
        };
      }),
    });
  });

  r.post('/modules/:module/enable', requireExactly('OWNER'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const module = moduleParam(req.params.module);
    const body = parse(EnableBody, req.body);
    if (body.acceptContractVersion !== CONTRACT_VERSION) throw conflict('CONTRACT_VERSION');
    const key = { companyId_module: { companyId, module } };
    if (await deps.db.moduleConsent.findUnique({ where: key })) throw conflict('MODULE_ON');
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, body.password, body.totpCode, now);
    await deps.db.$transaction(async (tx) => {
      const made = await tx.moduleConsent.createMany({
        data: [
          {
            companyId,
            module,
            contractVersion: CONTRACT_VERSION,
            enabledAt: now,
            enabledById: o.userId,
          },
        ],
        skipDuplicates: true,
      });
      if (!made.count) throw conflict('MODULE_ON');
      await audit(tx, {
        companyId,
        action: 'module.enable',
        entity: 'ModuleConsent',
        entityId: companyId,
        actorUserId: o.userId,
        meta: { module, contractVersion: CONTRACT_VERSION },
      });
      await recordAcceptance(tx, { companyId, userId: o.userId, subject: module, at: now });
    });
    res.json({ module, enabled: true, contractVersion: CONTRACT_VERSION });
  });

  // Изключването спира модула; данните остават до срока си и влизат в пълния износ (инв. 67).
  r.post('/modules/:module/disable', requireExactly('OWNER'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const module = moduleParam(req.params.module);
    const body = parse(DisableBody, req.body);
    const where = { companyId, module };
    if (!(await deps.db.moduleConsent.count({ where }))) throw conflict('MODULE_OFF');
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, body.password, body.totpCode, now);
    await deps.db.$transaction(async (tx) => {
      const gone = await tx.moduleConsent.deleteMany({ where });
      if (!gone.count) throw conflict('MODULE_OFF');
      // Чакащите доставки (и тези в изчакване между опитите) не тръгват след ново включване (инв. 105).
      if (module === 'API') {
        await tx.webhookDelivery.updateMany({
          where: { companyId, status: 'PENDING' },
          data: { status: 'CANCELLED' },
        });
      }
      // Чакащите опити към SdI не тръгват след ново включване (инв. 106); проверката на изпратените спира.
      if (module === 'SDI') {
        await tx.sdiSubmission.updateMany({
          where: { companyId, status: 'QUEUED' },
          data: { status: 'FAILED', error: 'MODULE_OFF', nextAttemptAt: null },
        });
      }
      // ETA и пристигането в зоната (инв. 107): флаговете падат, изведеното се трие — ново включване започва
      // отначало, с ново решение на OWNER в GPS профила.
      if (module === 'GPS_ETA') {
        await tx.complianceProfile.updateMany({
          where: { companyId },
          data: { etaFromPositions: false, arrivalDetection: false },
        });
        await tx.stopGps.deleteMany({ where: { companyId } });
      }
      // Телематиката (инв. 109): входът и сесията при доставчика се трият, флагът в профила пада; приетите
      // позиции остават до срока си.
      if (module === 'TELEMATICS') await dropTelematics(tx, companyId);
      await audit(tx, {
        companyId,
        action: 'module.disable',
        entity: 'ModuleConsent',
        entityId: companyId,
        actorUserId: o.userId,
        meta: { module },
      });
    });
    res.json({ module, enabled: false });
  });

  return r;
}
