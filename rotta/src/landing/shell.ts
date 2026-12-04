import { SUPPLIER } from '../contract/supplier.js';
import { builtInTerms } from '../http/routes/legal.js';
import { LANDING_LANGS, type LandingLang } from './content.js';
import { PAGES, pathOf, type PageId } from './site.js';
import { SITE_UI } from './ui.js';

/**
 * Общата рамка на всяка публична страница (SPEC инв. 76, 88): <head> със SEO минимума, шапка, хлебни трохи,
 * колонтитул с правните връзки и JSON-LD. Без inline скриптове (CSP) и без SVG.
 */

const LOCALE: Record<LandingLang, string> = { it: 'it-IT', en: 'en-GB', bg: 'bg-BG' };
const OG_LOCALE: Record<LandingLang, string> = { it: 'it_IT', en: 'en_GB', bg: 'bg_BG' };

export const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
/** JSON в <script type="application/ld+json"> — без „</“ (не може да затвори тага). */
export const ld = (v: unknown): string => JSON.stringify(v).replace(/</g, '\\u003c');

export const ORG_ID = `${SUPPLIER.url}/#organization`;
export const ITALY = { '@type': 'Country', name: 'Italy' } as const;
/** Фирмата зад Rotta: само данните от `supplier.ts`. Пазарът на Rotta (Италия) е на контакта за продажби и на
 *  офертата — не на цялата фирма, чийто възел се споделя с carbonstealth.eu. */
export const ORGANIZATION = {
  '@type': 'Organization',
  '@id': ORG_ID,
  name: SUPPLIER.name,
  legalName: SUPPLIER.name,
  alternateName: SUPPLIER.nameBg,
  url: SUPPLIER.url,
  email: SUPPLIER.email,
  telephone: SUPPLIER.phone.replace(/\s/g, ''),
  vatID: SUPPLIER.vat,
  identifier: { '@type': 'PropertyValue', propertyID: 'EIK', value: SUPPLIER.eik },
  contactPoint: {
    '@type': 'ContactPoint',
    contactType: 'sales',
    email: SUPPLIER.email,
    telephone: SUPPLIER.phone.replace(/\s/g, ''),
    availableLanguage: ['it', 'en', 'bg'],
    areaServed: ITALY,
  },
  address: {
    '@type': 'PostalAddress',
    streetAddress: 'ul. Samuil 3',
    postalCode: '2670',
    addressLocality: 'Bobov Dol',
    addressRegion: 'Kyustendil',
    addressCountry: 'BG',
  },
};

export interface Crumb {
  name: string;
  id: PageId;
}

export interface PageShell {
  /** null — страница извън регистъра (404): без canonical и hreflang, `noindex`. */
  id: PageId | null;
  lang: LandingLang;
  origin: string;
  title: string;
  description: string;
  keywords: string[];
  /** От началната до тази страница включително. */
  crumbs: Crumb[];
  main: string;
  graph?: object[];
  webPage?: Record<string, unknown>;
  ogImage?: string;
  ogImageAlt?: string;
  /** Менюто на началната (котви към разделите); другите страници имат общото меню. */
  nav?: string;
  heroScript?: boolean;
}

