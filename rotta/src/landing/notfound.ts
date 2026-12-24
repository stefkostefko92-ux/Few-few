import type { LandingLang } from './content.js';
import { esc } from '../domain/html.js';
import { shell } from './shell.js';
import { pathOf } from './site.js';
import { SITE_UI } from './ui.js';

/** 404 на сайта (SPEC инв. 88): на езика на адреса, `noindex`, без canonical; води до началната и до функциите. */
export function renderNotFound(lang: LandingLang, origin: string): string {
  const n = SITE_UI[lang].notFound;
  const main = `<article class="page notfound">
<header class="intro"><h1>${esc(n.h1)}</h1><p class="lead">${esc(n.text)}</p>
<p class="cta"><a class="btn" href="${pathOf('home', lang)}">${esc(n.home)}</a><a class="btn ghost" href="${pathOf('features', lang)}">${esc(n.features)}</a></p></header>
</article>`;
  return shell({
    id: null,
    lang,
    origin,
    title: n.title,
    description: n.text,
    keywords: n.keywords,
    crumbs: [],
    main,
  });
}
