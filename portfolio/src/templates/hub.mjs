// hub.mjs — началната: сградата с 15-те бизнеса (редизайн 2026-12, езикът на carbonstealth.eu). Една циан нишка
// минава през страницата: hero (сградата нощем) → асансьорът, етаж = бранш, стая = демо, демото е на екрана ѝ →
// вратите → процесът като една стая в четири състояния → реалните проекти, цените, въпросите → формата.
// Общата обвивка (меню, край, футър) е в layout.mjs; сцените и как се рендерват — marketing/blender/README.md.
import { esc, join, jsonLd, ORG, PATHS, demoPath, SITE, LANGS, BRAND_URL, previewPath, V4 } from "../lib/html.mjs";
import { I18N } from "../i18n/index.mjs";
import { DEMOS } from "../demos/index.mjs";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { TIERS, money, shown, tx, VAT_CONVENTION } from "../pricing.mjs";
import { PROJECTS } from "../projects.mjs";
import { projectCard } from "./projects.mjs";
import { VERTICALS, verticalPath, fillBusiness } from "../verticals/index.mjs";
import { page, pic, contact, devModal, faqList } from "./layout.mjs";

const LAB_FILE = fileURLToPath(new URL("../../perf/lab.json", import.meta.url));
/** Лабораторното измерване (tools/perf.mjs → perf/lab.json); липсва ли — няма число, не измисляме. */
export const LAB = existsSync(LAB_FILE) ? JSON.parse(readFileSync(LAB_FILE, "utf8")) : null;
export function labBadge(id, ui) {
  const p = LAB?.pages?.[id]; if (!p) return "";
  const m = p.mobile?.score, d = p.desktop?.score; if (m == null || d == null) return "";
  return `<span class="lab" title="${esc(ui.demos.labTitle)} · ${LAB.date}">${esc(ui.demos.lab).replace("{m}", `<b>${m}</b>`).replace("{d}", `<b>${d}</b>`)}</span>`;
}

/** Сградата отгоре надолу: етаж = бранш, по три стаи. Редът е този от рендера (marketing/blender/tower.py → FLOORS). */
export const FLOORS = [["food", ["restorant", "burger", "hotel"]], ["health", ["klinika", "salon", "fitnes"]], ["office", ["advokati", "schetovodstvo", "imoti"]], ["shop", ["magazin", "drehi", "mebeli"]], ["auto", ["avtoservis", "avtokashta", "stroitelstvo"]]];
export const BRANCH = Object.fromEntries(FLOORS.flatMap(([k, ids]) => ids.map((id) => [id, k])));
const byId = new Map(DEMOS.map((d) => [d.id, d]));

/** Стаята на едно демо: рендерът + истинската снимка на сайта върху екрана ѝ (на езика на страницата). */
export function roomView(lang, demo, { sizes = "(max-width:900px) 84vw, 30vw", eager = false, alt = "" } = {}) {
  const shot = previewPath(lang, demo), load = eager ? ' fetchpriority="high"' : ' loading="lazy"';
  return `<span class="rv-z"><img class="rv-b" src="${V4}/room-${demo.id}-900.webp" srcset="${V4}/room-${demo.id}-900.webp 900w, ${V4}/room-${demo.id}-1800.webp 1800w" sizes="${sizes}" alt="" width="2000" height="1346"${load} decoding="async"><span class="scr">${shot ? `<img class="cover-shot" src="${shot}" alt="${esc(alt)}" width="960" height="600"${eager ? "" : ' loading="lazy"'} decoding="async">` : ""}</span></span>`;
}

function hero(lang, ui) {
  const h = ui.hero, w = [1280, 2000, 2880], m = [800, 1200], f = (n, x) => `${V4}/${n}-${lang}-${x}.webp`;
  return `<section class="hero" id="top"><picture><source media="(max-width:900px)" srcset="${m.map((x) => `${f("herom", x)} ${x}w`).join(", ")}" sizes="100vw" width="1400" height="1820"><img id="i1" src="${f("hero", 2000)}" srcset="${w.map((x) => `${f("hero", x)} ${x}w`).join(", ")}" sizes="max(100vw,178vh)" alt="${esc(h.alt)}" width="2880" height="1620" fetchpriority="high" decoding="async"></picture><div class="hero-t"><h1>${h.title}</h1><p class="hero-desc">${esc(h.lede)}</p><div class="ctas"><a class="cta" href="#demos">${esc(h.ctaDemos)}</a><a class="go" href="${PATHS.pricing[lang]}">${esc(h.ctaPricing)}</a></div></div></section><p class="hero-proof">${h.proof.split(" · ").map((x) => `<span>${esc(x)}</span>`).join("")}</p>`;
}

