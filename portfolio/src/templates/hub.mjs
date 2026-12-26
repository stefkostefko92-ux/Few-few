// hub.mjs — началната страница в дизайн езика на carbonstealth.eu (HUD брутализъм): boot, canvas
// hero с магнитно заглавие, тикер, демота като 1px решетка с живи прегледи, процес като номерирани
// редове, „защо", цени, контакт. Общи части (nav/footer/contact/boot/ghost) се ползват и от цените/правната.
import { esc, join, head, credit, jsonLd, ICON, ORG, PATHS, demoPath, SITE, LANGS, BRAND_EMAIL, BRAND_URL, BRAND_PHONES, phoneOrder, whatsapp, BROCHURE_PDF } from "../lib/html.mjs";
import { I18N } from "../i18n/index.mjs";
import { DEMOS } from "../demos/index.mjs";
import { DEMO_ICONS } from "./icons.mjs";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PUBLIC = fileURLToPath(new URL("../../public/", import.meta.url));
const LAB_FILE = fileURLToPath(new URL("../../perf/lab.json", import.meta.url));
/** Лабораторното измерване (tools/perf.mjs → perf/lab.json); липсва ли — няма бадж, не измисляме числа. */
export const LAB = existsSync(LAB_FILE) ? JSON.parse(readFileSync(LAB_FILE, "utf8")) : null;
export function labBadge(id, ui) {
  const p = LAB?.pages?.[id]; if (!p) return "";
  const m = p.mobile?.score, d = p.desktop?.score; if (m == null || d == null) return "";
  const cls = (s) => (s >= 90 ? "ok" : s >= 50 ? "mid" : "bad");
  return `<span class="lab" title="${esc(ui.demos.labTitle)} · ${LAB.date}"><i class="${cls(m)}">${m}</i><i class="${cls(d)}">${d}</i><span>${esc(ui.demos.lab)}</span></span>`;
}
/** Статичното превю от tools/previews.mjs (960×600 webp) — картата го показва вместо 10 живи iframe-а. */
const previewShot = (lang, demo, alt) => existsSync(`${PUBLIC}img/previews/${lang}/${demo.id}.webp`) ? `<img class="cover-shot" src="/img/previews/${lang}/${demo.id}.webp" alt="${esc(alt)}" width="960" height="600" loading="lazy" decoding="async">` : "";
import { TIERS, money, shown, tx, VAT_CONVENTION } from "../pricing.mjs";
import { PROJECTS } from "../projects.mjs";
import { projectCard } from "./projects.mjs";
import { VERTICALS, verticalPath } from "../verticals/index.mjs";

export const HUB_FONTS = ["brand"];
export const BRAND_BG = "#000000";
const CONTACT_URL = { bg: `${BRAND_URL}/bg/contact/`, en: `${BRAND_URL}/en/contact/`, it: `${BRAND_URL}/contact/` };

/** Ghost/Echo заглавие: 5 cyan копия зад плътния текст (aria-label = чистият текст). */
export function ghost(html) {
  const plain = html.replace(/<[^>]+>/g, "");
  return `<h2 class="h2 reveal" aria-label="${esc(plain)}">${[1, 2, 3, 4, 5].map((n) => `<span class="ghost ghost-${n}" aria-hidden="true">${plain}</span>`).join("")}<span class="real">${html}</span></h2>`;
}

/** BIOS POST boot екран — редовете се пълнят от site.js с реални данни от Navigator API. */
export function boot(ui) {
  return `<div class="boot" id="boot" aria-hidden="true" data-n="${DEMOS.length}"><i class="boot-corner tl"></i><i class="boot-corner tr"></i><i class="boot-corner bl"></i><i class="boot-corner br"></i><div class="boot-scan"></div><picture class="boot-cs"><source srcset="/mark.webp" type="image/webp"><img src="/mark.png" alt="" width="320" height="320" decoding="async" fetchpriority="high"></picture><div class="boot-list hud"></div><div class="hud"><span style="animation:cs-blink 1s infinite">●</span> ${esc(ui.brand.boot)}</div></div>`;
}

