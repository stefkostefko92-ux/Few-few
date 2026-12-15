import { randomBytes } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { sha256Hex } from '../../auth/crypto.js';
import { publicTripView } from '../../domain/public-view.js';
import { portalLang } from '../portal-text.js';
import { renderTrackHtml } from '../track-html.js';
import { HttpError, notFound } from '../errors.js';
import { nowOf, type AppDeps } from '../deps.js';
import { sendPortalError } from './portal.js';

/** Публичното: линкът за клиента (само статус и ETA — инв. 28) и security.txt (CRA, координирано разкриване). */
export function publicRoutes(deps: AppDeps): Router {
  const r = Router();

  r.use(
    '/t',
    rateLimit({
      windowMs: 60_000,
      limit: 60,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      handler: (req, res) => sendPortalError(req, res, 429),
    }),
  );

  r.get('/t/:token', async (req, res) => {
    const token = req.params.token ?? '';
    if (!/^[A-Za-z0-9_-]{22}$/.test(token)) throw notFound();
    const now = nowOf(deps);
    const link = await deps.db.trackingLink.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: {
        trip: {
          select: {
            status: true,
            // Името и цветът на превозвача — за да знае клиентът чия е страницата; нищо за шофьора и камиона.
            company: { select: { name: true, brandColor: true } },
            stops: {
              orderBy: { seq: 'asc' },
              select: {
                seq: true,
                kind: true,
                city: true,
                status: true,
                requiredAt: true,
                windowFrom: true,
                windowTo: true,
                completedAt: true,
                delayEtaAt: true,
                // ETA от позициите (инв. 107): в изгледа влиза само закръгленият час.
                gps: { select: { etaAt: true, etaBasisAt: true } },
              },
            },
          },
        },
      },
    });
    if (!link || link.revokedAt || (link.expiresAt && link.expiresAt <= now)) throw notFound();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const view = publicTripView(
      {
        status: link.trip.status,
        stops: link.trip.stops.map(({ gps, ...st }) => ({
          ...st,
          gps: gps && { etaAt: gps.etaAt, basisAt: gps.etaBasisAt },
        })),
      },
      now,
    );
    // Браузърът иска text/html изрично; всичко друго (*/*, application/json) получава JSON (както порталът).
    if (req.accepts(['json', 'html']) === 'json') {
      res.json(view);
      return;
    }
    const nonce = randomBytes(16).toString('base64');
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    );
    res.type('html').send(
      renderTrackHtml(view, {
        lang: portalLang(req.query),
        nonce,
        token,
        company: link.trip.company.name,
        color: link.trip.company.brandColor,
        now,
      }),
    );
  });

  r.use('/t', (err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (err instanceof HttpError && err.status === 404) sendPortalError(req, res, 404);
    else next(err);
  });

  r.get('/.well-known/security.txt', (_req, res) => {
    const expires = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 0, 1)).toISOString();
    res
      .type('text/plain')
      .send(
        [
          'Contact: mailto:security@carbonstealth.eu',
          `Expires: ${expires}`,
          'Preferred-Languages: it, en, bg',
          `Canonical: ${deps.config.publicUrl}/.well-known/security.txt`,
          'Policy: https://carbonstealth.eu/security',
          '',
        ].join('\n'),
      );
  });

  return r;
}
