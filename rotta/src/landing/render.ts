import { SUPPLIER } from '../contract/supplier.js';
import { type LandingFeature, type LandingLang, type LandingText } from './content.js';
import { landingBg } from './content.bg.js';
import { landingEn } from './content.en.js';
import { landingIt } from './content.it.js';
import { FEATURES } from './features/index.js';
import { esc } from '../domain/html.js';
import { ITALY, ORG_ID, shell } from './shell.js';
import { pathOf } from './site.js';
import { SITE_UI } from './ui.js';

/**
 * Началната страница на Rotta (SPEC инв. 76), рендирана на сървъра: без inline скриптове (CSP), стилът и
 * анимацията са файлове под /landing/, иконите са шрифт (никога SVG), цените са от плановете в базата.
 */
export const LANDING: Record<LandingLang, LandingText> = {
  it: landingIt,
  en: landingEn,
  bg: landingBg,
};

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

/** Разделът „Пиши ни“ — еднакъв на началната и на страниците на функциите. */
export function contactSection(lang: LandingLang): string {
  const c = LANDING[lang].contact;
  const mail = `mailto:${SUPPLIER.email}?subject=${encodeURIComponent(c.subject)}`;
  const tel = `tel:${SUPPLIER.phone.replace(/\s/g, '')}`;
  return `<section class="contact">
  <h2>${esc(c.h2)}</h2>
  <p>${esc(c.text)}</p>
  <p class="cta"><a class="btn light" href="${mail}">${esc(c.mail)}</a><a class="btn ghost light" href="${tel}">${esc(c.call)}</a></p>
</section>`;
}

export function renderLanding(lang: LandingLang, plans: LandingPlan[], origin: string): string {
  const t = LANDING[lang];
  const u = SITE_UI[lang];
  const url = `${origin}${pathOf('home', lang)}`;
  const mail = `mailto:${SUPPLIER.email}?subject=${encodeURIComponent(t.contact.subject)}`;
  const hub = pathOf('features', lang);
  // Анкорът е името на функцията, не глаголът на стъпката.
  const featureLink = (f: LandingFeature, l: LandingLang) =>
    `<a href="${pathOf(`feature:${f}`, l)}">${esc(FEATURES[f][l].name)}</a>`;
  const linked = (title: string, feature: LandingFeature | undefined) =>
    feature ? `<a href="${pathOf(`feature:${feature}`, lang)}">${esc(title)}</a>` : esc(title);

  // Цената на месец — същата като в таблицата (`pricing`), без ДДС; един софтуер на трите езика.
  const monthly = plans.map((p) => Math.round(p.priceCents / p.months));
  const softwareId = `${origin}/#software`;
  const app = {
    '@type': 'SoftwareApplication',
    '@id': softwareId,
    name: 'Rotta',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web, Android 8.0+',
    description: t.description,
    url,
    inLanguage: lang,
    image: `${origin}/landing/og.png`,
    publisher: { '@id': ORG_ID },
    ...(monthly.length
      ? {
          offers: {
            '@type': 'AggregateOffer',
            priceCurrency: 'EUR',
            lowPrice: (Math.min(...monthly) / 100).toFixed(2),
            highPrice: (Math.max(...monthly) / 100).toFixed(2),
            offerCount: monthly.length,
            eligibleRegion: ITALY,
            priceSpecification: {
              '@type': 'UnitPriceSpecification',
              priceCurrency: 'EUR',
              unitCode: 'MON',
              valueAddedTaxIncluded: false,
            },
          },
        }
      : {}),
  };
  const faqPage = {
    '@type': 'FAQPage',
    mainEntity: t.faq.items.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };

  const steps = t.flow.steps
    .map(
      (s, i) =>
        `<li class="step"><span class="node" aria-hidden="true">${i + 1}</span><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p>` +
        (s.feature ? `<p class="step-link">${featureLink(s.feature, lang)}</p>` : '') +
        (s.img
          ? `<img class="shot" src="${s.img.src}" alt="${esc(s.img.alt)}" width="360" height="780" loading="lazy" decoding="async">`
          : '') +
        '</li>',
    )
    .join('');
  const rules = t.rules.items
    .map(
      (r) =>
        `<li><span class="glyph" aria-hidden="true">${ICON[r.icon] ?? ''}</span><h3>${linked(r.title, r.feature)}</h3><p>${esc(r.text)}</p></li>`,
    )
    .join('');
  const faq = t.faq.items
    .map((f) => `<details><summary><h3>${esc(f.q)}</h3></summary><p>${esc(f.a)}</p></details>`)
    .join('');

  const main = `<section class="hero">
  <canvas id="route" aria-hidden="true"></canvas>
  <div class="hero-text">
    <h1>${esc(t.hero.h1)}</h1>
    <p id="lead" class="lead">${esc(t.hero.lead)}</p>
    <p class="cta"><a class="btn" href="${mail}">${esc(t.hero.demo)}</a><a class="btn ghost" href="/accedi?lang=${lang}">${esc(t.hero.login)}</a></p>
    <ul class="trust">${t.hero.trust.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
  </div>
  <figure class="phone"><img src="/landing/app-oggi.webp" srcset="/landing/app-oggi-480.webp 480w, /landing/app-oggi.webp 720w" sizes="(max-width: 960px) 260px, 320px" alt="${esc(t.hero.phoneAlt)}" width="390" height="845" fetchpriority="high"></figure>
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
  <p class="more"><a class="btn ghost" href="${hub}">${esc(u.allFeatures)}</a></p>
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
${contactSection(lang)}`;

  return shell({
    id: 'home',
    lang,
    origin,
    title: t.title,
    description: t.description,
    keywords: t.keywords,
    crumbs: [{ name: 'Rotta', id: 'home' }],
    main,
    graph: [app, faqPage],
    webPage: {
      mainEntity: { '@id': softwareId },
      speakable: { '@type': 'SpeakableSpecification', cssSelector: ['#lead'] },
    },
    nav: `<a href="${hub}">${esc(u.features)}</a><a href="#flusso">${esc(t.nav.flow)}</a><a href="#prezzi">${esc(t.nav.pricing)}</a><a href="#domande">${esc(t.nav.faq)}</a>`,
    heroScript: true,
  });
}
