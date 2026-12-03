import { SUPPLIER } from '../contract/supplier.js';
import { builtInTerms } from '../http/routes/legal.js';
import { LANDING_LANGS, LANDING_PATH, type LandingLang, type LandingText } from './content.js';
import { landingBg } from './content.bg.js';
import { landingEn } from './content.en.js';
import { landingIt } from './content.it.js';

/**
 * Landing страницата на Rotta (SPEC инв. 76), рендирана на сървъра: без inline скриптове (CSP), стилът и
 * анимацията са файлове под /landing/, иконите са шрифт (никога SVG), цените са от плановете в базата.
 */
export const LANDING: Record<LandingLang, LandingText> = {
  it: landingIt,
  en: landingEn,
  bg: landingBg,
};
/** Датата на последната промяна на съдържанието — видима на страницата и в sitemap.xml. */
export const LANDING_UPDATED = '2026-12-02';

export interface LandingPlan {
  maxDrivers: number | null;
  months: number;
  priceCents: number;
}

const ICON: Record<string, string> = {
  ShieldPerson: '\u{f650}',
  History: '\u{e8b3}',
  Schedule: '\u{efd6}',
  Description: '\u{e873}',
  Payments: '\u{ef63}',
  Storefront: '\u{ea12}',
  Route: '\u{eacd}',
  Lock: '\u{e899}',
};

const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
/** JSON в <script type="application/ld+json"> — без „</“ (не може да затвори тага). */
const ld = (v: unknown): string => JSON.stringify(v).replace(/</g, '\\u003c');

const money = (cents: number, locale: string): string =>
  new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(cents / 100);

function pricing(t: LandingText, plans: LandingPlan[]): string {
  if (!plans.length) return `<p class="note">${esc(t.pricing.onRequest)}</p>`;
  const rows = plans
    .map((p) => {
      const who =
        p.maxDrivers === null
          ? t.pricing.unlimited
          : t.pricing.drivers.replace('{n}', String(p.maxDrivers));
      const monthly = t.pricing.perMonth.replace(
        '{price}',
        money(Math.round(p.priceCents / p.months), t.locale),
      );
      return (
        `<tr><th scope="row">${esc(who)}</th><td>${esc(t.pricing.months.replace('{n}', String(p.months)))}</td>` +
        `<td class="num"><strong>${esc(money(p.priceCents, t.locale))}</strong><span>${esc(monthly)}</span></td></tr>`
      );
    })
    .join('');
  return `<table class="prices"><tbody>${rows}</tbody></table><p class="note">${esc(t.pricing.vat)} · ${esc(t.pricing.trial)}</p>`;
}

export function renderLanding(lang: LandingLang, plans: LandingPlan[], origin: string): string {
  const t = LANDING[lang];
  const url = `${origin}${LANDING_PATH[lang]}`;
  const terms = builtInTerms(origin);
  const mail = `mailto:${SUPPLIER.email}?subject=${encodeURIComponent(t.contact.subject)}`;
  const tel = `tel:${SUPPLIER.phone.replace(/\s/g, '')}`;
  const updated = new Intl.DateTimeFormat(t.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${LANDING_UPDATED}T00:00:00Z`),
  );

  const prices = plans.map((p) => p.priceCents);
  const org = {
    '@type': 'Organization',
    '@id': `${SUPPLIER.url}/#organization`,
    name: SUPPLIER.name,
    alternateName: SUPPLIER.nameBg,
    url: SUPPLIER.url,
    email: SUPPLIER.email,
    telephone: SUPPLIER.phone.replace(/\s/g, ''),
    vatID: SUPPLIER.vat,
    address: {
      '@type': 'PostalAddress',
      streetAddress: 'ul. Samuil 3',
      postalCode: '2670',
      addressLocality: 'Bobov Dol',
      addressRegion: 'Kyustendil',
      addressCountry: 'BG',
    },
  };
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      org,
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: `${origin}/`,
        name: 'Rotta',
        inLanguage: LANDING_LANGS,
        publisher: { '@id': org['@id'] },
      },
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: t.title,
        description: t.description,
        inLanguage: lang,
        dateModified: LANDING_UPDATED,
        isPartOf: { '@id': `${origin}/#website` },
        speakable: { '@type': 'SpeakableSpecification', cssSelector: ['#lead', '.faq'] },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Rotta', item: url }],
      },
      {
        '@type': 'SoftwareApplication',
        name: 'Rotta',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web, Android 8.0+',
        description: t.description,
        url,
        inLanguage: lang,
        areaServed: { '@type': 'Country', name: 'Italy' },
        image: `${origin}/landing/og.png`,
        publisher: { '@id': org['@id'] },
        ...(prices.length
          ? {
              offers: {
                '@type': 'AggregateOffer',
                priceCurrency: 'EUR',
                lowPrice: (Math.min(...prices) / 100).toFixed(2),
                highPrice: (Math.max(...prices) / 100).toFixed(2),
                offerCount: prices.length,
              },
            }
          : {}),
      },
      {
        '@type': 'FAQPage',
        mainEntity: t.faq.items.map((f) => ({
          '@type': 'Question',
          name: f.q,
          acceptedAnswer: { '@type': 'Answer', text: f.a },
        })),
      },
    ],
  };

  const alternates = LANDING_LANGS.map(
    (l) => `<link rel="alternate" hreflang="${l}" href="${origin}${LANDING_PATH[l]}">`,
  ).join('\n');
  const langLinks = LANDING_LANGS.map((l) =>
    l === lang
      ? `<a aria-current="true" lang="${l}">${l.toUpperCase()}</a>`
      : `<a href="${LANDING_PATH[l]}" hreflang="${l}" lang="${l}">${l.toUpperCase()}</a>`,
  ).join('');

  const steps = t.flow.steps
    .map(
      (s, i) =>
        `<li class="step"><span class="node" aria-hidden="true">${i + 1}</span><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p>` +
        (s.img
          ? `<img class="shot" src="${s.img.src}" alt="${esc(s.img.alt)}" width="360" height="780" loading="lazy" decoding="async">`
          : '') +
        '</li>',
    )
    .join('');
  const rules = t.rules.items
    .map(
      (r) =>
        `<li><span class="glyph" aria-hidden="true">${ICON[r.icon] ?? ''}</span><h3>${esc(r.title)}</h3><p>${esc(r.text)}</p></li>`,
    )
    .join('');
  const faq = t.faq.items
    .map((f) => `<details><summary><h3>${esc(f.q)}</h3></summary><p>${esc(f.a)}</p></details>`)
    .join('');

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(t.title)}</title>
<meta name="description" content="${esc(t.description)}">
<meta name="keywords" content="${esc(t.keywords.join(', '))}">
<meta name="robots" content="index, follow">
<meta name="theme-color" content="#13202B">
<link rel="canonical" href="${url}">
${alternates}
<link rel="alternate" hreflang="x-default" href="${origin}/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Rotta">
<meta property="og:title" content="${esc(t.title)}">
<meta property="og:description" content="${esc(t.description)}">
<meta property="og:url" content="${url}">
<meta property="og:locale" content="${t.ogLocale}">
<meta property="og:image" content="${origin}/landing/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(t.title)}">
<meta name="twitter:description" content="${esc(t.description)}">
<meta name="twitter:image" content="${origin}/landing/og.png">
<link rel="icon" href="/landing/icon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="/landing/icon-192.png">
<link rel="preload" href="/fonts/golos.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/landing/landing.css">
<script type="application/ld+json">${ld(graph)}</script>
</head>
<body>
<a class="skip" href="#main">${esc(t.skip)}</a>
<header class="top">
  <a class="brand" href="${LANDING_PATH[lang]}">Rotta</a>
  <nav aria-label="${esc(t.nav.menu)}">
    <a href="#flusso">${esc(t.nav.flow)}</a><a href="#regole">${esc(t.nav.rules)}</a><a href="#prezzi">${esc(t.nav.pricing)}</a><a href="#domande">${esc(t.nav.faq)}</a>
  </nav>
  <div class="langs" aria-label="${esc(t.footer.languages)}">${langLinks}</div>
  <a class="btn ghost" href="/accedi?lang=${lang}">${esc(t.nav.login)}</a>