function room(lang, id, ui) {
  const demo = byId.get(id), t = demo.t[lang], href = demoPath(lang, demo), d = ui.demos;
  return `<article class="room demo-card" data-branch="${BRANCH[id]}"><a class="rv" href="${href}" data-preview="${href}" tabindex="-1" aria-hidden="true">${roomView(lang, demo)}</a><div class="pl"><h4><a href="${href}">${esc(t.name)}</a></h4><p class="cat">${esc(t.category)}. <span class="inc">${esc(d.includes[t.hero.widget.kind])}</span></p>${labBadge(id, ui)}<div class="act"><button class="dev-btn" type="button" data-device="${href}" data-name="${esc(t.name)}">${esc(ui.brand.preview)}</button><a class="v-link" href="${verticalPath(lang, demo)}">${esc(fillBusiness(ui.vertical.priceFor, lang, demo))}</a></div></div></article>`;
}

/** Асансьорът: панелът с бутоните е и филтърът по бранш, кабината слиза със скрола и пали етажа. */
function demos(lang, ui) {
  const d = ui.demos, f = d.filter;
  const panel = `<div class="lift demo-filter" role="group" aria-label="${esc(f.label)}">${["all", ...FLOORS.map(([k]) => k)].map((k) => `<button type="button" data-filter="${k}" aria-pressed="${k === "all"}">${esc(f[k])}</button>`).join("")}</div>`;
  const floors = FLOORS.map(([k, ids]) => `<section class="fl" data-branch="${k}" aria-labelledby="f-${k}"><div class="sf" aria-hidden="true"></div><h3 class="fn" id="f-${k}">${esc(f[k])}</h3>${ids.map((id) => room(lang, id, ui)).join("")}</section>`).join("");
  return `<section class="demos" id="demos"><div class="in0"><div><h2>${d.title}</h2><p>${esc(d.lede)}</p></div><ul class="facts">${ui.hero.stats.map((s) => `<li><b>${esc(s.n)}</b> <span>${esc(s.l)}</span></li>`).join("")}</ul></div><div class="bd" id="bd">${panel}<div class="tw"><div class="cab" id="cab" aria-hidden="true"><img src="${V4}/cab.webp" alt="" width="480" height="969" loading="lazy" decoding="async"></div>${floors}</div></div><p class="aft"><a class="go" href="${PATHS.vertical[lang]}">${esc(ui.vertical.eyebrow)}</a><a class="go" href="${PATHS.admin[lang]}">${esc(ui.admin.eyebrow)}</a></p></section>${devModal(ui)}`;
}

/** Процесът: една стая в четири състояния (план → форма → материали → отворено), сменяни със скрола. */
function process(lang, ui) {
  const st = (n) => `<img class="ly l${n}" src="${V4}/stage-${n}-900.webp" srcset="${V4}/stage-${n}-900.webp 900w, ${V4}/stage-${n}-1800.webp 1800w" sizes="(max-width:900px) 100vw, 56vw" alt="" width="2000" height="1346" loading="lazy" decoding="async">`;
  return `<section class="st" id="process" data-doors="${V4}/doors-${"{w}"}.webp"><div class="pin"><div class="dr" aria-hidden="true"></div><div class="dr r" aria-hidden="true"></div><div class="tx"><h2>${ui.process.title}</h2><ol>${ui.process.steps.map((s, i) => `<li data-k="${i + 1}"${i === 3 ? ' class="on"' : ""}><h3>${esc(s.t)}</h3><p>${esc(s.d)}</p></li>`).join("")}</ol></div><div class="fr" aria-hidden="true"><div class="rv">${st(1)}${st(2)}${st(3)}<div class="ly l4">${roomView(lang, byId.get("restorant"), { sizes: "(max-width:900px) 100vw, 56vw" })}</div><i class="ln"></i></div></div></div></section>`;
}

/** Реалните проекти (6 от всичките, целият списък на /proekti/) — доказателството, че демотата не са само демота. */
function projects(lang, ui) {
  const p = ui.projects;
  return `<section class="wk" id="projects"><div class="hd"><div><h2>${p.title}</h2><p>${esc(p.lede)}</p></div><div class="ar"><button type="button" class="p" aria-label="${esc(p.prev)}"></button><button type="button" class="n" aria-label="${esc(p.next)}"></button></div></div><ul class="ws">${PROJECTS.slice(0, 6).map((pr) => `<li>${projectCard(lang, pr, ui, false)}</li>`).join("")}</ul><p class="un"><a href="${PATHS.projects[lang]}">${esc(p.all)}</a></p></section>`;
}

const why = (ui) => `<section class="sec" id="why"><h2>${ui.why.title}</h2><div class="wy">${ui.why.items.map((i) => `<div><h3>${esc(i.t)}</h3><p>${esc(i.d)}</p></div>`).join("")}</div></section>`;