const logo = (extra = "") => `<picture><source srcset="/logo.webp" type="image/webp"><img class="logo" src="/logo.png" alt="Carbon Stealth VCC" width="673" height="160"${extra}></picture>`;

export function siteNav(lang, ui, current) {
  const links = [[`${PATHS.hub[lang]}#demos`, ui.nav.demos], [PATHS.projects[lang], ui.nav.projects], [`${PATHS.hub[lang]}#process`, ui.nav.process], [PATHS.vertical[lang], ui.nav.vertical], [PATHS.pricing[lang], ui.nav.pricing], [PATHS.quote[lang], ui.nav.quoteNav], [PATHS.blog[lang], ui.nav.blogNav], [`${PATHS.hub[lang]}#contact`, ui.nav.contact]];
  const langs = LANGS.map((l) => `<a href="${current[l]}" hreflang="${l}" lang="${l}"${l === lang ? ' aria-current="page"' : ""}>${I18N[l].short}</a>`).join("");
  return `<a class="cs-skip" href="#main">${esc(ui.nav.skip)}</a><header class="nav"><a href="${PATHS.hub[lang]}" aria-label="Carbon Stealth VCC">${logo()}</a><nav class="nav-links" aria-label="Menu">${links.map(([h, l]) => `<a href="${h}" data-scramble>${esc(l)}</a>`).join("")}</nav><div class="nav-right"><button type="button" class="fx-toggle hud" data-fx-toggle data-on="${esc(ui.nav.pauseOn)}" aria-pressed="false">${esc(ui.nav.pause)}</button><span class="hud fps"><i>●</i><span id="fps">60 FPS</span></span><nav class="langs" aria-label="Language">${langs}</nav><button class="burger" aria-expanded="false" aria-controls="menu" aria-label="${esc(ui.nav.menu)}">≡</button></div></header><nav id="menu" class="mobile-menu" aria-label="Menu">${links.map(([h, l]) => `<a href="${h}">${esc(l)}</a>`).join("")}<button type="button" class="fx-toggle hud fx-mobile" data-fx-toggle data-on="${esc(ui.nav.pauseOn)}" aria-pressed="false">${esc(ui.nav.pause)}</button><div class="menu-direct">${phoneOrder(lang).slice(0, 1).map((k) => `<a href="tel:${BRAND_PHONES[k].tel}">${ICON.phone} ${BRAND_PHONES[k].label}</a>`).join("")}<a href="${esc(whatsapp(ui.contact.direct.waText))}" target="_blank" rel="noopener">${ICON.chat} WhatsApp</a></div></nav>`;
}

export function siteFooter(lang, ui) {
  const b = ui.brand;
  return `<footer class="foot"><div class="wrap"><div class="foot-grid"><div>${logo(' loading="lazy"')}<p class="desc">${esc(b.desc)}</p></div><div><h2 class="foot-h">${esc(b.cols.demos)}</h2><ul>${DEMOS.map((d) => `<li><a href="${demoPath(lang, d)}">${esc(d.t[lang].name)} · ${esc(d.t[lang].category)}</a></li>`).join("")}</ul></div><div><h2 class="foot-h">${esc(b.cols.company)}</h2><ul>${b.company.map(([h, l]) => `<li><a href="${h}"${h.startsWith("http") ? ' target="_blank" rel="noopener"' : ""}>${esc(l)}</a></li>`).join("")}${phoneOrder(lang).map((k) => `<li><a href="tel:${BRAND_PHONES[k].tel}">${BRAND_PHONES[k].label}</a></li>`).join("")}<li><a href="${esc(whatsapp(ui.contact.direct.waText))}" target="_blank" rel="noopener">WhatsApp</a></li><li><a href="${PATHS.projects[lang]}">${esc(ui.nav.projects)}</a></li><li><a href="${PATHS.admin[lang]}">${esc(ui.admin.eyebrow)}</a></li><li><a href="${PATHS.pricing[lang]}">${esc(ui.nav.pricing)}</a></li><li><a href="${PATHS.quote[lang]}">${esc(ui.nav.quoteNav)}</a></li><li><a href="${PATHS.hosting[lang]}">${esc(ui.nav.hostingNav)}</a></li><li><a href="${PATHS.blog[lang]}">${esc(ui.nav.blogNav)}</a></li><li><a href="${PATHS.local[lang]}">${esc(ui.local.eyebrow)}</a></li><li><a href="${PATHS.vertical[lang]}">${esc(ui.vertical.eyebrow)}</a></li></ul></div><div><h2 class="foot-h">${esc(b.cols.legal)}</h2><ul><li><a href="${PATHS.legal[lang]}">${esc(ui.footer.legal)}</a></li><li><a href="${PATHS.a11y[lang]}">${esc(ui.nav.a11y)}</a></li><li><a href="${BROCHURE_PDF[lang]}" download>${esc(ui.nav.brochure)} · PDF A5</a></li><li><a href="/llms.txt">llms.txt</a></li><li><a href="/sitemap.xml">sitemap.xml</a></li></ul></div></div><div class="badges hud">${b.badges.map((x) => `<span>${esc(x)}</span>`).join("")}</div><div class="impressum"><div>${esc(b.impressum)}</div><div>© ${new Date().getFullYear()} Carbon Stealth VCC · ${esc(ui.footer.rights)} ${esc(ui.footer.built)}</div>${credit(lang)}</div></div></footer>`;
}

