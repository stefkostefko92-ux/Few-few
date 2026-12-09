import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { audit } from '../../services/audit.js';
import { holdModule, isModuleOn, moduleOn } from '../../services/modules.js';
import {
  accountView,
  GeotabLoginSchema,
  labelOf,
  openLogin,
  openSession,
  readUnits,
  sealLogin,
  sealSession,
  WebfleetLoginSchema,
  type TelematicsLogin,
} from '../../telematics/account.js';
import { conflictOnUnique, HttpError, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireExactly, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Телематиката на камиона (SPEC инв. 109): акаунтът на фирмата при Webfleet или Geotab, уредите и връзката
 * камион ↔ уред. Данните за вход не излизат: отговорът и одитът носят само доставчика, акаунта или базата и
 * потребителя.
 */

const reauth = {
  password: z.string().max(256).optional(),
  totpCode: z.string().max(10).optional(),
};
const AccountBody = z.discriminatedUnion('provider', [
  z.strictObject({ provider: z.literal('WEBFLEET'), login: WebfleetLoginSchema, ...reauth }),
  z.strictObject({ provider: z.literal('GEOTAB'), login: GeotabLoginSchema, ...reauth }),
]);
const LinkBody = z.strictObject({ unit: z.string().trim().min(1).max(100).nullable() });

/** Списъкът с уредите — най-много веднъж на 15 s на фирма (Webfleet позволява 6 заявки в минута). */
const UNITS_EVERY_MS = 15_000;

export function telematicsRoutes(deps: AppDeps): Router {
  const r = Router();
  const lastUnits = new Map<string, number>();

  r.get('/telematics', requireRole('ADMIN'), async (_req, res) => {
    const companyId = companyOf(res);
    const enabled = await isModuleOn(deps.db, companyId, 'TELEMATICS');
    const a = await deps.db.telematicsAccount.findUnique({ where: { companyId } });
    res.json({ enabled, account: a ? accountView(a) : null });
  });

  r.put(
    '/telematics/account',
    requireExactly('OWNER'),
    moduleOn(deps, 'TELEMATICS'),
    async (req, res) => {
      const companyId = companyOf(res);
      const o = officeOf(res);
      const body = parse(AccountBody, req.body);
      const now = nowOf(deps);
      // Повторният вход — преди заявката към доставчика: без него сървърът не проверява чужди данни за вход.
      await requireReauth(
        deps.db,
        deps.config.totpKey,
        o.userId,
        body.password,
        body.totpCode,
        now,
      );
      const login: TelematicsLogin =
        body.provider === 'WEBFLEET'
          ? { provider: 'WEBFLEET', ...body.login }
          : { provider: 'GEOTAB', ...body.login };
      // Едно четене на уредите проверява входа, преди да бъде записан.
      const check = await readUnits({ config: deps.config }, login, null);
      if (!check.ok) {
        if (check.error === 'AUTH_FAILED') throw new HttpError(422, 'TELEMATICS_AUTH_FAILED');
        throw new HttpError(502, 'TELEMATICS_UNREACHABLE');
      }
      const session = check.value.session;
      const data = {
        provider: login.provider,
        secretEnc: sealLogin(login, deps.config.settingsKey, companyId),
        sessionEnc: session ? sealSession(session, deps.config.settingsKey, companyId) : null,
        label: labelOf(login),
        username: login.username,
        setById: o.userId,
        setAt: now,
        lastPollAt: null,
        lastOkAt: now,
        lastError: null,
        pausedAt: null,
        backoffUntil: null,
      };
      const saved = await deps.db.$transaction(async (tx) => {
        await holdModule(tx, companyId, 'TELEMATICS');
        const row = await tx.telematicsAccount.upsert({
          where: { companyId },
          create: { companyId, ...data },
          update: data,
        });
        await audit(tx, {
          companyId,
          action: 'telematics.account.set',
          entity: 'TelematicsAccount',
          entityId: companyId,
          actorUserId: o.userId,
          meta: { provider: login.provider, label: data.label, username: data.username },
        });
        return row;
      });
      res.json({ account: accountView(saved) });
    },
  );

  // Махането е посоката на сигурността: без повторен вход (като ключа за SdI).
  r.delete('/telematics/account', requireExactly('OWNER'), async (_req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    await deps.db.$transaction(async (tx) => {
      const gone = await tx.telematicsAccount.deleteMany({ where: { companyId } });
      if (!gone.count) throw notFound();
      await audit(tx, {
        companyId,
        action: 'telematics.account.delete',
        entity: 'TelematicsAccount',
        entityId: companyId,
        actorUserId: o.userId,
      });
    });
    res.json({ ok: true });
  });

  // Само номер, име и регистрационен номер — без позиции; нищо не се пази.
  r.get(
    '/telematics/units',
    requireRole('ADMIN'),
    moduleOn(deps, 'TELEMATICS'),
    async (_req, res) => {
      const companyId = companyOf(res);
      const a = await deps.db.telematicsAccount.findUnique({ where: { companyId } });
      if (!a) throw notFound();
      const now = nowOf(deps).getTime();
      const prev = lastUnits.get(companyId);
      if (prev !== undefined && now - prev < UNITS_EVERY_MS) {
        throw new HttpError(429, 'TELEMATICS_BUSY');
      }
      lastUnits.set(companyId, now);
      const login = openLogin(a, deps.config.settingsKey);
      if (!login) throw new HttpError(422, 'TELEMATICS_AUTH_FAILED');
      const out = await readUnits(
        { config: deps.config },
        login,
        openSession(a, deps.config.settingsKey),
      );
      if (!out.ok) {
        if (out.error === 'AUTH_FAILED') throw new HttpError(422, 'TELEMATICS_AUTH_FAILED');
        if (out.error === 'RATE_LIMITED') throw new HttpError(429, 'TELEMATICS_BUSY');
        throw new HttpError(502, 'TELEMATICS_UNREACHABLE');
      }
      if (out.value.session) {
        await deps.db.telematicsAccount.updateMany({
          where: { companyId, setAt: a.setAt },
          data: { sessionEnc: sealSession(out.value.session, deps.config.settingsKey, companyId) },
        });
      }
      res.json({ units: out.value.units });
    },
  );

  r.put(
    '/vehicles/:id/telematics',
    requireRole('ADMIN'),
    moduleOn(deps, 'TELEMATICS'),
    async (req, res) => {
      const companyId = companyOf(res);
      const id = uuidParam(req);
      const { unit } = parse(LinkBody, req.body);
      const vehicle = await deps.db.vehicle.findFirst({
        where: { id, companyId },
        select: { id: true, telematicsUnit: true },
      });
      if (!vehicle) throw notFound();
      const saved = await deps.db.$transaction(async (tx) => {
        const v = await tx.vehicle
          .update({ where: { id: vehicle.id }, data: { telematicsUnit: unit } })
          .catch(conflictOnUnique('TELEMATICS_UNIT_TAKEN'));
        await audit(tx, {
          companyId,
          action: 'telematics.vehicle.link',
          entity: 'Vehicle',
          entityId: v.id,
          actorUserId: officeOf(res).userId,
          meta: { before: vehicle.telematicsUnit, after: unit },
        });
        return v;
      });
      res.json({
        vehicle: { id: saved.id, plate: saved.plate, telematicsUnit: saved.telematicsUnit },
      });
    },
  );

  return r;
}