function pricingTeaser(lang, ui) {
  const t = ui.pricingTeaser, p = ui.pricing;
  return `<section class="sec" id="pricing"><h2>${tx(t.title, lang)}</h2><p class="in">${esc(t.lede)}</p><div class="ts">${TIERS.map((x) => { const y = p.tiers[x.id]; return `<a class="t${x.popular ? " pop" : ""}" href="${PATHS.pricing[lang]}#${x.id}"><h3>${esc(y.name)}</h3><p class="tg">${esc(y.tag)}</p><p class="eu">${money(shown(x.price, lang), lang)}</p><p class="vt">${esc(p.delivery)}: ${x.days[0]}–${x.days[1]} ${esc(p.days)}</p><ul>${y.features.slice(0, 5).map((f) => `<li>${esc(tx(f, lang))}</li>`).join("")}</ul></a>`; }).join("")}</div><div class="ctas"><a class="cta" href="${PATHS.quote[lang]}">${esc(ui.quote.eyebrow)}</a><a class="go" href="${PATHS.pricing[lang]}">${esc(t.cta)}</a></div></section>`;
}

function schema(lang, ui, path) {
  return jsonLd({ "@context": "https://schema.org", "@graph": [
    ORG,
    { "@type": "WebSite", "@id": `${SITE}/#website`, url: SITE, name: "Carbon Stealth Portfolio", inLanguage: LANGS, publisher: { "@id": ORG["@id"] } },
    { "@type": "CollectionPage", "@id": SITE + path, url: SITE + path, name: ui.meta.hubTitle, description: ui.meta.hubDesc, inLanguage: lang, isPartOf: { "@id": `${SITE}/#website` }, speakable: { "@type": "SpeakableSpecification", cssSelector: [".hero h1", ".hero-desc"] }, hasPart: DEMOS.map((d) => ({ "@type": "WebPage", name: d.t[lang].name, url: SITE + demoPath(lang, d), about: d.t[lang].category })) },
    { "@type": "ProfessionalService", "@id": `${SITE}/#business`, name: "Carbon Stealth VCC", alternateName: "Carbon Stealth", url: SITE + path, image: `${SITE}/og.png`, logo: ORG.logo, email: ORG.email, telephone: ORG.telephone, contactPoint: ORG.contactPoint, vatID: ORG.vatID, address: ORG.address, geo: { "@type": "GeoCoordinates", latitude: 42.36, longitude: 23.0 }, areaServed: [{ "@type": "Country", name: "Bulgaria" }, { "@type": "Country", name: "Italy" }], knowsLanguage: LANGS, priceRange: "€€", sameAs: [BRAND_URL], parentOrganization: { "@id": ORG["@id"] }, serviceType: "Web design and development", makesOffer: TIERS.map((t) => ({ "@type": "Offer", name: ui.pricing.tiers[t.id].name, price: shown(t.price, lang), priceCurrency: "EUR", priceSpecification: { "@type": "UnitPriceSpecification", price: shown(t.price, lang), priceCurrency: "EUR", valueAddedTaxIncluded: VAT_CONVENTION[lang] === "gross" }, url: SITE + PATHS.pricing[lang] + "#" + t.id })), hasOfferCatalog: { "@type": "OfferCatalog", name: ui.vertical.eyebrow, itemListElement: DEMOS.map((d) => ({ "@type": "Offer", itemOffered: { "@type": "Service", name: VERTICALS[lang][d.id].h1, url: SITE + verticalPath(lang, d) } })) } },
    { "@type": "FAQPage", "@id": SITE + path + "#faq", mainEntity: ui.faq.items.map((f) => ({ "@type": "Question", name: tx(f.q, lang), acceptedAnswer: { "@type": "Answer", text: tx(f.a, lang) } })) },
  ] });
}

/** Въпроси и отговори (AEO): същият текст е във FAQPage схемата; отговорът е в първото изречение. */
const faq = (lang, ui) => `<section class="sec fq" id="faq"><h2>${ui.faq.title}</h2><div>${faqList(ui.faq.items.map((f) => ({ q: tx(f.q, lang), a: tx(f.a, lang) })))}</div></section>`;

export function renderHub(lang) {
  const ui = I18N[lang], path = PATHS.hub[lang];
  return page(lang, {
    title: ui.meta.hubTitle, description: ui.meta.hubDesc, keywords: ui.meta.hubKeywords, path, paths: PATHS.hub, schema: schema(lang, ui, path),
    cls: "home", css: ["/assets/home.css"], js: ["/assets/home.js"],
    main: join([`<canvas id="t" aria-hidden="true"></canvas>`, hero(lang, ui), demos(lang, ui), process(lang, ui), `<div class="lt">`, projects(lang, ui), why(ui), pricingTeaser(lang, ui), faq(lang, ui), `</div>`, contact(lang, ui)]),
  });
}
