import { SUPPLIER } from '../../contract/supplier.js';
import type { LandingLang } from '../content.js';
import { contactSection, LANDING } from '../render.js';
import { esc } from '../../domain/html.js';
import { type Crumb, shell } from '../shell.js';
import { FEATURE_IDS, type FeatureId, pathOf } from '../site.js';
import { SITE_UI } from '../ui.js';
import { HUB } from './hub.js';
import { FEATURES } from './index.js';

/**
 * Разделът „Функции“ и страниците на функциите (SPEC инв. 88). Видимият текст и JSON-LD (FAQPage, HowTo,
 * ItemList) идват от един и същ източник, за да не се разминават.
 */

const homeCrumb: Crumb = { name: 'Rotta', id: 'home' };
const hubCrumb = (lang: LandingLang): Crumb => ({ name: SITE_UI[lang].features, id: 'features' });

function demoLink(lang: LandingLang): string {
  const t = LANDING[lang];
  return `mailto:${SUPPLIER.email}?subject=${encodeURIComponent(t.contact.subject)}`;
}

export function renderHub(lang: LandingLang, origin: string): string {
  const h = HUB[lang];
  const cards = FEATURE_IDS.map((id) => {
    const f = FEATURES[id][lang];
    return `<li><h2><a href="${pathOf(`feature:${id}`, lang)}">${esc(f.name)}</a></h2><p>${esc(f.summary)}</p><p class="more" aria-hidden="true">${esc(h.more)}</p></li>`;
  }).join('');
  const listId = `${origin}${pathOf('features', lang)}#list`;
  const list = {
    '@type': 'ItemList',
    '@id': listId,
    name: h.h1,
    itemListElement: FEATURE_IDS.map((id, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: FEATURES[id][lang].name,
      url: `${origin}${pathOf(`feature:${id}`, lang)}`,
    })),
  };
  const main = `<article class="page">
<header class="intro">
  <h1>${esc(h.h1)}</h1>
  <p id="lead" class="lead">${esc(h.lead)}</p>
</header>
<ul class="cards">${cards}</ul>
</article>
${contactSection(lang)}`;
  return shell({
    id: 'features',
    lang,
    origin,
    title: h.title,
    description: h.description,
    keywords: h.keywords,
    crumbs: [homeCrumb, hubCrumb(lang)],
    main,
    graph: [list],
    webPage: { '@type': 'CollectionPage', mainEntity: { '@id': listId } },
  });
}

export function renderFeature(id: FeatureId, lang: LandingLang, origin: string): string {
  const f = FEATURES[id][lang];
  const h = HUB[lang];
  const u = SITE_UI[lang];
  const t = LANDING[lang];
  const self = `feature:${id}` as const;
  const url = `${origin}${pathOf(self, lang)}`;

  const sections = f.sections
    .map(
      (s) =>
        `<section><h2>${esc(s.h2)}</h2><p>${esc(s.text)}</p>` +
        (s.points
          ? `<ul class="points">${s.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
          : '') +
        '</section>',
    )
    .join('');
  const howto = `<section class="howto"><h2>${esc(f.howto.h2)}</h2><ol>${f.howto.steps
    .map((s, i) => `<li id="passo-${i + 1}"><h3>${esc(s.name)}</h3><p>${esc(s.text)}</p></li>`)
    .join('')}</ol></section>`;
  const faq = `<section class="faq-list"><h2>${esc(h.faqH2)}</h2>${f.faq
    .map((q) => `<details><summary><h3>${esc(q.q)}</h3></summary><p>${esc(q.a)}</p></details>`)
    .join('')}</section>`;
  const others = FEATURE_IDS.filter((x) => x !== id)
    .map((x) => {
      const o = FEATURES[x][lang];
      return `<li><a href="${pathOf(`feature:${x}`, lang)}">${esc(o.name)}</a><span>${esc(o.summary)}</span></li>`;
    })
    .join('');
  const figure = f.img
    ? `<figure class="phone"><img src="${f.img.src}" alt="${esc(f.img.alt)}" width="${f.img.width}" height="${f.img.height}" fetchpriority="high" decoding="async"></figure>`
    : '';

  const main = `<article class="page">
<header class="intro${f.img ? ' with-shot' : ''}">
  <div>
    <h1>${esc(f.h1)}</h1>
    <p id="lead" class="lead">${esc(f.lead)}</p>
    <p class="cta"><a class="btn" href="${demoLink(lang)}">${esc(t.hero.demo)}</a><a class="btn ghost" href="${pathOf('home', lang)}#prezzi">${esc(u.pricing)}</a></p>
  </div>
  ${figure}
</header>
<div class="body">${sections}</div>
${howto}
${faq}
<nav class="others" aria-labelledby="others-h"><h2 id="others-h">${esc(h.others)}</h2><ul>${others}</ul><p><a href="${pathOf('features', lang)}">${esc(u.allFeatures)}</a></p></nav>
</article>
${contactSection(lang)}`;

  const faqPage = {
    '@type': 'FAQPage',
    '@id': `${url}#faq`,
    mainEntity: f.faq.map((q) => ({
      '@type': 'Question',
      name: q.q,
      acceptedAnswer: { '@type': 'Answer', text: q.a },
    })),
  };
  const howtoLd = {
    '@type': 'HowTo',
    '@id': `${url}#howto`,
    name: f.howto.h2,
    inLanguage: lang,
    step: f.howto.steps.map((s, i) => ({
      '@type': 'HowToStep',
      position: i + 1,
      name: s.name,
      text: s.text,
      url: `${url}#passo-${i + 1}`,
    })),
  };

  return shell({
    id: self,
    lang,
    origin,
    title: f.title,
    description: f.description,
    keywords: f.keywords,
    crumbs: [homeCrumb, hubCrumb(lang), { name: f.name, id: self }],
    main,
    graph: [faqPage, howtoLd],
    webPage: {
      speakable: { '@type': 'SpeakableSpecification', cssSelector: ['#lead'] },
      ...(f.img
        ? {
            primaryImageOfPage: {
              '@type': 'ImageObject',
              url: `${origin}${f.img.src}`,
              width: f.img.width,
              height: f.img.height,
            },
          }
        : {}),
    },
  });
}
