// sitemap.xml: страниците с hreflang алтернативи, снимките им (Google Images) и клиповете (Google Video).
// Снимките се четат от готовия HTML — влиза точно това, което се вижда на страницата. Клип има само на своята
// страница („watch page“): другаде видеото е карта с линк и не е основното съдържание.

import { ORIGIN, pagePath } from './layout.mjs';
import { VIDEOS } from '../data/videos.mjs';
import { thumbnailPath } from './videos.mjs';

const xml = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// Съдържателните снимки; логото, иконите и флаговете не са за търсене на изображения.
const PHOTO = /<img\b[^>]*\bsrc="(\/img\/(?:3d|cantiere|catalogo|regola|video)\/[^"]+)"/g;
const imagesOf = (html) => [...new Set([...html.matchAll(PHOTO)].map((m) => m[1]))];
const imageEntry = (src) => `    <image:image><image:loc>${ORIGIN}${src}</image:loc></image:image>`;

function videoEntry(t, key) {
  const v = VIDEOS[key];
  const g = t.videos[key];
  return `    <video:video>
      <video:thumbnail_loc>${ORIGIN}${thumbnailPath(key)}</video:thumbnail_loc>
      <video:title>${xml(g.h1)}</video:title>
      <video:description>${xml(g.lead)}</video:description>
      <video:player_loc>https://www.youtube.com/embed/${v.youtube}</video:player_loc>
      <video:duration>${v.seconds}</video:duration>
      <video:publication_date>${v.uploaded}</video:publication_date>
    </video:video>`;
}

// keys: страниците по ред; priority(key), read(t, key) → HTML, lastmod(url, t, key) → дата; pdf: { url, date }.
export function sitemapXml(locales, { keys, priority, read, lastmod, pdf }) {
  const urls = keys.flatMap((key) => {
    const link = (code, t) => `    <xhtml:link rel="alternate" hreflang="${code}" href="${ORIGIN}${pagePath(t, key)}"/>`;
    const alternates = [...locales.map((t) => link(t.htmlLang, t)), link('x-default', locales.find((t) => t.lang === 'it'))];
    return locales.map((t) => {
      const loc = `${ORIGIN}${pagePath(t, key)}`;
      return ['  <url>', `    <loc>${loc}</loc>`, ...alternates,
        `    <lastmod>${lastmod(loc, t, key)}</lastmod>`,
        `    <priority>${priority(key)}</priority>`,
        ...imagesOf(read(t, key)).map(imageEntry),
        ...(VIDEOS[key] ? [videoEntry(t, key)] : []),
        '  </url>'].join('\n');
    });
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"
        xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
${urls.join('\n')}
  <url>
    <loc>${pdf.url}</loc>
    <lastmod>${pdf.date}</lastmod>
    <priority>0.7</priority>
  </url>
</urlset>
`;
}