export const dateLabel = (iso: string, lang: LandingLang): string =>
  new Intl.DateTimeFormat(LOCALE[lang], { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${iso}T00:00:00Z`),
  );

export const localeOf = (lang: LandingLang): string => LOCALE[lang];

function footer(id: PageId | null, lang: LandingLang, origin: string, updated: string): string {
  const u = SITE_UI[lang];
  const terms = builtInTerms(origin);
  const legal = (
    [
      ['privacy', u.footer.privacy],
      ['terms', u.footer.terms],
      ['dpa', u.footer.dpa],
      ['legal-notice', u.footer.legalNotice],
      ['accessibility', u.footer.accessibility],
    ] as const
  )
    .map(([p, label]) => `<a href="${pathOf(p, lang)}">${esc(label)}</a>`)
    .join(' · ');
  return `<footer class="foot">
  <p>${esc(u.footer.product)} <a href="${SUPPLIER.url}" target="_blank" rel="noopener">${esc(SUPPLIER.name)}</a> (${esc(SUPPLIER.nameBg)}) — ${esc(SUPPLIER.address)} · EIK ${SUPPLIER.eik} · ${esc(SUPPLIER.vat)} · <a href="mailto:${SUPPLIER.email}">${SUPPLIER.email}</a></p>
  <nav aria-label="${esc(u.footer.legal)}"><p>${legal} · <a href="/.well-known/security.txt">${esc(u.footer.security)}</a></p></nav>
  <p><a href="${terms.conditionsUrl}">${esc(u.footer.termsPdf)}</a> · <a href="${terms.dpaUrl}">${esc(u.footer.dpaPdf)}</a></p>
  <p>${esc(u.footer.updated)} <time datetime="${updated}">${esc(dateLabel(updated, lang))}</time> · <span class="langs">${langLinks(id, lang)}</span></p>
  <p class="credit">Created and Designed by <a href="https://carbonstealth.eu" target="_blank" rel="noopener">Carbon Stealth VCC</a></p>
</footer>`;
}

function langLinks(id: PageId | null, lang: LandingLang): string {
  return LANDING_LANGS.map((l) =>
    l === lang
      ? `<a aria-current="true" lang="${l}">${l.toUpperCase()}</a>`
      : `<a href="${pathOf(id ?? 'home', l)}" hreflang="${l}" lang="${l}">${l.toUpperCase()}</a>`,
  ).join('');
}

/** Видимите хлебни трохи — същите имена и адреси като BreadcrumbList. */
export function crumbsNav(crumbs: Crumb[], lang: LandingLang): string {
  const items = crumbs
    .map((c, i) =>
      i === crumbs.length - 1
        ? `<li aria-current="page">${esc(c.name)}</li>`
        : `<li><a href="${pathOf(c.id, lang)}">${esc(c.name)}</a></li>`,
    )
    .join('');
  return `<nav class="crumbs" aria-label="${esc(SITE_UI[lang].crumbs)}"><ol>${items}</ol></nav>`;
}

export function shell(p: PageShell): string {
  const u = SITE_UI[p.lang];
  const home = pathOf('home', p.lang);
  const url = p.id ? `${p.origin}${pathOf(p.id, p.lang)}` : null;
  const updated = p.id ? PAGES[p.id].updated : PAGES.home.updated;
  const image = `${p.origin}${p.ogImage ?? '/landing/og.png'}`;
  const nav =
    p.nav ??
    `<a href="${pathOf('features', p.lang)}">${esc(u.features)}</a><a href="${home}#prezzi">${esc(u.pricing)}</a><a href="${home}#domande">${esc(u.faq)}</a>`;
  const graph = url
    ? {
        '@context': 'https://schema.org',
        '@graph': [
          ORGANIZATION,
          {
            '@type': 'WebSite',
            '@id': `${p.origin}/#website`,
            url: `${p.origin}/`,
            name: 'Rotta',
            inLanguage: LANDING_LANGS,
            publisher: { '@id': ORG_ID },
          },
          {
            '@type': 'WebPage',
            '@id': `${url}#webpage`,
            url,
            name: p.title,
            description: p.description,
            inLanguage: p.lang,
            dateModified: updated,
            isPartOf: { '@id': `${p.origin}/#website` },
            publisher: { '@id': ORG_ID },
            breadcrumb: { '@id': `${url}#breadcrumb` },
            ...p.webPage,
          },
          {
            '@type': 'BreadcrumbList',
            '@id': `${url}#breadcrumb`,
            itemListElement: p.crumbs.map((c, i) => ({
              '@type': 'ListItem',
              position: i + 1,
              name: c.name,
              item: `${p.origin}${pathOf(c.id, p.lang)}`,
            })),
          },
          ...(p.graph ?? []),
        ],
      }
    : null;
  const id = p.id;
  const seo = id
    ? [
        `<meta name="robots" content="index, follow">`,
        `<link rel="canonical" href="${url}">`,
        ...LANDING_LANGS.map(
          (l) => `<link rel="alternate" hreflang="${l}" href="${p.origin}${pathOf(id, l)}">`,
        ),
        `<link rel="alternate" hreflang="x-default" href="${p.origin}${pathOf(id, 'it')}">`,
      ].join('\n')
    : `<meta name="robots" content="noindex">`;

  return `<!doctype html>
<html lang="${p.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
${p.keywords.length ? `<meta name="keywords" content="${esc(p.keywords.join(', '))}">\n` : ''}<meta name="theme-color" content="#13202B">
${seo}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Rotta">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.description)}">
${url ? `<meta property="og:url" content="${url}">\n` : ''}<meta property="og:locale" content="${OG_LOCALE[p.lang]}">
${LANDING_LANGS.filter((l) => l !== p.lang)
  .map((l) => `<meta property="og:locale:alternate" content="${OG_LOCALE[l]}">`)
  .join('\n')}
<meta property="og:image" content="${image}">
<meta property="og:image:alt" content="${esc(p.ogImageAlt ?? u.ogImageAlt)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(p.title)}">
<meta name="twitter:description" content="${esc(p.description)}">
<meta name="twitter:image" content="${image}">
<meta name="twitter:image:alt" content="${esc(p.ogImageAlt ?? u.ogImageAlt)}">
<link rel="icon" href="/landing/icon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="/landing/icon-192.png">
<link rel="preload" href="/fonts/golos.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/landing/landing.css">
<link rel="stylesheet" href="/landing/pages.css">
${graph ? `<script type="application/ld+json">${ld(graph)}</script>\n` : ''}</head>
<body>
<a class="skip" href="#main">${esc(u.skip)}</a>
<header class="top">
  <a class="brand" href="${home}">Rotta</a>
  <nav aria-label="${esc(u.menu)}">${nav}</nav>
  <div class="langs" aria-label="${esc(u.languages)}">${langLinks(p.id, p.lang)}</div>
  <a class="btn ghost" href="/accedi?lang=${p.lang}">${esc(u.login)}</a>
</header>
<main id="main">
${p.id && p.id !== 'home' ? crumbsNav(p.crumbs, p.lang) : ''}${p.main}
</main>
${footer(p.id, p.lang, p.origin, updated)}
${p.heroScript ? '<script src="/landing/hero.js" defer></script>\n' : ''}</body>
</html>
`;
}
