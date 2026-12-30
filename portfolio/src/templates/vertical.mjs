// vertical.mjs — SEO страниците „Изработка на сайт за <бизнес>“ (една на демо ×3 езика) + индексът им.
// Целят точно фразите, с които бизнес търси сайт („сайт за автосервиз“, „sito per ristorante“…): H1 с фразата,
// уникален увод (verticals/<lang>.mjs), какво включва (от данните на демото — нищо измислено), цена и срок от
// pricing.mjs, реалният Lighthouse резултат от perf/lab.json, демото със статично превю, FAQ (3 уникални + 2
// общи), Service + FAQPage + BreadcrumbList + Speakable JSON-LD и гъста вътрешна мрежа: демо ↔ вертикала ↔
// оферта ↔ блог ↔ градове ↔ други вертикали.
import { esc, jsonLd, ORG, PATHS, demoPath, SITE, LANGS, whatsapp, previewPath, ogPath } from "../lib/html.mjs";
import { I18N } from "../i18n/index.mjs";
import { DEMOS } from "../demos/index.mjs";
import { fmt, TIERS, money, shown, tx } from "../pricing.mjs";
import { VERTICALS, verticalPath, verticalPaths, noun, fillBusiness } from "../verticals/index.mjs";
import { LAB, roomView } from "./hub.mjs";
import { page, pageHead, crumbs, contact, row, faqList } from "./layout.mjs";
import { ARTICLES } from "../blog/index.mjs";
import { articlePath } from "./blog.mjs";
import { CITIES } from "../local/cities.mjs";
import { localPath } from "./local.mjs";

const tier = (id) => TIERS.find((t) => t.id === id);
export { previewPath, ogPath };

/** Плейсхолдърите на вертикалата: {business} = браншът (преди tx, защото tx има {business} = цената на пакета). */
function filler(lang, demo) {
  return (s) => tx(fillBusiness(String(s).replace(/\{business_price\}/g, fmt(shown(tier("business").price, lang), lang)), lang, demo).replace(/\{n\}/g, DEMOS.length), lang);
}

function includesList(lang, demo, V) {
  const t = demo.t[lang], ui = I18N[lang], inc = V.includes, lab = LAB?.pages?.[demo.id];
  const items = [];
  const feature = ui.demos.includes[t.hero.widget?.kind];
  if (feature) items.push(inc.widget.replace("{feature}", feature));
  if (t.catalog) items.push(inc.catalog);
  items.push(inc.services.replace("{examples}", t.services.slice(0, 3).map((s) => s.t).join(", ")));
  if (t.offer) items.push(inc.offer);
  items.push(inc.always, inc.langs, inc.schema.replace("{schema}", demo.schemaType));
  if (lab?.mobile?.score != null && lab?.desktop?.score != null) items.push(inc.speed.replace("{mobile}", lab.mobile.score).replace("{desktop}", lab.desktop.score));
  items.push(inc.hosting, inc.admin);
  return items;
}

/** Стаята на бранша като връзка: рендерът с демото на екрана ѝ и плочата с текста. */
export const roomLink = (href, lang, demo, title, text, note, h = "h3", sizes = "(max-width:600px) 92vw, (max-width:900px) 46vw, 31vw") => `<a href="${href}"><span class="rv">${roomView(lang, demo, { sizes })}</span><span class="tt"><${h}>${esc(title)}</${h}><p>${esc(text)}</p>${note ? `<p class="k">${note}</p>` : ""}</span></a>`;