/** Заглавието буква по буква (магнитно отблъскване в site.js); <em> частта е cyan. */
function letters(title) {
  return title.split(/(<em>[\s\S]*?<\/em>)/).map((part) => {
    const em = part.startsWith("<em>");
    const text = part.replace(/<\/?em>/g, "");
    // Думите са неделими (inline-block букви иначе се чупят по средата на дума).
    return text.split(" ").map((word) => (word ? `<span class="w">${[...word].map((ch) => `<span class="l"${em ? ' style="color:var(--cyan)"' : ""}>${esc(ch)}</span>`).join("")}</span>` : "")).join(" ");
  }).join("");
}

function hero(ui) {
  return `<section class="hero" id="top"><canvas class="hero-canvas" id="hero-canvas" aria-hidden="true"></canvas><div class="hero-scan" aria-hidden="true"><i></i></div><div class="wrap"><div class="tag">${esc(ui.hero.eyebrow)}</div><h1 aria-label="${esc(ui.hero.title.replace(/<[^>]+>/g, ""))}">${letters(ui.hero.title)}</h1><p class="hero-sub">${esc(ui.demos.eyebrow)} · BG · EN · IT</p><p class="hero-desc">${esc(ui.hero.lede)}</p><div class="cta-row"><a class="btn btn-solid" href="#demos" data-magnetic>${esc(ui.hero.ctaDemos)} ${ICON.arrow}</a><a class="btn" href="${PATHS.pricing[ui.code]}" data-magnetic>${esc(ui.hero.ctaPricing)}</a></div>${ui.hero.proof ? `<p class="hero-proof">${esc(ui.hero.proof)}</p>` : ""}<ul class="stats">${ui.hero.stats.map((s) => `<li><b>${esc(s.n)}</b><span>${esc(s.l)}</span></li>`).join("")}</ul></div><div class="hud hud-l">${esc(ui.brand.hudLeft)}</div><div class="hud hud-r">${esc(ui.brand.hudRight)}</div></section>`;
}

const ticker = (ui) => `<div class="ticker" tabindex="0" aria-label="ticker"><div class="ticker-track"><span>${esc(ui.brand.ticker)}</span><span>${esc(ui.brand.ticker)}</span></div></div>`;

// Браншовете за филтъра над демотата: по 3 демота във всеки, за да остава редът на мрежата пълен.
const BRANCH = { avtoservis: "auto", avtokashta: "auto", stroitelstvo: "auto", magazin: "shop", drehi: "shop", mebeli: "shop", restorant: "food", burger: "food", hotel: "food", klinika: "health", salon: "health", fitnes: "health", advokati: "office", schetovodstvo: "office", imoti: "office" };
const demoFilter = (ui) => { const f = ui.demos.filter; return `<div class="demo-filter" role="group" aria-label="${esc(f.label)}">${["all", ...new Set(Object.values(BRANCH))].map((k) => `<button type="button" data-filter="${k}" aria-pressed="${k === "all"}">${esc(f[k])}</button>`).join("")}</div>`; };

