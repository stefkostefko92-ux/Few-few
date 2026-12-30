// local.mjs — локалните GEO страници: „Изработка на сайт в <град>": уникален абзац за града, кои демота
// пасват на местния бизнес, цени накратко, контакт. LocalBusiness/ProfessionalService JSON-LD с areaServed +
// geo на града, geo meta тагове (geo.region · geo.placename · geo.position · ICBM), карта на Leaflet няма —
// само статична връзка към OpenStreetMap (нула външни скриптове по CSP).
import { esc, jsonLd, ORG, PATHS, SITE, LANGS, demoPath, BRAND_ADDRESS } from "../lib/html.mjs";
import { I18N } from "../i18n/index.mjs";
import { CITIES } from "../local/cities.mjs";
import { DEMOS } from "../demos/index.mjs";
import { TIERS, money, shown, tx } from "../pricing.mjs";
import { page, pageHead, crumbs, contact, row, faqList } from "./layout.mjs";
import { roomLink } from "./vertical.mjs";

export const localPath = (lang, c) => `${PATHS.local[lang]}${c.slug[lang]}/`;

export function renderLocalIndex(lang) {
  const ui = I18N[lang], L = ui.local, path = PATHS.local[lang];
  const schema = jsonLd({ "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": SITE + path, url: SITE + path, name: L.indexTitle, description: L.indexDesc, inLanguage: lang, isPartOf: { "@id": `${SITE}/#website` }, hasPart: CITIES.map((c) => ({ "@type": "WebPage", name: tx(L.h1, lang).replace("{city}", c.name[lang]), url: SITE + localPath(lang, c) })) },
    { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Carbon Stealth Portfolio", item: SITE + PATHS.hub[lang] }, { "@type": "ListItem", position: 2, name: L.eyebrow, item: SITE + path }] },
  ] });
  const list = (cc) => `<ul class="cities">${CITIES.filter((c) => c.country === cc).map((c) => `<li><a href="${localPath(lang, c)}">${esc(c.name[lang])}</a></li>`).join("")}</ul>`;
  return page(lang, {
    title: L.indexTitle, description: L.indexDesc, keywords: L.keywords.map((k) => k.replace(/\s*\{city\}/g, "")), path, paths: PATHS.local, schema, css: ["/assets/page.css"],
    main: pageHead(lang, { crumb: crumbs(lang, [[null, L.eyebrow]]), h1: L.indexH1, lede: esc(L.indexLede), scene: "street" })
      + `<div class="pg">${row(esc(L.bg), list("BG"))}${row(esc(L.it), list("IT"))}${row(esc(L.remote), `<p>${esc(L.remoteText)}</p>`)}</div>` + contact(lang, ui),
  });
}

export function renderLocal(lang, c) {
  const ui = I18N[lang], L = ui.local, path = localPath(lang, c), city = c.name[lang];
  const paths = Object.fromEntries(LANGS.map((l) => [l, localPath(l, c)]));
  const rep = (s) => tx(s, lang).replace(/\{city\}/g, city);
  const picks = DEMOS.slice(0, 6);
  const schema = jsonLd({ "@context": "https://schema.org", "@graph": [
    { "@type": "ProfessionalService", "@id": SITE + path + "#service", name: `Carbon Stealth VCC — ${rep(L.h1)}`, url: SITE + path, description: rep(L.desc), image: `${SITE}/og.png`, telephone: undefined, email: ORG.email, address: ORG.address, areaServed: { "@type": "City", name: city, geo: { "@type": "GeoCoordinates", latitude: c.lat, longitude: c.lng } }, priceRange: `${money(shown(TIERS[0].price, lang), lang)} – ${money(shown(TIERS[2].price, lang), lang)}`, parentOrganization: { "@id": ORG["@id"] }, serviceType: "Web design and development" },
    { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Carbon Stealth Portfolio", item: SITE + PATHS.hub[lang] }, { "@type": "ListItem", position: 2, name: L.eyebrow, item: SITE + PATHS.local[lang] }, { "@type": "ListItem", position: 3, name: city, item: SITE + path }] },
    { "@type": "FAQPage", mainEntity: L.faq.map((f) => ({ "@type": "Question", name: rep(f.q), acceptedAnswer: { "@type": "Answer", text: rep(f.a) } })) },
  ] });
  const geo = `<meta name="geo.region" content="${c.region}"><meta name="geo.placename" content="${esc(city)}"><meta name="geo.position" content="${c.lat};${c.lng}"><meta name="ICBM" content="${c.lat}, ${c.lng}">`;
  return page(lang, {
    title: rep(L.title), description: rep(L.desc), keywords: [...L.keywords.map(rep), city], path, paths, schema: schema + geo, css: ["/assets/page.css"],
    main: pageHead(lang, { crumb: crumbs(lang, [[PATHS.local[lang], L.eyebrow], [null, city]]), h1: rep(L.h1), lede: esc(c.text[lang]), scene: "street" })
      + `<div class="pg"><ul class="nums"><li><b>${money(shown(TIERS[0].price, lang), lang)}</b><span>${esc(ui.pricing.tiers.start.tag)}</span></li><li><b>${TIERS[0].days[0]}–${TIERS[1].days[1]}</b><span>${esc(ui.pricing.days)}</span></li><li><b>${DEMOS.length}</b><span>${esc(ui.demos.eyebrow)}</span></li></ul>`
      + row(esc(rep(L.demosTitle)), `<div class="rooms">${picks.map((d) => roomLink(demoPath(lang, d), lang, d, d.t[lang].name, d.t[lang].category, "")).join("")}</div><p><a href="${PATHS.hub[lang]}#demos">${esc(ui.hero.ctaDemos)}</a></p>`, { wide: true, lede: esc(rep(L.lede)) })
      + row(esc(rep(L.faqTitle)), faqList(L.faq.map((f) => ({ q: rep(f.q), a: rep(f.a) }))) + `<p class="tiny">${esc(rep(L.mapNote))} <a href="https://www.openstreetmap.org/?mlat=${c.lat}&amp;mlon=${c.lng}#map=12/${c.lat}/${c.lng}" target="_blank" rel="noopener">OpenStreetMap</a> · ${esc(BRAND_ADDRESS.street)}, ${BRAND_ADDRESS.zip} ${esc(BRAND_ADDRESS.city)}</p>`)
      + `</div>` + contact(lang, ui, rep(L.contactTitle)),
  });
}