export function renderVertical(lang, demo) {
  const ui = I18N[lang], V = ui.vertical, v = VERTICALS[lang][demo.id], t = demo.t[lang], path = verticalPath(lang, demo);
  const rep = filler(lang, demo), business = noun(lang, demo);
  const paths = verticalPaths(demo);
  const preview = previewPath(lang, demo), og = ogPath(lang, demo);
  const start = tier("start"), biz = tier("business"), shop = tier("ecommerce");
  // Онлайн магазинът не се прави в „Старт“: картата горе показва цената и срока на „Магазин“, не 790 € / 5–15 дни.
  const entry = t.catalog ? shop : start, span = t.catalog ? shop.days : [start.days[0], biz.days[1]];
  const lab = LAB?.pages?.[demo.id], waText = ui.contact.direct.waTextFor.replace("{demo}", t.name);
  const faqs = [...v.faq, ...V.faqGeneric].map((f) => ({ q: rep(f.q), a: rep(f.a) }));
  const related = DEMOS.filter((d) => d.id !== demo.id).slice(DEMOS.indexOf(demo) % 5, DEMOS.indexOf(demo) % 5 + 4);
  const relatedFilled = related.length >= 4 ? related : DEMOS.filter((d) => d.id !== demo.id).slice(0, 4);
  const articles = ARTICLES.slice(0, 3);
  const cities = CITIES.slice(0, 8);
  const includes = includesList(lang, demo, V);
  const schema = jsonLd({ "@context": "https://schema.org", "@graph": [
    ORG,
    { "@type": "WebPage", "@id": SITE + path, url: SITE + path, name: rep(v.title), description: rep(v.desc), inLanguage: lang, isPartOf: { "@id": `${SITE}/#website` }, ...(preview ? { primaryImageOfPage: { "@type": "ImageObject", url: SITE + preview, width: 960, height: 600 } } : {}), speakable: { "@type": "SpeakableSpecification", cssSelector: ["h1", ".v-lede"] } },
    { "@type": "Service", "@id": SITE + path + "#service", name: v.h1, serviceType: v.h1, description: rep(v.desc), provider: { "@id": ORG["@id"] }, areaServed: [{ "@type": "Country", name: "Bulgaria" }, { "@type": "Country", name: "Italy" }], availableLanguage: LANGS, url: SITE + path, offers: [start, biz, shop].map((tr) => ({ "@type": "Offer", name: ui.pricing.tiers[tr.id].name, price: shown(tr.price, lang), priceCurrency: "EUR", url: SITE + PATHS.pricing[lang], availability: "https://schema.org/InStock" })) },
    { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Carbon Stealth Portfolio", item: SITE + PATHS.hub[lang] }, { "@type": "ListItem", position: 2, name: V.eyebrow, item: SITE + PATHS.vertical[lang] }, { "@type": "ListItem", position: 3, name: t.category, item: SITE + path }] },
    { "@type": "FAQPage", mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
  ] });
  const wa = esc(whatsapp(waText));
  const head = pageHead(lang, {
    crumb: crumbs(lang, [[PATHS.vertical[lang], V.crumb], [null, t.category]]), h1: esc(v.h1), lede: esc(rep(v.intro[0])), ledeCls: "v-lede",
    extra: `<div class="ctas"><a class="cta" href="${demoPath(lang, demo)}">${esc(V.openDemo)}</a><a class="go" href="${PATHS.quote[lang]}?demo=${demo.id}">${esc(rep(V.quote))}</a><a class="go" href="${wa}" target="_blank" rel="noopener">WhatsApp</a></div>`,
    scene: `<div class="sc"><a class="rv" href="${demoPath(lang, demo)}" aria-label="${esc(V.openDemo)}: ${esc(t.name)}">${roomView(lang, demo, { sizes: "(max-width:900px) 100vw, 54vw", eager: true, alt: `${t.name} — ${t.category}` })}</a></div>`,
  });
  const nums = `<ul class="nums"><li><b>${money(shown(entry.price, lang), lang)}</b><span>${esc(V.stats.from)}</span></li><li><b>${span[0]}–${span[1]}</b><span>${esc(V.stats.days)}</span></li><li><b>3</b><span>${esc(V.stats.langs)}</span></li>${lab ? `<li><b>${lab.mobile.score} / ${lab.desktop.score}</b><span>${esc(V.stats.lab)}</span></li>` : ""}</ul>`;
  const plans = `<div class="pls">${[[start, V.tierStart], [biz, V.tierBusiness], [shop, V.tierEcommerce]].map(([tr, note]) => `<a class="pl-r" href="${PATHS.pricing[lang]}#${tr.id}"><h3>${esc(ui.pricing.tiers[tr.id].name)}</h3><p>${esc(note)} · ${tr.days[0]}–${tr.days[1]} ${esc(ui.pricing.days)}</p><b>${money(shown(tr.price, lang), lang)}</b></a>`).join("")}</div><p><a href="${PATHS.pricing[lang]}">${esc(V.allPrices)}</a></p>`;
  return page(lang, {
    title: rep(v.title), description: rep(v.desc), keywords: [...demo.keywords[lang], ...V.keywords.slice(0, 2)], path, paths, schema, ogImage: og || preview || undefined, css: ["/assets/page.css"],
    main: head + `<div class="pg">${nums}`
      + row(esc(rep(V.whyTitle)), `<p class="lead">${esc(rep(v.intro[1]))}</p>`, { id: "why" })
      + row(esc(rep(V.includesTitle)), `<ul class="v-includes">${includes.map((i) => `<li>${esc(i)}</li>`).join("")}</ul><div class="ctas"><a class="cta" href="${demoPath(lang, demo)}">${esc(V.openDemo)}</a></div>`, { id: "includes" })
      + row(esc(V.priceTitle), plans, { id: "price", lede: esc(V.priceLede) })
      + row(esc(rep(V.faqTitle)), faqList(faqs), { id: "faq" })
      + row(esc(V.relatedTitle), `<div class="rooms r4">${relatedFilled.map((d) => roomLink(verticalPath(lang, d), lang, d, VERTICALS[lang][d.id].h1, `${d.t[lang].name} · ${d.t[lang].category}`, "", "h3", "(max-width:600px) 92vw, (max-width:1180px) 46vw, 23vw")).join("")}</div><p><a href="${PATHS.vertical[lang]}">${esc(V.eyebrow)}</a></p>`, { id: "related", wide: true })
      + row(esc(V.blogTitle), `<ul class="links">${articles.map((a) => `<li><a href="${articlePath(lang, a)}">${esc(a.t[lang].title)}</a></li>`).join("")}</ul>`, { id: "more" })
      + row(esc(V.citiesTitle), `<ul class="cities">${cities.map((c) => `<li><a href="${localPath(lang, c)}">${esc(c.name[lang])}</a></li>`).join("")}</ul>`)
      + `</div>` + contact(lang, ui, rep(V.contactTitle), undefined, waText),
  });
}

export function renderVerticalIndex(lang) {
  const ui = I18N[lang], V = ui.vertical, path = PATHS.vertical[lang];
  const rep = (s) => tx(String(s).replace(/\{n\}/g, DEMOS.length), lang);
  const schema = jsonLd({ "@context": "https://schema.org", "@graph": [
    ORG,
    { "@type": "CollectionPage", "@id": SITE + path, url: SITE + path, name: rep(V.indexTitle), description: rep(V.indexDesc), inLanguage: lang, isPartOf: { "@id": `${SITE}/#website` }, hasPart: DEMOS.map((d) => ({ "@type": "WebPage", name: VERTICALS[lang][d.id].h1, url: SITE + verticalPath(lang, d) })) },
    { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Carbon Stealth Portfolio", item: SITE + PATHS.hub[lang] }, { "@type": "ListItem", position: 2, name: V.eyebrow, item: SITE + path }] },
  ] });
  return page(lang, {
    title: rep(V.indexTitle), description: rep(V.indexDesc), keywords: V.keywords, path, paths: PATHS.vertical, schema, css: ["/assets/page.css"],
    main: pageHead(lang, { crumb: crumbs(lang, [[null, V.eyebrow]]), h1: V.indexH1, lede: esc(rep(V.indexLede)), scene: "door" })
      + `<div class="pg"><section class="s wd"><div class="rooms">${DEMOS.map((d) => { const v = VERTICALS[lang][d.id], lab = LAB?.pages?.[d.id]; return roomLink(verticalPath(lang, d), lang, d, v.h1, rep(v.desc), lab ? `${esc(V.stats.lab)}: ${lab.mobile.score} / ${lab.desktop.score}` : "", "h2"); }).join("")}</div></section></div>`
      + contact(lang, ui),
  });
}
