import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import type { WiredDeps } from '../app.js';
import { appendAudit } from '../audit.js';
import {
  apiError,
  principalOf,
  requireCapability,
  requireCsrf,
  requireUser,
} from '../auth/guards.js';
import { aiConfigOf } from '../services/platform/ai-runtime.js';
import type { PlatformDeps } from '../services/platform/deps.js';
import { viewOf, type EffectiveSettings } from '../services/platform/effective.js';
import { emailConfigOf, emailTestCode } from '../services/platform/mail-runtime.js';
import { PlatformRejection, SettingsUnavailableError } from '../services/platform/provider.js';
import { isSection, validateSection, type Section } from '../services/platform/schema.js';
import { perUserLimit } from './collab-common.js';

/**
 * Мастър панелът (docs/specs/platform-settings.md) — само `platform:settings` (PLATFORM_ADMIN с
 * минат втори фактор), CSRF на всяка промяна. Тайните са само за запис: изгледът казва „зададена
 * ли е“ и откъде. Одитът е платформен (tenantId = null, системната роля) и носи само имената на
 * полетата.
 *   GET  /platform/settings                 ефективните стойности + източник
 *   PUT  /platform/settings/:section        email | ai | brand | limits
 *   POST /platform/settings/email/test      тестово писмо САМО до влезлия човек (5 / 10 мин.)
 *   POST /platform/settings/ai/test         „Провери връзката“ към Vertex (5 / 10 мин.)
 */

const TEST_WINDOW_MS = 10 * 60 * 1000;
const TEST_LIMIT = 5;

/** Включено без нужното за работа → отказ с липсващите полета (AC-PS-05). */
function emailGuard(next: EffectiveSettings): PlatformRejection | null {
  if (!next.email.enabledFlag.value || next.email.enabled) return null;
  const missing = [
    ...(next.email.apiKey.value === '' ? ['apiKey'] : []),
    ...(next.email.fromEmail.value === '' ? ['fromEmail'] : []),
  ];
  return new PlatformRejection('email_incomplete', missing.length > 0 ? missing : ['fromEmail']);
}

/**
 * Платформеният одит (tenantId null) — пише само системната роля (политиката на AuditEvent иска
 * tenantId на контекста). При промяна `target` е транзакцията на самата промяна.
 */
export function platformAudit(
  target: Parameters<typeof appendAudit>[0],
  actorId: string,
  action: string,
  detail: Record<string, unknown>,
): Promise<void> {
  return appendAudit(target, { tenantId: null, actorId, action, detail });
}

export function platformSettingsRouter(deps: WiredDeps): Router {
  const router = Router();
  router.use(
    '/platform',
    requireUser,
    requireCsrf(deps.publicOrigin),
    requireCapability('platform:settings'),
  );
  const emailTestLimit = perUserLimit(TEST_WINDOW_MS, TEST_LIMIT, 'platform-email-test');
  const aiTestLimit = perUserLimit(TEST_WINDOW_MS, TEST_LIMIT, 'platform-ai-test');

  const platformOf = (res: Response): PlatformDeps | null => {
    if (!deps.platform) {
      apiError(res, 503, 'settings_unavailable');
      return null;
    }
    return deps.platform;
  };

  router.get('/platform/settings', async (_req, res, next) => {
    try {
      const platform = platformOf(res);
      if (!platform) return;
      await platform.provider.checkVersion();
      res.json({ settings: viewOf(platform.provider.get(), platform.provider.available) });
    } catch (err) {
      next(err);
    }
  });

  router.put('/platform/settings/:section', async (req: Request, res, next) => {
    try {
      const platform = platformOf(res);
      if (!platform) return;
      const section = String(req.params.section);
      if (!isSection(section)) return apiError(res, 404, 'not_found');
      if (!platform.provider.available) return apiError(res, 503, 'settings_unavailable');
      const checked = validateSection(section as Section, req.body);
      if (!checked.ok) {
        return res
          .status(422)
          .json({ error: checked.code, code: checked.code, fields: checked.fields });
      }
      const actorId = principalOf(req).user.id;
      let summary;
      try {
        summary = await platform.provider.update(
          section,
          checked.patch,
          actorId,
          section === 'email' ? emailGuard : undefined,
          (tx, changed) =>
            platformAudit(tx, actorId, 'platform.settings.update', { section, ...changed }),
        );
      } catch (err) {
        if (err instanceof PlatformRejection) {
          return res.status(422).json({ error: err.code, code: err.code, fields: err.fields });
        }
        if (err instanceof SettingsUnavailableError) {
          return apiError(res, 503, 'settings_unavailable');
        }
        throw err;
      }
      res.json({ settings: viewOf(platform.provider.get(), true), changed: summary });
    } catch (err) {
      next(err);
    }
  });

  router.post('/platform/settings/email/test', emailTestLimit, async (req, res, next) => {
    try {
      const platform = platformOf(res);
      if (!platform) return;
      const p = principalOf(req);
      const eff = platform.provider.get();
      const cfg = emailConfigOf(eff);
      if (!cfg) return apiError(res, 422, 'email_incomplete');
      // Получателят е САМО влезлият човек — никакъв параметър (панелът не е отворен релей).
      const me = await deps.db.user.findUnique({
        where: { id: p.user.id },
        select: { email: true },
      });
      if (!me) return apiError(res, 404, 'not_found');
      const product = eff.brand.productName.value;
      const en = p.user.locale === 'en';
      const subject = en ? `${product}: test email` : `${product}: email di prova`;
      const text = en
        ? `This is a test email from the ${product} master panel. Brevo delivery works.`
        : `Questa è un'email di prova dal pannello master di ${product}. L'invio tramite Brevo funziona.`;
      const result = await platform.mailerFor(cfg).send({
        to: me.email,
        subject,
        text,
        html: `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`,
        idempotencyKey: randomUUID(),
        tag: 'TEST',
      });
      const code = emailTestCode(result);
      await platformAudit(platform.system, p.user.id, 'platform.settings.test', {
        section: 'email',
        ok: code === 'ok',
        code,
      });
      res.json({ result: { ok: code === 'ok', code } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/platform/settings/ai/test', aiTestLimit, async (req, res, next) => {
    try {
      const platform = platformOf(res);
      if (!platform) return;
      const cfg = aiConfigOf(platform.provider.get());
      if (!cfg) return apiError(res, 422, 'ai_incomplete');
      const code = await platform.probeAi(cfg);
      await platformAudit(platform.system, principalOf(req).user.id, 'platform.settings.test', {
        section: 'ai',
        ok: code === 'ok',
        code,
      });
      res.json({ result: { ok: code === 'ok', code } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