function demoCard(lang, demo, ui, i) {
  const t = demo.t[lang], th = demo.theme, href = demoPath(lang, demo);
  return `<article class="cell demo-card reveal" data-branch="${BRANCH[demo.id]}" style="--c-bg:${th.bg};--c-accent:${th.accent};--c-text:${th.text};--c-surface:${th.surface}" data-cursor><a class="demo-cover" href="${href}" data-preview="${href}" aria-label="${esc(ui.demos.open)}: ${esc(t.name)}"><span class="cover-art" aria-hidden="true">${DEMO_ICONS[demo.icon]}<span class="cover-name" style="font-family:${th.display}">${esc(t.name)}</span></span>${previewShot(lang, demo, t.name)}<span class="live" aria-hidden="true">${esc(ui.brand.live)}</span></a><div class="demo-meta"><div><span class="mono-num">${String(i + 1).padStart(3, "0")}</span> <span class="cat">${esc(t.category)}</span>${labBadge(demo.id, ui)}<h3 data-scramble>${esc(t.name)}</h3><span class="inc">${[ui.demos.includes[t.hero.widget.kind], ...ui.demos.includes.always.split(" · ")].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join("")}</span><span class="sw" aria-hidden="true"><i style="background:${th.bg}"></i><i style="background:${th.accent}"></i><i style="background:${th.accent2}"></i><i style="background:${th.text}"></i></span></div><div class="demo-actions"><button class="dev-btn" type="button" data-device="${href}" data-name="${esc(t.name)}">${esc(ui.brand.preview)}</button><a class="open" href="${href}">${esc(ui.brand.open)}</a></div></div><a class="v-link" href="${verticalPath(lang, demo)}">${esc(ui.vertical.priceFor.replace("{business}", t.category.charAt(0).toLowerCase() + t.category.slice(1)))}</a></article>`;
}

/** Модал „преглед на устройства": iframe на демото в десктоп · таблет · телефон рамка (site.js). */
function devModal(ui) {
  const b = ui.brand;
  return `<div class="devmodal" id="devmodal" hidden role="dialog" aria-modal="true" aria-label="${esc(b.preview)}"><div class="dev-bar"><span class="dev-name hud"></span><div class="dev-switch" role="group" aria-label="${esc(b.preview)}"><button type="button" class="on" data-w="1440">${esc(b.devices.desktop)}</button><button type="button" data-w="834">${esc(b.devices.tablet)}</button><button type="button" data-w="390">${esc(b.devices.phone)}</button></div><a class="dev-open" href="#" target="_blank" rel="noopener">${esc(b.openNew)}</a><button type="button" class="dev-close" aria-label="${esc(b.close)}">✕</button></div><div class="dev-stage"><div class="dev-frame" style="--w:1440px"><iframe title="" loading="lazy"></iframe></div></div></div>`;
}

function demos(lang, ui) {
  return `<section class="section" id="demos"><div class="wrap"><div class="tag reveal">// ${esc(ui.demos.eyebrow)}</div>${ghost(ui.demos.title)}<p class="lede reveal">${esc(ui.demos.lede)}</p>${demoFilter(ui)}<div class="grid1 compact">${DEMOS.map((d, i) => demoCard(lang, d, ui, i)).join("")}</div><p class="more reveal"><a class="btn btn-solid" href="${PATHS.vertical[lang]}" data-magnetic>${esc(ui.vertical.eyebrow)} ${ICON.arrow}</a> <a class="btn" href="${PATHS.admin[lang]}" data-magnetic>${esc(ui.admin.eyebrow)} ${ICON.arrow}</a></p></div></section>${devModal(ui)}`;
}

