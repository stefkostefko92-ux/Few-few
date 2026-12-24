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

  /**
   * Дали push работи (SPEC инв. 63, 87): само броеве и кодове — без идентификатори, имена и фирми. Пътят
   * `firebase/health` е по-специфичен от `:key` и е преди него.
   */
  r.get('/master/settings/firebase/health', async (_req, res) => {
    const now = nowOf(deps);
    const firebase = (await settings.current()).firebase;
    const active = { revokedAt: null };
    const [all, withPush, okLast24h, last] = await Promise.all([
      deps.db.device.count({ where: active }),
      deps.db.device.count({ where: { ...active, pushToken: { not: null } } }),
      deps.db.device.count({
        where: { ...active, pushOkAt: { gte: new Date(now.getTime() - 86_400_000) } },
      }),
      // Само грешка от последните 24 часа на активно устройство: стара грешка не е днешният проблем.
      deps.db.device.findFirst({
        where: { ...active, pushFailedAt: { gte: new Date(now.getTime() - 86_400_000) } },
        orderBy: { pushFailedAt: 'desc' },
        select: { pushFailedAt: true, pushError: true },
      }),
    ]);
    res.json({
      enabled: firebase !== null,
      // Без данните на приложението телефоните не стартират Firebase и не се регистрират (инв. 63).
      appConfigured: Boolean(firebase?.app),
      devices: { active: all, withPush, okLast24h },
      lastError:
        last?.pushFailedAt && last.pushError
          ? { code: last.pushError, at: last.pushFailedAt.toISOString() }
          : null,
    });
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
