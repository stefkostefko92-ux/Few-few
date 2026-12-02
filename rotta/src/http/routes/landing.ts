import { Router, type Response } from 'express';
import { LANDING_LANGS, LANDING_PATH, type LandingLang } from '../../landing/content.js';
import { LANDING, LANDING_UPDATED, renderLanding, type LandingPlan } from '../../landing/render.js';
import { SESSION_COOKIE } from '../guards.js';
import { builtInTerms } from './legal.js';
import type { AppDeps } from '../deps.js';

/**
 * Публичната страница на Rotta (SPEC инв. 76): `/` без сесия, `/en/`, `/bg/`. Със сесия `/` е приложението
 * (адресите на приложението, поканите и Revolut не се сменят). Само тези страници и техните файлове са за
 * търсачките — всичко останало е `noindex` (инв. 30).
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

  const page = (lang: LandingLang) => async (_req: unknown, res: Response) => {
    indexable(res);
    res.type('html').send(renderLanding(lang, await plans(), origin));
  };

  // Без наклонена черта в края → с нея (един адрес на страница); /it → / (италианският е по подразбиране).
  r.get(['/en', '/bg', '/it'], (req, res, next) => {
    if (req.path.startsWith('/it')) return res.redirect(301, '/');
    if (!req.path.endsWith('/')) return res.redirect(301, `${req.path}/`);
    next();
  });
  r.get('/', async (req, res, next) => {
    // Влязлият потребител отива направо в приложението (SPA fallback след нас).
    if (hasSession(req.headers.cookie)) return next();
    await page('it')(req, res);
  });
  r.get('/en/', page('en'));
  r.get('/bg/', page('bg'));

  r.get('/robots.txt', (_req, res) => {
    indexable(res);
    res
      .type('text/plain')
      .send(
        [
          'User-agent: *',
          'Allow: /$',
          ...LANDING_LANGS.filter((l) => l !== 'it').map((l) => `Allow: ${LANDING_PATH[l]}`),
          'Allow: /landing/',
          'Allow: /fonts/',
          'Allow: /legale/',
          'Allow: /llms.txt',
          'Disallow: /',
          '',
          `Sitemap: ${origin}/sitemap.xml`,
          '',
        ].join('\n'),
      );
  });

  r.get('/sitemap.xml', (_req, res) => {
    indexable(res);
    const alternates =
      LANDING_LANGS.map(
        (l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${origin}${LANDING_PATH[l]}"/>`,
      ).join('') + `<xhtml:link rel="alternate" hreflang="x-default" href="${origin}/"/>`;
    const urls = LANDING_LANGS.map(
      (l) =>
        `<url><loc>${origin}${LANDING_PATH[l]}</loc><lastmod>${LANDING_UPDATED}</lastmod>` +
        `<changefreq>monthly</changefreq><priority>${l === 'it' ? '1.0' : '0.8'}</priority>${alternates}</url>`,
    ).join('');
    res
      .type('application/xml')
      .send(
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">' +
          `${urls}</urlset>\n`,
      );
  });

  r.get('/llms.txt', (_req, res) => {
    indexable(res);
    const it = LANDING.it;
    res
      .type('text/plain')
      .send(
        [
          '# Rotta',
          '',
          `> ${LANDING.en.description}`,
          '',
          'Rotta is a cloud TMS for Italian road hauliers (conto terzi) with an Android app for drivers, made by Carbon Stealth VCC (EU).',
          '',
          '## Pages',
          `- [Rotta (italiano)](${origin}/): ${it.description}`,
          `- [Rotta (English)](${origin}/en/): ${LANDING.en.description}`,
          `- [Rotta (български)](${origin}/bg/): ${LANDING.bg.description}`,
          '',
          '## What it does',
          ...LANDING.en.rules.items.map((x) => `- ${x.title}: ${x.text}`),
          '',
          '## Facts',
          ...LANDING.en.faq.items.map((x) => `- ${x.q} ${x.a}`),
          '',
          '## Legal',
          `- [Subscription terms (Italian, PDF)](${builtInTerms(origin).conditionsUrl})`,
          `- [Data processing agreement, art. 28 GDPR (Italian, PDF)](${builtInTerms(origin).dpaUrl})`,
          `- Publisher: Carbon Stealth VCC, https://carbonstealth.eu`,
          '',
        ].join('\n'),
      );
  });

  const key = (_req: unknown, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type('text/plain').send(INDEXNOW_KEY);
  };
  r.get('/indexnow-key.txt', key);
  r.get(`/${INDEXNOW_KEY}.txt`, key);

  return r;
}
