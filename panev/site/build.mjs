#!/usr/bin/env node
// Генератор на статичния сайт: site/ (източник) → корена на panev/ (изход).
// Нула зависимости. Пускане: node site/build.mjs  (или npm run build:site)

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import it from './data/i18n/it.mjs';
import en from './data/i18n/en.mjs';
import bg from './data/i18n/bg.mjs';
import { page, ORIGIN } from './templates/layout.mjs';
import { homePage, homeLd } from './templates/home.mjs';
import { productsPage, productsLd } from './templates/products.mjs';
import {
  catalogPage, catalogLd, contactsPage, contactsWebpage, privacyPage, termsPage,
} from './templates/pages.mjs';
import { viewerPage } from './templates/viewer.mjs';
import { familyPage, familyLd, FAMILY_KEYS } from './templates/families.mjs';
import { patentPage, patentLd, wallsPage, wallsLd, GUIDE_KEYS, GUIDE_PARENTS } from './templates/guides.mjs';
import { hubPage, hubLd, videoPage, videoLd, videoWebpage, ogPath, VIDEO_KEYS, VIDEO_PAGE_KEYS, VIDEO_PARENTS } from './templates/videos.mjs';
import { aboutPage, aboutWebpage, glossaryPage, glossaryLd, glossaryWebpage, servicesPage, servicesLd, servicesWebpage, INFO_KEYS } from './templates/info.mjs';
import { sitemapXml } from './templates/sitemap.mjs';
import { CATALOG_PDF } from './data/products.mjs';
import { logoPicture } from './templates/asset.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const locales = [it, en, bg];

// Допълнителните стилове — само на страниците, които ги ползват, с версия от съдържанието, за да
// не остане стар файл в кеша: vista-3d.css (3D рендерите и 3D изгледа), listino.css (таблиците в
// продуктовите карти на тесни места), regola.css (планката, която се регулира в заглавния блок).
const versioned = (file) => `/${file}?v=${createHash('sha256').update(readFileSync(join(ROOT, file))).digest('hex').slice(0, 10)}`;
const VISTA_CSS = versioned('css/vista-3d.css');
const LISTINO_CSS = versioned('css/listino.css');
const REGOLA_CSS = versioned('css/regola.css');
const VIDEO_CSS = versioned('css/video.css');
const SITE_CSS = versioned('css/site.css');
const STYLES = `<link rel="stylesheet" href="${SITE_CSS}">`;

const PAGES = [
  { key: 'home',     body: (t) => homePage(t, locales), ld: (t) => homeLd(t), css: [VISTA_CSS, REGOLA_CSS, VIDEO_CSS] },
  { key: 'products', body: (t) => productsPage(t, locales), ld: (t) => productsLd(t), css: [VISTA_CSS, LISTINO_CSS] },
  { key: 'catalog',  body: (t) => catalogPage(t, locales),  ld: (t) => catalogLd(t) },
  { key: 'contacts', body: (t) => contactsPage(t, locales), webpage: () => contactsWebpage() },
  { key: 'privacy',  body: (t) => privacyPage(t) },
  { key: 'terms',    body: (t) => termsPage(t) },
  // Страниците по семейства: под листата в пътеката (parents).
  ...FAMILY_KEYS.map((key) => ({ key, body: (t) => familyPage(t, key), ld: (t) => familyLd(t, key), css: [VISTA_CSS, LISTINO_CSS, REGOLA_CSS, VIDEO_CSS], parents: ['products'] })),
  // Задълбочените страници: патентът и монтажът върху неравни зидарии (templates/guides.mjs).
  { key: 'patent', body: (t) => patentPage(t), ld: (t) => patentLd(t), css: [VISTA_CSS, REGOLA_CSS], parents: GUIDE_PARENTS.patent },
  { key: 'walls', body: (t) => wallsPage(t), ld: (t) => wallsLd(t), css: [VISTA_CSS, REGOLA_CSS], parents: GUIDE_PARENTS.walls },
  // Инструкциите за монтаж във видео (templates/videos.mjs): хъбът и по една страница за всеки клип; в менюто светва
  // „Istruzioni“ и на страниците на клиповете, а снимката за споделяне е кадър от клипа.
  { key: 'howto', body: (t) => hubPage(t), ld: (t) => hubLd(t), css: [VIDEO_CSS], parents: VIDEO_PARENTS.howto },
  ...VIDEO_KEYS.map((key) => ({ key, active: 'howto', body: (t) => videoPage(t, key), ld: (t) => videoLd(t, key), webpage: (t) => videoWebpage(t, key),
    og: ogPath(key), css: [VIDEO_CSS], parents: VIDEO_PARENTS[key] })),
  // Фирмата, речникът и услугите в Милано (templates/info.mjs): линковете към тях са във футъра.
  { key: 'about', body: (t) => aboutPage(t), webpage: () => aboutWebpage(), css: [REGOLA_CSS] },
  { key: 'glossary', body: (t) => glossaryPage(t), ld: (t) => glossaryLd(t), webpage: (t) => glossaryWebpage(t) },
  { key: 'services', body: (t) => servicesPage(t), ld: (t) => servicesLd(t), webpage: (t) => servicesWebpage(t), css: [REGOLA_CSS] },
];

