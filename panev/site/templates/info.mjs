// Информационните страници: „Chi siamo“ (кой прави планките — старият адрес /chi-siamo още стои в търсачките) и
// речникът на термините (стр. 12 на каталога), за хората, които питат „какво е…“. Текстовете са в
// i18n/<език>/info.mjs. Термините в JSON-LD (DefinedTermSet) са видимите, дума по дума, всеки с котвата си.

import { esc, pagePath, crumbName, ORIGIN } from './layout.mjs';
import { orderCta } from './products.mjs';
import { FAMILY_KEYS } from './families.mjs';
import { cantiereSection } from './cantiere.mjs';
import { COMPANY, CATALOG_PDF } from '../data/products.mjs';

export const INFO_KEYS = ['about', 'glossary'];

const pageUrl = (t, key) => `${ORIGIN}${pagePath(t, key)}`;
const crumbs = (t, key) => `<nav class="crumbs" aria-label="${esc(t.guides.shared.crumbsLabel)}"><a href="${pagePath(t, 'home')}">${esc(crumbName(t, 'home'))}</a><span aria-hidden="true"> › </span><span aria-current="page">${esc(crumbName(t, key))}</span></nav>`;
const row = (k, html) => `<div class="spec-row"><dt>${esc(k)}</dt><dd>${html}</dd></div>`;

// ── Фирмата ──────────────────────────────────────────────────
export function aboutPage(t) {
  const g = t.info.about;
  const c = t.contactsPage.rows;
  const facts = g.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
  const families = FAMILY_KEYS.map((k) => `<div><dt><a href="${pagePath(t, k)}">${esc(t.families[k].crumb)}</a></dt><dd>${esc(t.families[k].kicker)}</dd></div>`).join('');
  return `
<section class="page-head">
  <div class="wrap">
    ${crumbs(t, 'about')}
    <p class="kicker kicker-light">${esc(g.kicker)}</p>
    <h1>${esc(g.h1)}</h1>
    <p class="sec-lead">${esc(g.lead)}</p>
    <div class="hero-cta">
      <a class="btn btn-white" href="${pagePath(t, 'products')}">${esc(t.hero.ctaProducts)}</a>
      <a class="btn btn-outline" href="${pagePath(t, 'contacts')}">${esc(g.contactsCta)}</a>
    </div>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <h2>${esc(g.familiesTitle)}</h2>
    <dl class="term-list">${families}</dl>
  </div>
</section>

<section class="section section-tint">
  <div class="wrap">
    <h2>${esc(g.factsTitle)}</h2>
    <dl class="term-list">${facts}</dl>
    <p class="sec-more"><a href="${pagePath(t, 'patent')}">${esc(t.guides.patent.link)}</a> · <a href="${pagePath(t, 'terms')}">${esc(t.termsPage.title)}</a></p>
  </div>
</section>
${cantiereSection(t, 'about', { title: g.photosTitle, lead: g.photosLead })}

<section class="section section-tint">
  <div class="wrap">
    <h2>${esc(g.dataTitle)}</h2>
    <dl class="spec-card spec-card-plain">
      ${row(c.legal, `${esc(COMPANY.name)}, ${esc(COMPANY.legalSeat)}`)}
      ${row(c.operative, `${esc(COMPANY.operativeSeat)} · <a href="${esc(COMPANY.operativeMap)}" target="_blank" rel="noopener">${esc(g.map)}</a>`)}
      ${row(c.vat, esc(COMPANY.vat))}
      ${row('REA', `${esc(COMPANY.rea)} · ${esc(COMPANY.registry)}`)}
      ${row(c.phone, `<a href="tel:${COMPANY.phoneHref}">${esc(COMPANY.phone)}</a>`)}
      ${row(c.email, `<a href="mailto:${COMPANY.email}">${esc(COMPANY.email)}</a>`)}
    </dl>
  </div>
</section>`;
}

// Страницата е за фирмата: WebPage-ът ѝ е и AboutPage, а основното съдържание е Organization.
export const aboutWebpage = () => ({ '@type': ['WebPage', 'AboutPage'], mainEntity: { '@id': `${ORIGIN}/#organization` } });

// ── Речникът ─────────────────────────────────────────────────
export function glossaryPage(t) {
  const g = t.info.glossary;
  // Линк към клип носи заглавието му: краткото му име („Porte di piano“) тук би значело нещо друго.
  const linkText = (key) => t.videos[key]?.h1 ?? crumbName(t, key);
  const term = ([id, name, text, key]) => `<div id="${id}"><dt>${esc(name)}</dt><dd>${esc(text)}${key ? ` <a href="${pagePath(t, key)}">${esc(linkText(key))}</a>` : ''}</dd></div>`;
  const groups = g.groups.map((x, i) => `
<section class="section${i % 2 ? ' section-tint' : ''}">
  <div class="wrap">
    <h2>${esc(x.title)}</h2>
    <dl class="term-list">${x.terms.map(term).join('')}</dl>
  </div>
</section>`).join('\n');
  return `
<section class="page-head">
  <div class="wrap">
    ${crumbs(t, 'glossary')}
    <p class="kicker kicker-light">${esc(g.kicker)}</p>
    <h1>${esc(g.h1)}</h1>
    <p class="sec-lead">${esc(g.lead)}</p>
  </div>
</section>
${groups}

<section class="section section-tint" id="faq">
  <div class="wrap">
    <h2>${esc(g.faqTitle)}</h2>
    <div class="faq-list">${g.faq.map((x, i) => `
      <details class="faq-item"${i === 0 ? ' open' : ''}>
        <summary><h3>${esc(x.q)}</h3></summary>
        <p>${esc(x.a)}</p>
      </details>`).join('')}
    </div>
    <p class="note">${esc(g.source)} <a href="${CATALOG_PDF}#page=13">${esc(t.guides.shared.catalogPage(12))}</a></p>
  </div>
</section>

${orderCta(t)}`;
}

export function glossaryLd(t) {
  const g = t.info.glossary;
  const url = pageUrl(t, 'glossary');
  const set = { '@id': `${url}#termini` };
  return [
    {
      '@type': 'DefinedTermSet',
      ...set,
      name: g.h1,
      url,
      inLanguage: t.htmlLang,
      isPartOf: { '@id': `${url}#webpage` },
      publisher: { '@id': `${ORIGIN}/#organization` },
      hasDefinedTerm: g.groups.flatMap((x) => x.terms).map(([id, name, description]) => ({
        '@type': 'DefinedTerm', '@id': `${url}#${id}`, url: `${url}#${id}`, name, description, inDefinedTermSet: set,
      })),
    },
    {
      '@type': 'FAQPage',
      '@id': `${url}#faq`,
      inLanguage: t.htmlLang,
      isPartOf: { '@id': `${url}#webpage` },
      mainEntity: g.faq.map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })),
    },
  ];
}

export const glossaryWebpage = (t) => ({ mainEntity: { '@id': `${pageUrl(t, 'glossary')}#termini` } });
