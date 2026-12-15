import { type Block, contractDocument } from '../../contract/document.js';
import { builtInTerms } from '../../http/routes/legal.js';
import type { LandingLang } from '../content.js';
import { esc } from '../../domain/html.js';
import { shell } from '../shell.js';
import { type LegalId, pathOf } from '../site.js';
import { SITE_UI } from '../ui.js';
import { ACCESSIBILITY } from './accessibility.js';
import { CONTRACT_TRANSLATIONS } from './contract.js';
import { CONTRACT_META } from './meta.js';
import { NOTICE } from './notice.js';
import { PRIVACY } from './privacy.js';
import type { LegalText } from './types.js';

/**
 * Правните страници (SPEC инв. 88). Условията и договорът по чл. 28 на италиански идват от същия източник като
 * PDF-а; на en/bg — от превода на същата версия, с бележка, че важи само италианският текст.
 */

const TEXTS: Record<
  'privacy' | 'legal-notice' | 'accessibility',
  Record<LandingLang, LegalText>
> = {
  privacy: PRIVACY,
  'legal-notice': NOTICE,
  accessibility: ACCESSIBILITY,
};

function label(id: LegalId, lang: LandingLang): string {
  const f = SITE_UI[lang].footer;
  const map: Record<LegalId, string> = {
    privacy: f.privacy,
    terms: f.terms,
    dpa: f.dpa,
    'legal-notice': f.legalNotice,
    accessibility: f.accessibility,
  };
  return map[id];
}

function translationNote(id: LegalId, lang: LandingLang): string {
  if (lang === 'it') return '';
  const t = SITE_UI[lang].translation;
  return `<p class="translation-note">${esc(t.note)} <a href="${pathOf(id, 'it')}" hreflang="it" lang="it">${esc(t.link)}</a></p>`;
}

/** Блоковете на договора като HTML: заглавието е H1, точките са с номерата си, поредните `li` са един списък. */
function blocksHtml(blocks: Block[]): { head: string; toc: string; body: string } {
  let head = '';
  const toc: string[] = [];
  const body: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) body.push(`<ul class="clauses">${list.join('')}</ul>`);
    list = [];
  };
  const lead = (l?: string) => (l ? `<strong>${esc(l)}</strong> ` : '');
  for (const b of blocks) {
    if (b.k === 'sign') continue;
    if (b.k !== 'li') flush();
    if (b.k === 'title') head += `<h1>${esc(b.text)}</h1>`;
    else if (b.k === 'subtitle') head += `<p class="subtitle">${esc(b.text)}</p>`;
    else if (b.k === 'h2') {
      const anchor = `art-${toc.length + 1}`;
      toc.push(`<li><a href="#${anchor}">${esc(b.text)}</a></li>`);
      body.push(`<h2 id="${anchor}">${esc(b.text)}</h2>`);
    } else if (b.k === 'li') list.push(`<li>${lead(b.lead)}${esc(b.text)}</li>`);
    else if (toc.length === 0) head += `<p class="party">${lead(b.lead)}${esc(b.text)}</p>`;
    else body.push(`<p>${lead(b.lead)}${esc(b.text)}</p>`);
  }
  flush();
  return { head, toc: toc.join(''), body: body.join('\n') };
}

function contractPage(id: 'terms' | 'dpa', lang: LandingLang, origin: string): string {
  const kind = id === 'terms' ? 'conditions' : 'dpa';
  const blocks =
    lang === 'it'
      ? contractDocument({ kind, party: null, date: new Date() })
      : CONTRACT_TRANSLATIONS[lang][kind];
  const u = SITE_UI[lang];
  const terms = builtInTerms(origin);
  const pdf = id === 'terms' ? terms.conditionsUrl : terms.dpaUrl;
  const { head, toc, body } = blocksHtml(blocks);
  const meta = CONTRACT_META[id][lang];
  const main = `<article class="page legal">
<header class="intro">${head}
${translationNote(id, lang)}<p class="pdf"><a class="btn ghost" href="${pdf}">${esc(u.pdf)}</a></p>
</header>
<nav class="toc" aria-label="${esc(u.menu)}"><ol>${toc}</ol></nav>
<div class="body">${body}</div>
</article>`;
  return shell({
    id,
    lang,
    origin,
    title: meta.title,
    description: meta.description,
    keywords: meta.keywords,
    crumbs: [
      { name: 'Rotta', id: 'home' },
      { name: label(id, lang), id },
    ],
    main,
  });
}

function textPage(
  id: 'privacy' | 'legal-notice' | 'accessibility',
  lang: LandingLang,
  origin: string,
): string {
  const t = TEXTS[id][lang];
  const sections = t.sections
    .map((s) => {
      const paras = s.paras.map((x) => `<p>${esc(x)}</p>`).join('');
      const items = s.items
        ? `<ul class="points">${s.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
        : '';
      const links = s.links
        ? `<p class="see">${s.links.map((l) => `<a href="${pathOf(l.id, lang)}">${esc(l.label)}</a>`).join(' · ')}</p>`
        : '';
      return `<section><h2>${esc(s.h2)}</h2>${paras}${items}${links}</section>`;
    })
    .join('\n');
  const main = `<article class="page legal">
<header class="intro"><h1>${esc(t.h1)}</h1><p id="lead" class="lead">${esc(t.intro)}</p></header>
<div class="body">${sections}</div>
</article>`;
  return shell({
    id,
    lang,
    origin,
    title: t.title,
    description: t.description,
    keywords: t.keywords,
    crumbs: [
      { name: 'Rotta', id: 'home' },
      { name: label(id, lang), id },
    ],
    main,
  });
}

export function renderLegal(id: LegalId, lang: LandingLang, origin: string): string {
  return id === 'terms' || id === 'dpa'
    ? contractPage(id, lang, origin)
    : textPage(id, lang, origin);
}
