import { Router, type Request, type Response } from 'express';
import { llmsTxt, robotsTxt, sitemapXml } from '../../landing/discovery.js';
import { renderNotFound } from '../../landing/notfound.js';
import { renderPage } from '../../landing/pages.js';
import type { LandingPlan } from '../../landing/render.js';
import { pageAt, SITE_PREFIXES } from '../../landing/site.js';
import { SESSION_COOKIE } from '../guards.js';
import type { AppDeps } from '../deps.js';

/**
 * Публичният сайт на Rotta (SPEC инв. 76, 88): страниците от регистъра в `landing/site.ts` на it, en и bg.
 * Със сесия `/` е приложението (адресите на приложението, поканите и Revolut не се сменят). Само тези страници и
 * техните файлове са за търсачките — всичко останало е `noindex` (инв. 30).
 */

/** Ключът за IndexNow — публичен по протокола (https://www.indexnow.org/documentation). */
export const INDEXNOW_KEY = '75812b45f292e5fc1072e60368bd60ae';
const PLAN_TTL_MS = 60_000;

function indexable(res: Response): void {
  res.removeHeader('X-Robots-Tag');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Vary', 'Cookie');
}

const hasSession = (cookie: string | undefined): boolean =>
  (cookie ?? '').split(';').some((c) => c.trim().startsWith(`${SESSION_COOKIE}=`));

/** Другата форма на адреса (с или без „/“ в края), ако тя е страница от регистъра. */
function canonicalOf(path: string): string | null {
  if (path === '/it' || path === '/it/') return '/';
  if (path === '/') return null;
  const other = path.endsWith('/') ? path.slice(0, -1) : `${path}/`;
  return pageAt(other) ? other : null;
}

export function landingRoutes(deps: AppDeps): Router {
  const r = Router();
  const origin = deps.config.publicUrl.replace(/\/$/, '');
  let cached: { at: number; plans: LandingPlan[] } | null = null;

  async function plans(): Promise<LandingPlan[]> {
    if (cached && Date.now() - cached.at < PLAN_TTL_MS) return cached.plans;
    const rows = await deps.db.subscriptionPlan.findMany({
      where: { active: true },
      orderBy: [{ maxDrivers: { sort: 'asc', nulls: 'last' } }, { months: 'asc' }],
      select: { maxDrivers: true, months: true, priceCents: true },
      take: 24,
    });
    cached = { at: Date.now(), plans: rows };
    return rows;
  }

  r.get('/robots.txt', (_req, res) => {
    indexable(res);
    res.type('text/plain').send(robotsTxt(origin));
  });
  r.get('/sitemap.xml', (_req, res) => {
    indexable(res);
    res.type('application/xml').send(sitemapXml(origin));
  });
  r.get('/llms.txt', (_req, res) => {
    indexable(res);
    res.type('text/plain').send(llmsTxt(origin));
  });

  const key = (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type('text/plain').send(INDEXNOW_KEY);
  };
  r.get('/indexnow-key.txt', key);
  r.get(`/${INDEXNOW_KEY}.txt`, key);

  // Всяка страница от регистъра — точно на каноничния си адрес; другата форма → 301; непознат адрес под
  // /funzionalita/, /en/, /bg/ → 404 на езика му. Останалото отива към приложението (SPA fallback след нас).
  r.use(async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const path = req.path;
    const hit = pageAt(path);
    if (hit) {
      // Влязлият потребител отива направо в приложението.
      if (hit.id === 'home' && hit.lang === 'it' && hasSession(req.headers.cookie)) return next();
      indexable(res);
      const ctx = { origin, plans: hit.id === 'home' ? await plans() : [] };
      return res.type('html').send(renderPage(hit.id, hit.lang, ctx));
    }
    const canonical = canonicalOf(path);
    if (canonical) return res.redirect(301, canonical);
    const site = SITE_PREFIXES.find((s) => path.startsWith(s.prefix));
    if (site) return res.status(404).type('html').send(renderNotFound(site.lang, origin));
    next();
  });

  return r;
}
