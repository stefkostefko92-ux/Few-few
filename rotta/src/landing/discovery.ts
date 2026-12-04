import { builtInTerms } from '../http/routes/legal.js';
import { LANDING_LANGS } from './content.js';
import { HUB } from './features/hub.js';
import { FEATURES } from './features/index.js';
import { ACCESSIBILITY } from './legal/accessibility.js';
import { CONTRACT_META } from './legal/meta.js';
import { NOTICE } from './legal/notice.js';
import { PRIVACY } from './legal/privacy.js';
import { LANDING } from './render.js';
import { FEATURE_IDS, PAGE_IDS, PAGES, pathOf, type LegalId } from './site.js';

/**
 * robots.txt, sitemap.xml и llms.txt — всички от регистъра (SPEC инв. 88), за да не се разминават с маршрутите.
 */

/** Италианските адреси без префикс на езика: всеки точно (`$`), разделът — с всичко под него. */
export function robotsTxt(origin: string): string {
  const exact = PAGE_IDS.map((id) => pathOf(id, 'it')).filter(
    (p) => p !== '/' && !p.startsWith('/funzionalita/'),
  );
  return [
    'User-agent: *',
    'Allow: /$',
    'Allow: /en/',
    'Allow: /bg/',
    'Allow: /funzionalita/',
    ...exact.map((p) => `Allow: ${p}$`),
    'Allow: /landing/',
    'Allow: /fonts/',
    'Allow: /legale/',
    'Allow: /llms.txt',
    'Disallow: /',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}

export function sitemapXml(origin: string): string {
  const urls = PAGE_IDS.flatMap((id) => {
    const page = PAGES[id];
    const alternates =
      LANDING_LANGS.map(
        (l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${origin}${pathOf(id, l)}"/>`,
      ).join('') +
      `<xhtml:link rel="alternate" hreflang="x-default" href="${origin}${pathOf(id, 'it')}"/>`;
    return LANDING_LANGS.map(
      (l) =>
        `<url><loc>${origin}${pathOf(id, l)}</loc><lastmod>${page.updated}</lastmod>` +
        `<changefreq>${page.changefreq}</changefreq><priority>${page.priority}</priority>${alternates}</url>`,
    );
  }).join('\n');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    `${urls}\n</urlset>\n`
  );
}

const LEGAL_EN: Record<LegalId, { title: string; description: string }> = {
  privacy: PRIVACY.en,
  terms: CONTRACT_META.terms.en,
  dpa: CONTRACT_META.dpa.en,
  'legal-notice': NOTICE.en,
  accessibility: ACCESSIBILITY.en,
};

const name = (title: string) => title.replace(/ — Rotta$/, '');

/** llms.txt по https://llmstxt.org: кратко описание и връзки към английските страници. */
export function llmsTxt(origin: string): string {
  const en = LANDING.en;
  const url = (id: Parameters<typeof pathOf>[0]) => `${origin}${pathOf(id, 'en')}`;
  const terms = builtInTerms(origin);
  return [
    '# Rotta',
    '',
    `> ${en.description}`,
    '',
    'Rotta is a cloud TMS for Italian road hauliers (conto terzi) with an Android app for drivers, made by Carbon Stealth VCC (Bulgaria, EU). Servers in Germany. The office works in Italian, English or Bulgarian; the driver app also in Romanian and Spanish.',
    '',
    '## Pages',
    `- [Rotta](${url('home')}): ${en.description}`,
    `- [${name(HUB.en.title)}](${url('features')}): ${HUB.en.description}`,
    `- [Rotta in Italian](${origin}${pathOf('home', 'it')}) · [Rotta in Bulgarian](${origin}${pathOf('home', 'bg')})`,
    '',
    '## Features',
    ...FEATURE_IDS.map((id) => {
      const f = FEATURES[id].en;
      return `- [${f.name}](${url(`feature:${id}`)}): ${f.description}`;
    }),
    '',
    '## Facts',
    ...en.faq.items.map((x) => `- ${x.q} ${x.a}`),
    '',
    '## Legal',
    ...(Object.keys(LEGAL_EN) as LegalId[]).map(
      (id) => `- [${name(LEGAL_EN[id].title)}](${url(id)}): ${LEGAL_EN[id].description}`,
    ),
    `- [Subscription terms, binding Italian text (PDF)](${terms.conditionsUrl})`,
    `- [Art. 28 GDPR agreement, binding Italian text (PDF)](${terms.dpaUrl})`,
    '- Publisher: Carbon Stealth VCC, https://carbonstealth.eu',
    '',
  ].join('\n');
}
