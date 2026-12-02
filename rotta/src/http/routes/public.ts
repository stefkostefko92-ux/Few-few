import { Router } from 'express';
import { sha256Hex } from '../../auth/crypto.js';
import { publicTripView } from '../../domain/public-view.js';
import { notFound } from '../errors.js';
import { nowOf, type AppDeps } from '../deps.js';

/** Публичното: линкът за клиента (само статус и ETA — инв. 28) и security.txt (CRA, координирано разкриване). */
export function publicRoutes(deps: AppDeps): Router {
  const r = Router();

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
            stops: {
              orderBy: { seq: 'asc' },
              select: {
                seq: true,
                kind: true,
                city: true,
                status: true,
                requiredAt: true,
                windowFrom: true,
                completedAt: true,
                delayEtaAt: true,
              },
            },
          },
        },
      },
    });
    if (!link || link.revokedAt || (link.expiresAt && link.expiresAt <= now)) throw notFound();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.json(publicTripView(link.trip, now));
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

  r.get('/robots.txt', (_req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'));

  return r;
}