let written = 0;
for (const t of locales) {
  for (const def of PAGES) {
    const html = page(t, locales, def.key, def.active ?? def.key, def.body(t), {
      ldExtra: def.ld ? def.ld(t) : [],
      parents: def.parents ?? [],
      webpage: def.webpage ? def.webpage(t) : {},
      ...(def.og ? { ogImage: def.og } : {}),
      styles: [STYLES, ...(def.css ?? []).map((href) => `<link rel="stylesheet" href="${href}">`)].join('\n  '),
    });
    const outPath = join(ROOT, t.base.replace(/^\//, ''), t.slugs[def.key]);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, html);
    written++;
  }
  // 3D страницата: собствен документ (визьорът), не layout-а на сайта — виж templates/viewer.mjs.
  // Рамката на началната страница е същият визьор в отделен документ (noindex, извън sitemap).
  writeFileSync(join(ROOT, t.base.replace(/^\//, ''), t.slugs.viewer3d), viewerPage(t, locales));
  writeFileSync(join(ROOT, t.base.replace(/^\//, ''), t.slugs.viewer3dEmbed), viewerPage(t, locales, { embed: true }));
  written += 2;
}

// ── 404 — една обща страница за трите езика ──────────────────
const notFound = `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>404 — Pagina non trovata | Panev Ascensori</title>
  <meta name="robots" content="noindex">
  <meta name="keywords" content="Panev Ascensori, staffe per ascensori, lift brackets, планки за асансьори, pagina non trovata, Carbon Stealth">
  <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
  <link rel="icon" type="image/png" sizes="192x192" href="/img/icon-192.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/img/apple-touch-icon.png">
  <link rel="stylesheet" href="${SITE_CSS}">
</head>
<body>
<main id="main">
  <section class="page-head nf-page"><div class="wrap">
    <a class="nf-logo" href="/">${logoPicture('Panev Ascensori', { width: 180 })}</a>
    <p class="kicker kicker-light">404</p>
    <h1><span lang="it">Pagina non trovata</span><span lang="en">Page not found</span><span lang="bg">Страницата не е намерена</span></h1>
    <p class="sec-lead">L’indirizzo non esiste o è cambiato con il nuovo sito.</p>
    <div class="hero-cta">
      <a class="btn btn-white" href="/">Home · Italiano</a>
      <a class="btn btn-outline" href="/en/" lang="en">English</a>
      <a class="btn btn-outline" href="/bg/" lang="bg">Български</a>
    </div>
    <p class="nf-credit">Created and Designed by <a href="https://carbonstealth.eu" target="_blank" rel="noopener">Carbon Stealth VCC</a></p>
  </div></section>
</main>
</body>
</html>
`;
writeFileSync(join(ROOT, '404.html'), notFound);

// ── sitemap.xml: hreflang, снимки и видео (templates/sitemap.mjs) ──
// lastmod е денят, в който страницата наистина се е сменила: хешът на HTML-а (без реда с версиите на
// стиловете, които се менят с всеки CSS) се пази в site/data/lastmod.json; нов хеш → днешна дата.
// Иначе всеки билд маркира всичко като ново и търсачките спират да вярват на lastmod.
const today = new Date().toISOString().slice(0, 10);
const LASTMOD = join(ROOT, 'site', 'data', 'lastmod.json');
const seen = existsSync(LASTMOD) ? JSON.parse(readFileSync(LASTMOD, 'utf8')) : {};
const stamps = {};
function lastmod(url, file) {
  const content = readFileSync(join(ROOT, file)).toString().replace(/\?v=[0-9a-f]{10}/g, '');
  const hash = createHash('sha256').update(content).digest('hex').slice(0, 16);
  stamps[url] = seen[url]?.hash === hash ? seen[url] : { hash, date: today };
  return stamps[url].date;
}
const fileOf = (t, key) => join(t.base.replace(/^\//, ''), t.slugs[key]);
const prioOf = (key) => key === 'home' ? '1.0'
  : ['products', 'catalog', ...FAMILY_KEYS].includes(key) ? '0.9'
  : ['contacts', 'viewer3d', ...GUIDE_KEYS, ...VIDEO_PAGE_KEYS, ...INFO_KEYS].includes(key) ? '0.8' : '0.3';
// Каталогът PDF (адресът е раздаден като реклама: точно този, без ?v=).
const pdfUrl = `${ORIGIN}${CATALOG_PDF}`;
const sitemap = sitemapXml(locales, {
  keys: [...PAGES.map((def) => def.key), 'viewer3d'],
  priority: prioOf,
  read: (t, key) => readFileSync(join(ROOT, fileOf(t, key)), 'utf8'),
  lastmod: (url, t, key) => lastmod(url, fileOf(t, key)),
  pdf: { url: pdfUrl, date: lastmod(pdfUrl, CATALOG_PDF.replace(/^\//, '')) },
});
writeFileSync(LASTMOD, `${JSON.stringify(stamps, null, 1)}\n`);
writeFileSync(join(ROOT, 'sitemap.xml'), sitemap);

console.log(`[build-site] ${written} страници + sitemap.xml → OK`);
