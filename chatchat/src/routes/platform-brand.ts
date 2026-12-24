import express, { Router, type NextFunction, type Request, type Response } from 'express';
import type { AppDeps } from '../app.js';
import {
  apiError,
  principalOf,
  requireCapability,
  requireCsrf,
  requireUser,
} from '../auth/guards.js';
import { loadPrincipal } from '../auth/sessions.js';
import { brandCss, brandEtag, checkLogo, LOGO_MAX_BYTES } from '../services/platform/brand.js';
import { SettingsUnavailableError } from '../services/platform/provider.js';
import { platformAudit } from './platform-settings.js';

/**
 * Марката от мастър панела (AC-PS-10, 11).
 *   POST   /api/v1/platform/brand/logo   сурово тяло — PNG/WebP/JPEG по магическите байтове,
 *                                        ≤ 256 KB, ≤ 1024 px, антивирус ПРЕДИ записа; SVG никога
 *   DELETE /api/v1/platform/brand/logo
 *   GET    /brand.css                     публично: само --brand-accent / --brand-on-accent, ETag
 *   GET    /brand/logo                    публично: логото със своя тип, nosniff
 * Качването е преди JSON парсера (сурово тяло) и СЛЕД сесия, CSRF, способност и втори фактор.
 */

export function platformLogoRouter(deps: AppDeps): Router {
  const router = Router();
  const before = [
    loadPrincipal(deps.sessions),
    requireUser,
    requireCsrf(deps.publicOrigin),
    requireCapability('platform:settings'),
  ];
  const available = (_req: Request, res: Response, next: NextFunction) => {
    if (!deps.platform?.provider.available) return apiError(res, 503, 'settings_unavailable');
    next();
  };
  const raw = express.raw({ type: () => true, limit: LOGO_MAX_BYTES, inflate: false });

  router.post('/platform/brand/logo', ...before, available, raw, async (req, res, next) => {
    try {
      const platform = deps.platform;
      if (!platform) return apiError(res, 503, 'settings_unavailable');
      if (!Buffer.isBuffer(req.body)) return apiError(res, 400, 'invalid_input');
      const checked = checkLogo(req.body);
      if (!checked.ok) return apiError(res, checked.status, checked.code);
      // Антивирус преди записа — без него (или при неясен отговор) нищо не се приема.
      if (!platform.scanner) return apiError(res, 503, 'av_unavailable');
      const verdict = await platform.scanner.scan(req.body);
      if (verdict.status === 'FAILED') return apiError(res, 503, 'av_unavailable');
      if (verdict.status === 'INFECTED') return apiError(res, 422, 'infected');
      const actorId = principalOf(req).user.id;
      const bytes = req.body.length;
      await platform.provider.setLogo(
        {
          mime: checked.mime,
          bytes: req.body,
          sha256: checked.sha256,
          width: checked.width,
          height: checked.height,
        },
        actorId,
        (tx) =>
          platformAudit(tx, actorId, 'platform.brand.logo', {
            action: 'set',
            bytes,
            mime: checked.mime,
          }),
      );
      res.json({ logo: { width: checked.width, height: checked.height, mime: checked.mime } });
    } catch (err) {
      if (err instanceof SettingsUnavailableError)
        return apiError(res, 503, 'settings_unavailable');
      next(err);
    }
  });

  router.delete('/platform/brand/logo', ...before, available, async (req, res, next) => {
    try {
      const platform = deps.platform;
      if (!platform) return apiError(res, 503, 'settings_unavailable');
      const actorId = principalOf(req).user.id;
      await platform.provider.setLogo(null, actorId, (tx) =>
        platformAudit(tx, actorId, 'platform.brand.logo', { action: 'clear' }),
      );
      res.json({ logo: null });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

/** Публичното (без вход): цветовете и логото за екрана за вход, конзолата и писмата. */
export function brandPublicRouter(deps: AppDeps): Router {
  const router = Router();

  // Без заявка към базата при всяко публично извикване: процесът вижда промяната веднага (записът е
  // през него) или по `watch` (≤ 15 s, другите инстанции).
  router.get('/brand.css', (req, res, next) => {
    try {
      const eff = deps.platform?.provider.get();
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      if (!eff) return res.send(':root{}\n');
      const etag = brandEtag(eff);
      res.setHeader('ETag', etag);
      if (req.headers['if-none-match'] === etag) return res.status(304).end();
      res.send(brandCss(eff));
    } catch (err) {
      next(err);
    }
  });

  router.get('/brand/logo', async (_req, res, next) => {
    try {
      const logo = await deps.platform?.provider.logo();
      if (!logo) return res.status(404).end();
      res.setHeader('Content-Type', logo.mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      // Адресът носи версията (`?v=`) — сменя се при ново лого.
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('ETag', `"${logo.sha256}"`);
      res.send(logo.bytes);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
