import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { audit } from '../../services/audit.js';
import { isInternalUrl } from '../../routing/internal-url.js';
import { probe } from '../../settings/probe.js';
import { isSettingKey, Reauth, VALUE_SCHEMAS, type SettingKey } from '../../settings/schema.js';
import { badRequest, parse } from '../errors.js';
import { officeOf, requirePlatformAdmin } from '../guards.js';
import { nowOf, settingsOf, type AppDeps } from '../deps.js';

/**
 * Мастър панелът — интеграциите (SPEC инв. 63): SMTP на Brevo, OpenCage, OSRM, Firebase. Четенето не връща
 * тайни; записът и връщането към средата искат парола и TOTP; пробата е истинска заявка.
 */

const keyOf = (raw: unknown): SettingKey => {
  if (!isSettingKey(raw)) throw badRequest('UNKNOWN_SETTING');
  return raw;
};

export function masterSettingsRoutes(deps: AppDeps): Router {
  const r = Router();
  r.use('/master', requirePlatformAdmin);
  const settings = settingsOf(deps);

  r.get('/master/settings', async (_req, res) => {
    res.json({ settings: await settings.status() });
  });

  r.put('/master/settings/:key', async (req, res) => {
    const key = keyOf(req.params.key);
    const body = parse(
      VALUE_SCHEMAS[key].extend({ secret: z.string().max(20_000).optional() }).extend(Reauth.shape),
      req.body,
    ) as Record<string, unknown> & { secret?: string; password?: string; totpCode?: string };
    const { secret, password, totpCode, ...value } = body;
    // OSRM получава координатите на шофьорите — само във вътрешната мрежа (SPEC инв. 83).
    if (key === 'osrm' && !isInternalUrl(String(value.url))) throw badRequest('OSRM_NOT_INTERNAL');
    const o = officeOf(res);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, password, totpCode, nowOf(deps));
    await settings.put(key, value, secret, o.userId);
    await audit(deps.db, {
      companyId: null,
      action: 'master.settings',
      entity: 'PlatformSetting',
      entityId: key,
      actorUserId: o.userId,
      meta: { key, secretChanged: Boolean(secret?.trim()) },
    });
    res.json({ settings: await settings.status() });
  });

  r.delete('/master/settings/:key', async (req, res) => {
    const key = keyOf(req.params.key);
    const { password, totpCode } = parse(Reauth, req.body ?? {});
    const o = officeOf(res);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, password, totpCode, nowOf(deps));
    if (await settings.remove(key)) {
      await audit(deps.db, {
        companyId: null,
        action: 'master.settings',
        entity: 'PlatformSetting',
        entityId: key,
        actorUserId: o.userId,
        meta: { key, removed: true },
      });
    }
    res.json({ settings: await settings.status() });
  });

  r.post('/master/settings/:key/test', async (req, res) => {
    const key = keyOf(req.params.key);
    const o = officeOf(res);
    const me = await deps.db.user.findUniqueOrThrow({
      where: { id: o.userId },
      select: { email: true },
    });
    settings.invalidate();
    const result = await probe(key, await settings.current(), deps.config, me, deps.mailerFactory);
    await audit(deps.db, {
      companyId: null,
      action: 'master.settings.test',
      entity: 'PlatformSetting',
      entityId: key,
      actorUserId: o.userId,
      meta: { key, ok: result.ok, error: result.error },
    });
    res.json(result);
  });

  return r;
}