</header>
<main id="main">
<section class="hero">
  <canvas id="route" aria-hidden="true"></canvas>
  <div class="hero-text">
    <h1>${esc(t.hero.h1)}</h1>
    <p id="lead" class="lead">${esc(t.hero.lead)}</p>
    <p class="cta"><a class="btn" href="${mail}">${esc(t.hero.demo)}</a><a class="btn ghost" href="/accedi?lang=${lang}">${esc(t.hero.login)}</a></p>
    <ul class="trust">${t.hero.trust.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
  </div>
  <figure class="phone"><img src="/landing/app-oggi.webp" alt="${esc(t.hero.phoneAlt)}" width="390" height="845" fetchpriority="high"></figure>
</section>
<section id="flusso" class="flow">
  <h2>${esc(t.flow.h2)}</h2>
  <p class="sub">${esc(t.flow.lead)}</p>
  <ol class="steps">${steps}</ol>
</section>
<section id="regole" class="rules">
  <h2>${esc(t.rules.h2)}</h2>
  <p class="sub">${esc(t.rules.lead)}</p>
  <ul class="rule-list">${rules}</ul>
</section>
<section id="prezzi" class="pricing">
  <h2>${esc(t.pricing.h2)}</h2>
  <p class="sub">${esc(t.pricing.lead)}</p>
  ${pricing(t, plans)}
</section>
<section id="domande" class="faq">
  <h2>${esc(t.faq.h2)}</h2>
  ${faq}
</section>
<section class="contact">
  <h2>${esc(t.contact.h2)}</h2>
  <p>${esc(t.contact.text)}</p>
  <p class="cta"><a class="btn light" href="${mail}">${esc(t.contact.mail)}</a><a class="btn ghost light" href="${tel}">${esc(t.contact.call)}</a></p>
</section>
</main>
<footer class="foot">
  <p>${esc(t.footer.product)} <a href="${SUPPLIER.url}" target="_blank" rel="noopener">${esc(SUPPLIER.name)}</a> (${esc(SUPPLIER.nameBg)}) — ${esc(SUPPLIER.address)} · EIK ${SUPPLIER.eik} · ${esc(SUPPLIER.vat)} · <a href="mailto:${SUPPLIER.email}">${SUPPLIER.email}</a></p>
  <p><a href="${terms.conditionsUrl}">${esc(t.footer.conditions)}</a> · <a href="${terms.dpaUrl}">${esc(t.footer.dpa)}</a> · <a href="/.well-known/security.txt">${esc(t.footer.security)}</a></p>
  <p>${esc(t.footer.updated)} <time datetime="${LANDING_UPDATED}">${esc(updated)}</time> · <span class="langs">${langLinks}</span></p>
  <p class="credit">Created and Designed by <a href="https://carbonstealth.eu" target="_blank" rel="noopener">Carbon Stealth VCC</a></p>
</footer>
<script src="/landing/hero.js" defer></script>
</body>
</html>
`;
}
