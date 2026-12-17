import { Router, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { randomBytes } from 'node:crypto';
import { randomToken, sha256Hex } from '../../auth/crypto.js';
import { portalView } from '../../domain/portal-view.js';
import { audit } from '../../services/audit.js';
import { renderPod } from '../../services/pod.js';
import { HttpError, notFound, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';
import { renderPortalError, renderPortalHtml } from '../portal-html.js';
import { portalLang } from '../portal-text.js';

/**
 * Порталът на възложителя (SPEC инв. 73): таен линк по клиент, само хешът е в базата; един активен линк;
 * изтича след година. Клиентът вижда своите курсове (−30/+14 дни), без шофьор, координати и цена, и POD-а
 * на доставените си доставки.
 */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const langOf = (req: Request) => portalLang(req.query);

/** В браузъра — страница на езика на клиента, без подробности защо; иначе JSON (SPEC инв. 73). */
export function sendPortalError(req: Request, res: Response, status: 404 | 429): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (req.accepts(['json', 'html']) !== 'html') {
    res.status(status).json({ error: status === 404 ? 'NOT_FOUND' : 'TOO_MANY_REQUESTS' });
    return;
  }
  const nonce = randomBytes(16).toString('base64');
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'none'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  );
  res
    .status(status)
    .type('html')
    .send(renderPortalError(langOf(req), status === 404 ? 'notFound' : 'tooMany', nonce));
}
const LINK_DAYS = 365;
const DAY = 86_400_000;

export function portalPublicRoutes(deps: AppDeps): Router {
  const r = Router();
  r.use(
    '/c',
    rateLimit({
      windowMs: 60_000,
      limit: 60,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      handler: (req, res) => sendPortalError(req, res, 429),
    }),
  );

  async function linkOf(token: string | undefined) {
    if (!token || !TOKEN.test(token)) throw notFound();
    const now = nowOf(deps);
    const link = await deps.db.customerPortalLink.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: {
        customer: { select: { id: true, name: true } },
        company: { select: { name: true, brandColor: true } },
      },
    });
    if (!link || link.revokedAt || link.expiresAt <= now) throw notFound();
    // Последното ползване — най-много веднъж на час, без IP и без браузър (минимум данни).
    if (!link.lastUsedAt || now.getTime() - link.lastUsedAt.getTime() > 3_600_000) {
      await deps.db.customerPortalLink.update({
        where: { id: link.id },
        data: { lastUsedAt: now },
      });
    }
    return link;
  }

  r.get('/c/:token', async (req, res) => {
    const link = await linkOf(req.params.token);
    const now = nowOf(deps);
    const c = link.customerId;
    const trips = await deps.db.trip.findMany({
      where: {
        companyId: link.companyId,
        date: { gte: new Date(now.getTime() - 30 * DAY), lte: new Date(now.getTime() + 14 * DAY) },
        OR: [{ customerId: c }, { stops: { some: { customerId: c } } }],
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 300,
      select: {
        id: true,
        date: true,
        reference: true,
        status: true,
        customerId: true,
        stops: {
          orderBy: { seq: 'asc' },
          select: {
            id: true,
            seq: true,
            kind: true,
            name: true,
            city: true,
            status: true,
            requiredAt: true,
            windowFrom: true,
            windowTo: true,
            completedAt: true,
            delayEtaAt: true,
            customerId: true,
            // ETA от позициите (инв. 107): в изгледа влиза само закръгленият час.
            gps: { select: { etaAt: true, etaBasisAt: true } },
          },
        },
      },
    });
    const view = portalView(
      c,
      trips.map((t) => ({
        ...t,
        stops: t.stops.map(({ gps, ...st }) => ({
          ...st,
          gps: gps && { etaAt: gps.etaAt, basisAt: gps.etaBasisAt },
        })),
      })),
      now,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    // Браузърът иска text/html изрично; всичко друго (*/*, application/json) получава JSON.
    if (req.accepts(['json', 'html']) === 'json') {
      res.json({ customer: link.customer.name, company: link.company.name, ...view });
      return;
    }
    const nonce = randomBytes(16).toString('base64');
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    );
    res.type('html').send(
      renderPortalHtml(view, {
        lang: langOf(req),
        nonce,
        token: req.params.token ?? '',
        company: link.company.name,
        customer: link.customer.name,
        color: link.company.brandColor,
      }),
    );
  });

  r.get('/c/:token/pod/:id', async (req, res) => {
    const link = await linkOf(req.params.token);
    const stopId = uuidParam(req);
    const stop = await deps.db.stop.findFirst({
      where: { id: stopId, companyId: link.companyId, kind: 'DELIVERY', status: 'DONE' },
      select: { customerId: true, trip: { select: { customerId: true } } },
    });
    if (
      !stop ||
      (stop.customerId !== link.customerId && stop.trip.customerId !== link.customerId)
    ) {
      throw notFound();
    }
    const lang = portalLang(req.query);
    const pdf = await renderPod(deps.db, deps.config, link.companyId, stopId, lang);
    if (!pdf) throw notFound();
    await audit(deps.db, {
      companyId: link.companyId,
      action: 'portal.pod',
      entity: 'Stop',
      entityId: stopId,
      meta: { customerId: link.customerId },
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.type('application/pdf').send(pdf);
  });

  r.use('/c', (err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (err instanceof HttpError && err.status === 404) sendPortalError(req, res, 404);
    else next(err);
  });

  return r;
}

export function portalOfficeRoutes(deps: AppDeps): Router {
  const r = Router();
  const MIN = requireRole('DISPATCHER');

  const customerOf = async (companyId: string, id: string) => {
    const c = await deps.db.customer.findFirst({ where: { id, companyId }, select: { id: true } });
    if (!c) throw notFound();
  };

  r.get('/customers/:id/portal-link', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await customerOf(companyId, id);
    const link = await deps.db.customerPortalLink.findFirst({
      where: { customerId: id, companyId, revokedAt: null, expiresAt: { gt: nowOf(deps) } },
      select: { createdAt: true, expiresAt: true, lastUsedAt: true },
    });
    res.json({ link });
  });

  r.post('/customers/:id/portal-link', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await customerOf(companyId, id);
    const token = randomToken(32);
    const now = nowOf(deps);
    await deps.db.$transaction(async (tx) => {
      await tx.customerPortalLink.updateMany({
        where: { customerId: id, companyId, revokedAt: null },
        data: { revokedAt: now },
      });
      const link = await tx.customerPortalLink.create({
        data: {
          companyId,
          customerId: id,
          tokenHash: sha256Hex(token),
          createdById: officeOf(res).userId,
          expiresAt: new Date(now.getTime() + LINK_DAYS * DAY),
        },
      });
      await audit(tx, {
        companyId,
        action: 'portal.link.create',
        entity: 'Customer',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { linkId: link.id },
      });
    });
    // Токенът се показва само сега — в базата е хешът.
    res.status(201).json({ url: `${deps.config.publicUrl}/c/${token}` });
  });

  r.delete('/customers/:id/portal-link', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await customerOf(companyId, id);
    await deps.db.$transaction(async (tx) => {
      const gone = await tx.customerPortalLink.updateMany({
        where: { customerId: id, companyId, revokedAt: null },
        data: { revokedAt: nowOf(deps) },
      });
      if (gone.count) {
        await audit(tx, {
          companyId,
          action: 'portal.link.revoke',
          entity: 'Customer',
          entityId: id,
          actorUserId: officeOf(res).userId,
        });
      }
    });
    res.json({ ok: true });
  });

  return r;
}