/** Реалните проекти (6 от 14 в хъба, всичките на /proekti/) — доказателството, че демотата не са само демота. */
function projects(lang, ui) {
  const p = ui.projects;
  return `<section class="section alt" id="projects"><div class="wrap"><div class="tag reveal">// ${esc(p.eyebrow)}</div>${ghost(p.title)}<p class="lede reveal">${esc(p.lede)}</p><div class="grid1 projects compact">${PROJECTS.slice(0, 6).map((pr, i) => projectCard(lang, pr, ui, i, false)).join("")}</div><p class="more reveal"><a class="btn" href="${PATHS.projects[lang]}" data-magnetic>${esc(p.all)} ${ICON.arrow}</a></p></div></section>`;
}

function process(ui) {
  return `<section class="section alt" id="process"><div class="wrap"><div class="tag reveal">// ${esc(ui.process.eyebrow)}</div>${ghost(ui.process.title)}<div class="rows">${ui.process.steps.map((s, i) => `<div class="row reveal" data-cursor><span class="mono-num">0${i + 1}</span><h3 data-scramble>${esc(s.t)}</h3><p>${esc(s.d)}</p></div>`).join("")}</div></div></section>`;
}

function why(ui) {
  return `<section class="section" id="why"><div class="wrap"><div class="tag reveal">// ${esc(ui.why.eyebrow)}</div>${ghost(ui.why.title)}<div class="grid1" style="margin-top:48px">${ui.why.items.map((i, n) => `<article class="cell reveal" data-cursor><span class="ic">${ICON[i.icon]}</span><span class="mono-num">0${n + 1}</span><h3 data-scramble>${esc(i.t)}</h3><p>${esc(i.d)}</p></article>`).join("")}</div></div></section>`;
}

function pricingTeaser(lang, ui) {
  return `<section class="section alt" id="pricing"><div class="wrap"><div class="tag reveal">// ${esc(ui.pricingTeaser.eyebrow)}</div>${ghost(tx(ui.pricingTeaser.title, lang))}<p class="lede reveal">${esc(ui.pricingTeaser.lede)}</p><div class="mini reveal">${TIERS.map((t) => `<a class="${t.popular ? "pop" : ""}" href="${PATHS.pricing[lang]}#${t.id}" data-cursor><span>${esc(ui.pricing.tiers[t.id].name)} — ${esc(ui.pricing.tiers[t.id].tag)}</span><b>${money(shown(t.price, lang), lang)}</b></a>`).join("")}</div><div class="cta-row" style="margin-top:32px"><a class="btn btn-solid" href="${PATHS.pricing[lang]}" data-magnetic>${esc(ui.pricingTeaser.cta)} ${ICON.arrow}</a><a class="btn" href="${PATHS.quote[lang]}" data-magnetic>${esc(ui.quote.eyebrow)} ${ICON.arrow}</a></div></div></section>`;
}

// Формата праща POST /api/contact (api/server.mjs зад Nginx). С JS — fetch + съобщение на място; без JS —
// обикновен POST и HTML отговор от API-то. Honeypot полето „website" е скрито за хора, ботовете го пълнят.
function contactForm(lang, ui) {
  const f = ui.contact.form;
  const consent = esc(f.consent).replace("{legal}", `<a href="${PATHS.legal[lang]}">${esc(f.consentLink)}</a>`);
  const msgs = { sending: f.sending, sent: f.sent, invalid: f.invalid, error: f.error };
  return `<form class="c-form" id="cform" action="/api/contact" method="post" novalidate data-lang="${lang}" data-t="${esc(JSON.stringify(msgs))}"><input type="hidden" name="lang" value="${lang}">
<div class="c-grid"><label><span>${esc(f.name)}</span><input name="name" required minlength="2" maxlength="80" autocomplete="name"></label><label><span>${esc(f.email)}</span><input type="email" name="email" required maxlength="120" autocomplete="email" inputmode="email"></label><label><span>${esc(f.company)}</span><input name="company" maxlength="120" autocomplete="organization"></label><label><span>${esc(f.demo)}</span><select name="demo"><option value="">${esc(f.demoNone)}</option>${DEMOS.map((d) => `<option value="${d.id}">${esc(d.t[lang].name)} · ${esc(d.t[lang].category)}</option>`).join("")}</select></label></div>
<label class="c-msg"><span>${esc(f.message)}</span><textarea name="message" required minlength="10" maxlength="2000" rows="5" placeholder="${esc(f.messagePh)}"></textarea></label>
<label class="c-consent"><input type="checkbox" name="consent" value="on" required><span>${consent}</span></label>
<div class="c-hp" aria-hidden="true"><label>${esc(f.hp)}<input name="website" tabindex="-1" autocomplete="off"></label></div>
<div class="cta-row"><button class="btn btn-solid" type="submit" data-magnetic>${ICON.mail} ${esc(f.send)}</button><a class="btn" href="mailto:${BRAND_EMAIL}" data-magnetic>${esc(ui.contact.email)} ${ICON.arrow}</a></div>
<p class="c-status" role="status" aria-live="polite"></p></form>`;
}

