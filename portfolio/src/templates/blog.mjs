// blog.mjs — блогът: индекс, статия (Article JSON-LD с автор-организация, datePublished/dateModified видими,
// въпроси като H2 + Speakable), RSS 2.0 на всеки език. Съдържанието е в src/blog/index.mjs.
import { dateFmt, esc, jsonLd, ORG, PATHS, SITE, LANGS, BRAND_URL } from "../lib/html.mjs";
import { I18N } from "../i18n/index.mjs";
import { ARTICLES, AUTHOR } from "../blog/index.mjs";
import { page, pageHead, crumbs, contact, row } from "./layout.mjs";

/** Корицата е превюто на демото на езика на страницата (cover в данните е българската). */
export const coverOf = (lang, a) => a.cover.replace("/previews/bg/", `/previews/${lang}/`);
export const articlePath = (lang, a) => `${PATHS.blog[lang]}${a.slug[lang]}/`;
export const feedPath = (lang) => `${PATHS.blog[lang]}feed.xml`;
const words = (t) => [t.lede, ...t.sections.flatMap((s) => [s.h, ...s.p])].join(" ").split(/\s+/).length;
const minutes = (t) => Math.max(2, Math.round(words(t) / 180));

function card(lang, a, ui, h = "h2") {
  const t = a.t[lang], b = ui.blog, href = articlePath(lang, a);
  return `<article class="post"><a class="post-cover" href="${href}" tabindex="-1" aria-hidden="true"><img src="${coverOf(lang, a)}" alt="" width="960" height="600" loading="lazy" decoding="async"></a><div><p class="when"><time datetime="${a.date}">${dateFmt(a.date, lang)}</time> · ${minutes(t)} ${esc(b.minutes)}</p><${h}><a href="${href}">${esc(t.title)}</a></${h}><p>${esc(t.desc)}</p></div></article>`;
}

