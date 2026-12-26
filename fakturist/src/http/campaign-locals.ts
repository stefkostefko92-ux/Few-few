import type { Request, Response } from 'express';
import type { Locale } from '../i18n.js';
import { campaignQuery, readCampaign, withQuery } from '../marketing/campaign.js';
import { SITE_PAGES, type SitePageId } from '../seo/pages.js';

/**
 * Етикетът на кампанията (SPEC 93) — само в адресите, еднакво за витрината и правните страници. Вътрешните
 * връзки го носят само когато е изрично в адреса (рекламата); сайтът, от който идва посетителят, отива само
 * във връзката към регистрацията — иначе всеки органичен посетител би разнасял „utm_source=www.google.com“
 * из сайта (SEO, 23.11.2026).
 */
export function campaignLocals(req: Request, res: Response, locale: Locale, base: string): void {
  const selfHost = new URL(base).hostname;
  const explicit = readCampaign(req.query, undefined, selfHost);
  const campaign = explicit ?? readCampaign({}, req.get('referer') ?? undefined, selfHost);
  const carried = campaignQuery(explicit);
  // Страницата зависи от Referer винаги (и без етикет — иначе общ кеш би дал варианта без етикет на всеки,
  // Кодаджията, 25.11.2026); с етикет — изобщо не се пази в общ кеш.
  res.vary('Referer');
  if (campaign) res.set('Cache-Control', 'private');
  // `legalUrl` (src/server.ts) го добавя към връзките към правните документи.
  res.locals.carriedQuery = carried;
  res.locals.urls = Object.fromEntries(
    SITE_PAGES.map((page) => [
      page.id,
      carried ? `${page.paths[locale]}?${carried}` : page.paths[locale],
    ]),
  ) as Record<SitePageId, string>;
  res.locals.appUrls = {
    register: withQuery('/registraciya', locale, campaign),
    login: withQuery('/vhod', locale, null),
  };
}
