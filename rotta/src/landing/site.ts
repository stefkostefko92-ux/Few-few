import { LANDING_LANGS, type LandingLang } from './content.js';

/**
 * Регистърът на публичните страници (SPEC инв. 88): адресът на всяка страница на всеки език. Маршрутите, hreflang,
 * sitemap.xml, robots.txt, llms.txt и връзките идват само оттук. Страница-раздел завършва на „/“, отделна — без.
 */
export const FEATURE_IDS = [
  'driver-app',
  'gps',
  'invoicing',
  'tacho',
  'cmr',
  'planning',
  'presenze',
  'maintenance',
  'payments',
] as const;
export type FeatureId = (typeof FEATURE_IDS)[number];
export const LEGAL_IDS = ['privacy', 'terms', 'dpa', 'legal-notice', 'accessibility'] as const;
export type LegalId = (typeof LEGAL_IDS)[number];
export type PageId = 'home' | 'features' | `feature:${FeatureId}` | LegalId;

interface PageDef {
  paths: Record<LandingLang, string>;
  /** Последната промяна на съдържанието: видима на страницата, `dateModified` и `lastmod`. */
  updated: string;
  priority: string;
  changefreq: 'monthly' | 'yearly';
}

const feature = (it: string, en: string, bg: string, updated = '2026-12-04'): PageDef => ({
  paths: { it: `/funzionalita/${it}`, en: `/en/features/${en}`, bg: `/bg/funktsii/${bg}` },
  updated,
  priority: '0.8',
  changefreq: 'monthly',
});
const legal = (it: string, en: string, bg: string): PageDef => ({
  paths: { it: `/${it}`, en: `/en/${en}`, bg: `/bg/${bg}` },
  updated: '2026-12-04',
  priority: '0.3',
  changefreq: 'yearly',
});

export const PAGES: Record<PageId, PageDef> = {
  home: {
    paths: { it: '/', en: '/en/', bg: '/bg/' },
    updated: '2026-12-04',
    priority: '1.0',
    changefreq: 'monthly',
  },
  features: {
    paths: { it: '/funzionalita/', en: '/en/features/', bg: '/bg/funktsii/' },
    updated: '2026-12-04',
    priority: '0.9',
    changefreq: 'monthly',
  },
  'feature:driver-app': feature('app-autisti', 'driver-app', 'prilozhenie-za-shofyori'),
  'feature:gps': feature('gps-autisti', 'driver-gps-tracking', 'gps-na-shofyorite'),
  'feature:invoicing': feature(
    'fattura-elettronica',
    'e-invoicing-fatturapa',
    'elektronni-fakturi',
  ),
  'feature:tacho': feature('tachigrafo', 'tachograph', 'tahograf'),
  'feature:cmr': feature('lettera-di-vettura-cmr', 'cmr-consignment-note', 'tovaritelnitsa-cmr'),
  'feature:planning': feature('pianificazione-viaggi', 'trip-planning', 'planirane-na-kursove'),
  'feature:presenze': feature(
    'presenze-ore-autisti',
    'driver-working-hours',
    'rabotno-vreme-na-shofyorite',
    '2026-12-05',
  ),
  'feature:maintenance': feature(
    'manutenzione-mezzi',
    'fleet-maintenance',
    'poddrazhka-na-avtoparka',
    '2026-12-05',
  ),
  'feature:payments': feature(
    'pagamenti-scadenze',
    'payments-and-due-dates',
    'plashtaniya-i-padezhi',
    '2026-12-05',
  ),
  privacy: legal('privacy', 'privacy', 'poveritelnost'),
  terms: legal('condizioni', 'terms', 'usloviya'),
  dpa: legal('accordo-trattamento-dati', 'data-processing-agreement', 'obrabotvane-na-danni'),
  'legal-notice': legal('note-legali', 'legal-notice', 'pravna-informatsiya'),
  accessibility: legal('accessibilita', 'accessibility', 'dostapnost'),
};

export const PAGE_IDS = Object.keys(PAGES) as PageId[];

export const pathOf = (id: PageId, lang: LandingLang): string => PAGES[id].paths[lang];

const BY_PATH = new Map<string, { id: PageId; lang: LandingLang }>(
  PAGE_IDS.flatMap((id) => LANDING_LANGS.map((lang) => [pathOf(id, lang), { id, lang }] as const)),
);

/** Страницата на точно този адрес (каноничната форма) или null. */
export const pageAt = (path: string): { id: PageId; lang: LandingLang } | null =>
  BY_PATH.get(path) ?? null;

/** Адресите, под които непознат адрес е 404 на сайта (не приложението), и езикът им. */
export const SITE_PREFIXES: { prefix: string; lang: LandingLang }[] = [
  { prefix: '/funzionalita/', lang: 'it' },
  { prefix: '/en/', lang: 'en' },
  { prefix: '/bg/', lang: 'bg' },
];