export function renderBlogIndex(lang) {
  const ui = I18N[lang], b = ui.blog, path = PATHS.blog[lang];
  const list = [...ARTICLES].sort((x, y) => (x.date < y.date ? 1 : -1));
  const schema = jsonLd({ "@context": "https://schema.org", "@graph": [
    { "@type": "Blog", "@id": SITE + path, url: SITE + path, name: b.title, description: b.desc, inLanguage: lang, publisher: { "@id": ORG["@id"] }, blogPost: list.map((a) => ({ "@type": "BlogPosting", headline: a.t[lang].title, url: SITE + articlePath(lang, a), datePublished: a.date, dateModified: a.updated })) },
    { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Carbon Stealth Portfolio", item: SITE + PATHS.hub[lang] }, { "@type": "ListItem", position: 2, name: b.eyebrow, item: SITE + path }] },
  ] });
  return page(lang, {
    title: b.title, description: b.desc, keywords: b.keywords, path, paths: PATHS.blog, schema, css: ["/assets/page.css"],
    main: pageHead(lang, { crumb: crumbs(lang, [[null, b.eyebrow]]), h1: b.h1, lede: esc(b.lede), extra: `<p class="small"><a class="go" href="${feedPath(lang)}">${esc(b.rss)}</a></p>`, scene: "roof" })
      + `<div class="pg"><section class="s wd"><div class="posts">${list.map((a) => card(lang, a, ui)).join("")}</div></section></div>` + contact(lang, ui),
  });
}

export function renderArticle(lang, a) {
  const ui = I18N[lang], b = ui.blog, t = a.t[lang], path = articlePath(lang, a);
  const paths = Object.fromEntries(LANGS.map((l) => [l, articlePath(l, a)]));
  const others = ARTICLES.filter((x) => x.id !== a.id).slice(0, 3);
  const schema = jsonLd({ "@context": "https://schema.org", "@graph": [
    { "@type": "Article", "@id": SITE + path + "#article", headline: t.title, description: t.desc, image: SITE + coverOf(lang, a), datePublished: a.date, dateModified: a.updated, inLanguage: lang, author: { "@type": "Organization", name: AUTHOR.name, url: AUTHOR.url }, publisher: { "@id": ORG["@id"] }, mainEntityOfPage: SITE + path, wordCount: words(t), keywords: a.keywords[lang].join(", "), citation: a.sources.map((s) => ({ "@type": "CreativeWork", name: s.name, url: s.url })), speakable: { "@type": "SpeakableSpecification", cssSelector: [".post-lede", ".post-body h2"] } },
    { "@type": "FAQPage", mainEntity: t.sections.filter((s) => s.h.endsWith("?")).map((s) => ({ "@type": "Question", name: s.h, acceptedAnswer: { "@type": "Answer", text: s.p[0] } })) },
    { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Carbon Stealth Portfolio", item: SITE + PATHS.hub[lang] }, { "@type": "ListItem", position: 2, name: b.eyebrow, item: SITE + PATHS.blog[lang] }, { "@type": "ListItem", position: 3, name: t.title, item: SITE + path }] },
  ] });
  const dates = `<p class="post-dates"><span>${esc(b.published)}: <time datetime="${a.date}">${dateFmt(a.date, lang)}</time></span><span>${esc(b.updated)}: <time datetime="${a.updated}">${dateFmt(a.updated, lang)}</time></span><span>${minutes(t)} ${esc(b.minutes)}</span></p>`;
  return page(lang, {
    title: t.metaTitle, description: t.metaDesc, keywords: a.keywords[lang], path, paths, ogImage: coverOf(lang, a).replace("/img/previews/", "/og/").replace(".webp", ".jpg"), schema, css: ["/assets/page.css"],
    main: pageHead(lang, { crumb: crumbs(lang, [[PATHS.blog[lang], b.eyebrow]]), h1: esc(t.title), lede: esc(t.lede), ledeCls: "post-lede", extra: dates })
      + `<div class="pg"><article class="art"><img class="post-cover-img" src="${coverOf(lang, a)}" alt="" width="960" height="600" decoding="async"><div class="post-body">${t.sections.map((s) => `<h2>${esc(s.h)}</h2>${s.p.map((p) => `<p>${esc(p)}</p>`).join("")}`).join("")}</div><aside class="post-author"><h2>${esc(b.author)}</h2><strong>${esc(AUTHOR.name)}</strong><p>${esc(b.authorBio)}</p><p><a href="${BRAND_URL}" target="_blank" rel="noopener">carbonstealth.eu</a></p></aside><section class="post-sources"><h2>${esc(b.sources)}</h2><ol class="sources">${a.sources.map((s) => `<li><a href="${s.url}" target="_blank" rel="noopener">${esc(s.name)}</a></li>`).join("")}</ol></section><div class="ctas"><a class="cta" href="${PATHS.quote[lang]}">${esc(ui.quote.eyebrow)}</a><a class="go" href="${PATHS.blog[lang]}">${esc(b.back)}</a></div></article>${row(esc(b.more), `<div class="posts">${others.map((x) => card(lang, x, ui, "h3")).join("")}</div>`, { wide: true })}</div>`,
  });
}

export function rss(lang) {
  const b = I18N[lang].blog, list = [...ARTICLES].sort((x, y) => (x.date < y.date ? 1 : -1));
  const x = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${x(b.eyebrow)} — Carbon Stealth Portfolio</title>
<link>${SITE}${PATHS.blog[lang]}</link>
<description>${x(b.desc)}</description>
<language>${lang}</language>
<atom:link href="${SITE}${feedPath(lang)}" rel="self" type="application/rss+xml"/>
${list.map((a) => `<item>
<title>${x(a.t[lang].title)}</title>
<link>${SITE}${articlePath(lang, a)}</link>
<guid isPermaLink="true">${SITE}${articlePath(lang, a)}</guid>
<pubDate>${new Date(a.date + "T08:00:00Z").toUTCString()}</pubDate>
<description>${x(a.t[lang].desc)}</description>
</item>`).join("\n")}
</channel>
</rss>
`;
}
