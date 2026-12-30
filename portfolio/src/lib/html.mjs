import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
// html.mjs — минимални помощници за генериране на HTML без зависимости.
// Всичко потребителско минава през esc(); суровият HTML е позволен само за наш код.

export const LANGS = ["bg", "en", "it"];
export const SITE = "https://portfolio.carbonstealth.eu";
export const BRAND = "Carbon Stealth VCC";
export const BRAND_URL = "https://carbonstealth.eu";
export const BRAND_EMAIL = "info@carbonstealth.eu";
/** Телефоните са тези от carbonstealth.eu (NAP еднакъв навсякъде); WhatsApp е на италианския номер. */
export const BRAND_PHONES = { bg: { tel: "+359877414874", label: "+359 877 414 874" }, it: { tel: "+393792969699", label: "+39 379 296 9699" } };
export const phoneOrder = (lang) => (lang === "it" ? ["it", "bg"] : ["bg", "it"]);
export const whatsapp = (text) => `https://wa.me/${BRAND_PHONES.it.tel.slice(1)}?text=${encodeURIComponent(text)}`;
export const BRAND_EIK = "BG208725180";
export const BRAND_ADDRESS = { street: "ул. Самуил 3", city: "Бобов дол", zip: "2670", country: "BG" };

/** Екраниране за текстово съдържание и стойности на атрибути. */
export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Екраниране за JSON вътре в <script type="application/ld+json"> (не позволява затваряне на тага). */
export function jsonLd(obj) {
  return `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`;
}

/** Обединява части, пропуска празни (null/false/undefined). */
export const join = (parts, sep = "\n") => parts.filter((p) => p !== null && p !== undefined && p !== false && p !== "").join(sep);

/** Съкратен HTML списък от масив низове. */
export const ul = (items, cls = "") => `<ul${cls ? ` class="${cls}"` : ""}>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;

/** Единствен източник на истината за пътищата на страниците (локализирани слъгове). */
export const PATHS = {
  hub: { bg: "/bg/", en: "/en/", it: "/it/" },
  pricing: { bg: "/bg/ceni/", en: "/en/pricing/", it: "/it/prezzi/" },
  legal: { bg: "/bg/pravna-informacia/", en: "/en/legal/", it: "/it/note-legali/" },
  projects: { bg: "/bg/proekti/", en: "/en/projects/", it: "/it/progetti/" },
  admin: { bg: "/bg/demo/admin-panel/", en: "/en/demo/admin-panel/", it: "/it/demo/pannello-admin/" },
  quote: { bg: "/bg/oferta/", en: "/en/quote/", it: "/it/preventivo/" },
  blog: { bg: "/bg/blog/", en: "/en/blog/", it: "/it/blog/" },
  local: { bg: "/bg/izrabotka-na-sait/", en: "/en/web-design/", it: "/it/realizzazione-siti/" },
  hosting: { bg: "/bg/hosting-i-poddrazhka/", en: "/en/hosting-and-maintenance/", it: "/it/hosting-e-manutenzione/" },
  a11y: { bg: "/bg/dostapnost/", en: "/en/accessibility/", it: "/it/accessibilita/" },
  brochure: { bg: "/bg/broshura/", en: "/en/brochure/", it: "/it/brochure/" },
  vertical: { bg: "/bg/sait-za/", en: "/en/website-for/", it: "/it/sito-per/" },
};
/** PDF брошурата (tools/brochure.mjs → public/broshura/); линкът е винаги същият. */
export const BROCHURE_PDF = { bg: "/broshura/carbon-stealth-portfolio-bg.pdf", en: "/broshura/carbon-stealth-portfolio-en.pdf", it: "/broshura/carbon-stealth-portfolio-it.pdf" };

/** Рендерите и общите картинки на новия вид (marketing/blender → export.py). */
export const V4 = "/img/v4";

export const demoPath = (lang, demo) => `/${lang}/demo/${demo.slug[lang]}/`;

const PUBLIC_DIR = fileURLToPath(new URL("../../public/", import.meta.url));
/** Статичното превю на демото (tools/previews.mjs) и OG изображението му (tools/og.mjs) — само ако файлът съществува. */
export const previewPath = (lang, demo) => (existsSync(`${PUBLIC_DIR}img/previews/${lang}/${demo.id}.webp`) ? `/img/previews/${lang}/${demo.id}.webp` : null);
export const ogPath = (lang, demo) => (existsSync(`${PUBLIC_DIR}og/${lang}/${demo.id}.jpg`) ? `/og/${lang}/${demo.id}.jpg` : null);

/** Слъг на семейство от Google-стил спецификация („Barlow+Condensed:wght@600;700“ → barlow-condensed). */
export const fontSlug = (family) => family.split(":")[0].replace(/\+/g, "-").toLowerCase();

/** Критичните woff2 на семейството (latin + cyrillic за bg), четени от генерирания CSS при билд —
 *  preload, защото с font-display:optional шрифтът се ползва само ако е пристигнал преди първия рендер. */
const FONT_CSS_DIR = fileURLToPath(new URL("../assets/fonts/", import.meta.url));
const preloadCache = new Map();
export function fontPreloads(fonts, lang) {
  const key = `${fonts.join("|")}:${lang}`;
  if (preloadCache.has(key)) return preloadCache.get(key);
  const out = [];
  for (const f of fonts) {
    const file = `${FONT_CSS_DIR}${fontSlug(f)}.css`;
    if (!existsSync(file)) continue;
    const css = readFileSync(file, "utf8");
    for (const block of css.split("@font-face").slice(1)) {
      const url = block.match(/url\((\/fonts\/[^)]+\.woff2)\)/)?.[1], range = block.match(/unicode-range:\s*([^;]+)/)?.[1] || "";
      const latin = /U\+0000-00FF/.test(range), cyr = /U\+0400-045F/.test(range);
      if (url && (latin || (lang === "bg" && cyr)) && !out.includes(url)) out.push(url);
    }
  }
  const r = out.slice(0, 6); preloadCache.set(key, r); return r;
}

/** hreflang алтернативи за страница с локализирани пътища. */
export function alternates(pathsByLang) {
  const links = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${SITE}${pathsByLang[l]}">`);
  links.push(`<link rel="alternate" hreflang="x-default" href="${SITE}${pathsByLang.bg}">`);
  return links.join("\n");
}