/** Преките канали над формата: работят и когато API-то не отговаря. */
function directContacts(lang, ui, waText) {
  const d = ui.contact.direct;
  return `<ul class="c-direct">${phoneOrder(lang).map((k) => `<li><a href="tel:${BRAND_PHONES[k].tel}">${ICON.phone}<span><small>${esc(d[k])}</small><b>${BRAND_PHONES[k].label}</b></span></a></li>`).join("")}<li><a href="${esc(whatsapp(waText))}" target="_blank" rel="noopener">${ICON.chat}<span><small>${esc(d.wa)}</small><b>${esc(d.waCta)}</b></span></a></li></ul>`;
}

export function contact(lang, ui, title = ui.contact.title, lede = ui.contact.lede, waText = ui.contact.direct.waText) {
  return `<section class="section" id="contact"><div class="wrap"><div class="contact-box reveal"><i class="corner c1"></i><i class="corner c2"></i><i class="corner c3"></i><i class="corner c4"></i><div class="tag">// ${esc(ui.contact.eyebrow)}</div><h2 class="contact-title">${title}</h2><p class="lede">${esc(lede)}</p>${directContacts(lang, ui, waText)}${contactForm(lang, ui)}<p class="hud" style="margin-top:28px">${esc(ui.contact.where)} · <a href="${CONTACT_URL[lang]}" target="_blank" rel="noopener">${esc(ui.contact.site)}</a></p></div></div></section>`;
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
function faqSection(lang, ui) {
  const f = ui.faq;
  return `<section class="section alt" id="faq"><div class="wrap" style="max-width:860px"><div class="tag reveal">// ${esc(f.eyebrow)}</div>${ghost(f.title)}<div style="height:28px"></div>${f.items.map((it, i) => `<details class="faq"${i === 0 ? " open" : ""}><summary><h3>${esc(tx(it.q, lang))}</h3></summary><p style="padding:0 0 18px;font-size:12px;line-height:1.9;color:var(--text-2)">${esc(tx(it.a, lang))}</p></details>`).join("")}</div></section>`;
}

export function renderHub(lang) {
  const ui = I18N[lang], path = PATHS.hub[lang];
  return join([
    head({ lang, title: ui.meta.hubTitle, description: ui.meta.hubDesc, keywords: ui.meta.hubKeywords, path, paths: PATHS.hub, fonts: HUB_FONTS, css: ["/assets/site.css"], themeColor: BRAND_BG, extra: schema(lang, ui, path) }),
    `<body class="hub">`, boot(ui), siteNav(lang, ui, PATHS.hub),
    `<main id="main">`, hero(ui), ticker(ui), demos(lang, ui), projects(lang, ui), `<div class="divider"></div>`, process(ui), why(ui), pricingTeaser(lang, ui), faqSection(lang, ui), contact(lang, ui), `</main>`,
    siteFooter(lang, ui),
    `<script src="/assets/site.js" defer></script><script src="/assets/raven.js" defer></script><script src="/assets/hero.js" defer></script>`,
    `</body></html>`,
  ]);
}