const OG_LOCALE = { bg: "bg_BG", en: "en_GB", it: "it_IT" };

/**
 * Общ <head>. Гарантира: title <60, description <160 (гейтвано в тестовете), canonical, hreflang,
 * OG + Twitter, keywords ≥5 с „Carbon Stealth", theme-color, шрифтове само за тази страница.
 */
export function head({ lang, title, description, keywords, path, paths, fonts, css, themeColor, ogImage, noindex, early = "", extra = "" }) {
  const url = SITE + path;
  const kws = [...new Set([...keywords, "Carbon Stealth"])];
  // Шрифтовете са самостоятелно хостнати (tools/fonts.mjs → /fonts/*.woff2, по един CSS на семейство):
  // нула заявки към Google в продукция, по-бърз LCP, нищо за разкриване в политиката.
  const fontCss = (fonts || []).map((f) => `/assets/fonts/${fontSlug(f)}.css`);
  const preload = fontPreloads(fonts || [], lang).map((u) => `<link rel="preload" as="font" type="font/woff2" href="${u}" crossorigin>`);
  return join([
    `<!doctype html>`,
    `<html lang="${lang}">`,
    `<head>`,
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">`,
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}">`,
    `<meta name="keywords" content="${esc(kws.join(", "))}">`,
    noindex ? `<meta name="robots" content="noindex, follow">` : `<meta name="robots" content="index, follow, max-image-preview:large">`,
    `<link rel="canonical" href="${url}">`,
    paths ? alternates(paths) : null,
    `<meta name="theme-color" content="${themeColor}">`,
    `<meta name="author" content="${BRAND}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:locale" content="${OG_LOCALE[lang]}">`,
    `<meta property="og:site_name" content="Carbon Stealth · Portfolio">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:image" content="${SITE}${ogImage || "/og.png"}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(description)}">`,
    `<meta name="twitter:image" content="${SITE}${ogImage || "/og.png"}">`,
    `<link rel="icon" href="/favicon.ico" sizes="32x32">`,
    `<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">`,
    `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
    `<link rel="alternate" type="application/rss+xml" title="Carbon Stealth Portfolio" href="${PATHS.blog[lang]}feed.xml">`,
    early,
    ...preload,
    ...fontCss.map((c) => `<link rel="stylesheet" href="${c}">`),
    ...css.map((c) => `<link rel="stylesheet" href="${c}">`),
    extra,
    `</head>`,
  ]);
}

/** Футърът, който всеки сайт носи без изключение (законът в потребителските правила). */
export function credit(lang) {
  const t = { bg: "Създаден и проектиран от", en: "Created and Designed by", it: "Creato e progettato da" }[lang];
  return `<p class="credit">${t} <a href="${BRAND_URL}" target="_blank" rel="noopener">Carbon Stealth VCC</a></p>`;
}

/** Организацията — една дефиниция, вградена във всеки JSON-LD граф. */
export const ORG = {
  "@type": "Organization",
  "@id": `${BRAND_URL}/#organization`,
  name: BRAND,
  url: BRAND_URL,
  email: BRAND_EMAIL,
  telephone: BRAND_PHONES.bg.tel,
  contactPoint: [
    { "@type": "ContactPoint", contactType: "sales", telephone: BRAND_PHONES.bg.tel, areaServed: "BG", availableLanguage: ["bg", "en", "it"] },
    { "@type": "ContactPoint", contactType: "sales", telephone: BRAND_PHONES.it.tel, areaServed: "IT", availableLanguage: ["it", "en", "bg"] },
  ],
  vatID: BRAND_EIK,
  logo: { "@type": "ImageObject", url: `${SITE}/logo-square.png`, width: 1024, height: 1024 },
  address: { "@type": "PostalAddress", streetAddress: BRAND_ADDRESS.street, addressLocality: BRAND_ADDRESS.city, postalCode: BRAND_ADDRESS.zip, addressCountry: BRAND_ADDRESS.country },
};

/** Иконите са PNG маски (правилото на собственика „никога SVG“): цветът е currentColor, размерът — от CSS
 * (.ico-<име>), формата — /assets/ico/<име>.png (@2x, растер от оригиналните пътища). */
export const ICON = {
  arrow: `<span class="ico ico-arrow" aria-hidden="true"></span>`,
  check: `<span class="ico ico-check" aria-hidden="true"></span>`,
  phone: `<span class="ico ico-phone" aria-hidden="true"></span>`,
  chat: `<span class="ico ico-chat" aria-hidden="true"></span>`,
  mail: `<span class="ico ico-mail" aria-hidden="true"></span>`,
  pin: `<span class="ico ico-pin" aria-hidden="true"></span>`,
  clock: `<span class="ico ico-clock" aria-hidden="true"></span>`,
  star: `<span class="ico ico-star" aria-hidden="true"></span>`,
  globe: `<span class="ico ico-globe" aria-hidden="true"></span>`,
  cart: `<span class="ico ico-cart" aria-hidden="true"></span>`,
  bolt: `<span class="ico ico-bolt" aria-hidden="true"></span>`,
  shield: `<span class="ico ico-shield" aria-hidden="true"></span>`,
  search: `<span class="ico ico-search" aria-hidden="true"></span>`,
  layers: `<span class="ico ico-layers" aria-hidden="true"></span>`,
  euro: `<span class="ico ico-euro" aria-hidden="true"></span>`,
  heart: `<span class="ico ico-heart" aria-hidden="true"></span>`,
  menu: `<span class="ico ico-menu" aria-hidden="true"></span>`,
};

/** Дата за хора („26 декември 2026 г.“) по езика на страницата. */
export const dateFmt = (iso, lang) => new Date(iso + "T00:00:00Z").toLocaleDateString({ bg: "bg-BG", en: "en-GB", it: "it-IT" }[lang], { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
