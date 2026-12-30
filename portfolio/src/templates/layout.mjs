// layout.mjs — общата обвивка на хъба и вътрешните страници (редизайн 2026-12, езикът на carbonstealth.eu):
// меню, глава със сцена, редове „заглавие | текст“, краят с формата, футър. Две повърхности: КАРБОН (главата,
// краят, футърът) и СТУДИО (светъл хром — тук се чете). Стиловете са в assets/site.css, поведението в site.js.
import { esc, join, head, credit, PATHS, demoPath, LANGS, BRAND_EMAIL, BRAND_URL, BRAND_PHONES, phoneOrder, whatsapp, BROCHURE_PDF, V4 } from "../lib/html.mjs";
import { I18N } from "../i18n/index.mjs";
import { DEMOS } from "../demos/index.mjs";

export const BRAND_BG = "#0A0C0E";
/** Space Grotesk няма кирилица → българските страници са изцяло на Onest; двата шрифта не се смесват в един ред. */
export const hubFonts = (lang) => [lang === "bg" ? "brand-bg" : "brand"];
const CONTACT_URL = { bg: `${BRAND_URL}/bg/kontakti/`, en: `${BRAND_URL}/en/contact/`, it: `${BRAND_URL}/contatti/` };

const logo = (extra = "") => `<picture><source srcset="/logo.webp" type="image/webp"><img class="logo" src="/logo.png" alt="Carbon Stealth VCC" width="673" height="160"${extra}></picture>`;

export function siteNav(lang, ui, current) {
  const here = current[lang], n = ui.nav;
  const links = [[`${PATHS.hub[lang]}#demos`, n.demos], [PATHS.projects[lang], n.projects], [PATHS.vertical[lang], n.vertical], [PATHS.pricing[lang], n.pricing], [PATHS.blog[lang], n.blogNav], [`${PATHS.hub[lang]}#contact`, n.contact]];
  const cur = (h) => (h === here ? ' aria-current="page"' : "");
  const langs = LANGS.map((l) => `<a href="${current[l]}" hreflang="${l}" lang="${l}" aria-label="${I18N[l].name}"${l === lang ? ' aria-current="page"' : ""}>${I18N[l].short}</a>`).join("");
  return `<a class="cs-skip" href="#main">${esc(n.skip)}</a><nav class="nav" aria-label="${esc(n.menu)}" data-open="${esc(n.menu)}" data-close="${esc(n.close)}"><a href="${PATHS.hub[lang]}" aria-label="Carbon Stealth VCC">${logo()}</a><div class="nav-m" id="menu">${links.map(([h, l]) => `<a href="${h}"${cur(h)}>${esc(l)}</a>`).join("")}<a class="pv" href="${PATHS.quote[lang]}"${cur(PATHS.quote[lang])}>${esc(n.quoteNav)}</a><div class="nav-t">${phoneOrder(lang).map((k) => `<a href="tel:${BRAND_PHONES[k].tel}">${BRAND_PHONES[k].label}</a>`).join("")}</div><div class="nav-l" role="group" aria-label="Language">${langs}</div></div></nav>`;
}

export function siteFooter(lang, ui) {
  const b = ui.brand, a = (h, t) => `<li><a href="${h}">${esc(t)}</a></li>`, half = Math.ceil(DEMOS.length / 2);
  const demos = (list) => `<ul>${list.map((d) => a(demoPath(lang, d), `${d.t[lang].name} · ${d.t[lang].category}`)).join("")}</ul>`;
  const wa = esc(whatsapp(ui.contact.direct.waText));
  return `<footer class="foot"><div class="foot-g"><div class="foot-b">${logo(' loading="lazy"')}<p>${esc(b.desc)}</p><p>${b.company.map(([h, l]) => `<a href="${h}"${h.startsWith("http") ? ' target="_blank" rel="noopener"' : ""}>${esc(l)}</a>`).join("")}${phoneOrder(lang).map((k) => `<a href="tel:${BRAND_PHONES[k].tel}">${BRAND_PHONES[k].label}</a>`).join("")}<a href="${wa}" target="_blank" rel="noopener">WhatsApp</a></p></div><div class="foot-d"><h2 class="foot-h">${esc(b.cols.demos)}</h2><div>${demos(DEMOS.slice(0, half))}${demos(DEMOS.slice(half))}</div></div><div><h2 class="foot-h">${esc(b.cols.company)}</h2><ul>${[[PATHS.projects, ui.nav.projects], [PATHS.vertical, ui.vertical.eyebrow], [PATHS.local, ui.local.eyebrow], [PATHS.pricing, ui.nav.pricing], [PATHS.quote, ui.quote.eyebrow], [PATHS.hosting, ui.hosting.eyebrow], [PATHS.admin, ui.admin.eyebrow], [PATHS.blog, ui.nav.blogNav]].map(([p, t]) => a(p[lang], t)).join("")}</ul></div><div><h2 class="foot-h">${esc(b.cols.legal)}</h2><ul>${a(PATHS.legal[lang], ui.footer.legal)}${a(PATHS.a11y[lang], ui.nav.a11y)}<li><a href="${BROCHURE_PDF[lang]}" download>${esc(ui.nav.brochure)}</a></li></ul></div></div><div class="foot-l"><span>© ${new Date().getFullYear()} ${esc(b.impressum)}</span><span>${esc(ui.footer.built)}</span>${credit(lang)}</div></footer><a class="wa-float" href="${wa}" target="_blank" rel="noopener" aria-label="WhatsApp"><img src="${V4}/whatsapp.webp" alt="" width="112" height="112" loading="lazy"></a>`;
}

// Формата праща POST /api/contact (api/server.mjs зад Nginx). С JS — fetch + съобщение на място; без JS —
// обикновен POST и HTML отговор от API-то. Honeypot полето „website" е скрито за хора, ботовете го пълнят.
function contactForm(lang, ui) {
  const f = ui.contact.form;
  const consent = esc(f.consent).replace("{legal}", `<a href="${PATHS.legal[lang]}">${esc(f.consentLink)}</a>`);
  const msgs = { sending: f.sending, sent: f.sent, invalid: f.invalid, error: f.error };
  return `<form class="c-form" id="cform" action="/api/contact" method="post" novalidate data-lang="${lang}" data-t="${esc(JSON.stringify(msgs))}"><input type="hidden" name="lang" value="${lang}">
<label class="h2"><span>${esc(f.name)}</span><input name="name" required minlength="2" data-bad="${esc(f.bad.name)}" maxlength="80" autocomplete="name"></label><label class="h2"><span>${esc(f.email)}</span><input type="email" name="email" required maxlength="120" data-bad="${esc(f.bad.email)}" autocomplete="email" inputmode="email"></label><label class="h2"><span>${esc(f.company)}</span><input name="company" maxlength="120" autocomplete="organization"></label><label class="h2"><span>${esc(f.demo)}</span><select name="demo"><option value="">${esc(f.demoNone)}</option>${DEMOS.map((d) => `<option value="${d.id}">${esc(d.t[lang].name)} · ${esc(d.t[lang].category)}</option>`).join("")}</select></label>
<label><span>${esc(f.message)}</span><textarea name="message" required minlength="10" data-bad="${esc(f.bad.message)}" maxlength="2000" rows="5" placeholder="${esc(f.messagePh)}"></textarea></label>
<label class="c-consent"><input type="checkbox" name="consent" value="on" required data-bad="${esc(f.bad.consent)}"><span>${consent}</span></label>
<div class="c-hp" aria-hidden="true"><label>${esc(f.hp)}<input name="website" tabindex="-1" autocomplete="off"></label></div>
<button class="cta" type="submit">${esc(f.send)}</button>
<p class="c-status" role="status" aria-live="polite"></p></form>`;
}

/** Широка снимка: webp по ширини. Файловете ги прави marketing/blender/export.py. */
export function pic(name, widths, sizes, w, h, { alt = "", eager = false, cls = "" } = {}) {
  return `<img${cls ? ` class="${cls}"` : ""} src="${V4}/${name}-${widths[Math.min(1, widths.length - 1)]}.webp" srcset="${widths.map((x) => `${V4}/${name}-${x}.webp ${x}w`).join(", ")}" sizes="${sizes}" alt="${esc(alt)}" width="${w}" height="${h}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async">`;
}

/** Краят на страницата: нишката излиза от карбона, вляво преките пътища, вдясно формата. */
export function contact(lang, ui, title = ui.contact.title, lede = ui.contact.lede, waText = ui.contact.direct.waText) {
  const d = ui.contact.direct;
  return `<section class="end" id="contact">${pic("macro", [1280, 2000, 2880], "max(100vw,190vh)", 2880, 1440)}<div class="z"><div class="who"><h2>${title}</h2><p>${esc(lede)}</p><ul class="ways"><li><a href="mailto:${BRAND_EMAIL}">${BRAND_EMAIL}</a></li>${phoneOrder(lang).map((k) => `<li><a href="tel:${BRAND_PHONES[k].tel}">${BRAND_PHONES[k].label}</a></li>`).join("")}<li><a href="${esc(whatsapp(waText))}" target="_blank" rel="noopener">${esc(d.waCta)}</a></li></ul><p class="wh">${esc(ui.contact.where)}. <a href="${CONTACT_URL[lang]}" target="_blank" rel="noopener">carbonstealth.eu</a></p></div>${contactForm(lang, ui)}</div></section>`;
}

/** Пътечката над заглавието: [[адрес, текст], …, [null, текущата страница]]. */
export const crumbs = (lang, items) => `<nav class="bc" aria-label="breadcrumb"><a href="${PATHS.hub[lang]}">Portfolio</a>${items.map(([h, t]) => (h ? `<a href="${h}">${esc(t)}</a>` : `<span>${esc(t)}</span>`)).join("")}</nav>`;

/** Глава на вътрешна страница. scene: "door" | "roof" | "street" (рендер на сградата) | "" (само карбон) | готов HTML. */
export function pageHead(lang, { crumb, h1, lede = "", extra = "", scene = "", ledeCls = "" }) {
  const sc = ["door", "roof", "street"].includes(scene) ? `<div class="sc">${pic(`${scene}-${lang}`, [1000, 2000], "(max-width:900px) 100vw, 78vw", 2600, 1092, { eager: true })}</div>` : scene;
  const k = ["door", "roof", "street"].includes(scene) ? `k-${scene}` : scene ? "k-room" : "k-plain";
  return `<header class="hero-s ${k}">${sc}<div class="w">${crumb || ""}<h1>${h1}</h1>${lede ? `<p class="lead-p${ledeCls ? ` ${ledeCls}` : ""}">${lede}</p>` : ""}${extra}</div></header>`;
}

/** Ред в светлото студио: вляво заглавието, вдясно съдържанието; wide = заглавие отгоре, съдържание на цяла ширина. */
export const row = (title, html, { id = "", cls = "", wide = false, lede = "" } = {}) => `<section class="s${wide ? " wd" : ""}${cls ? ` ${cls}` : ""}"${id ? ` id="${id}"` : ""}><h2>${title}</h2><div class="c">${lede ? `<p class="lead">${lede}</p>` : ""}${html}</div></section>`;

export const faqList = (items) => items.map((f, i) => `<details class="faq"${i === 0 ? " open" : ""}><summary><h3>${esc(f.q)}</h3></summary><p>${esc(f.a)}</p></details>`).join("");

/** Цяла страница: head + меню + main + футър. Съдържанието на main идва готово. */
export function page(lang, { title, description, keywords, path, paths, schema, main, css = [], js = [], cls = "", ogImage, fonts = [], preload = "" }) {
  const ui = I18N[lang];
  return join([
    head({ lang, title, description, keywords, path, paths, fonts: [...hubFonts(lang), ...fonts], css: ["/assets/site.css", ...css], themeColor: BRAND_BG, early: `<script src="/assets/js-flag.js"></script>`, ogImage: ogImage || `/og/${lang}/home.jpg`, extra: preload + schema }),
    `<body class="hub${cls ? ` ${cls}` : ""}">`, siteNav(lang, ui, paths),
    `<main id="main">`, main, `</main>`,
    siteFooter(lang, ui), ["/assets/site.js", ...js].map((s) => `<script src="${s}" defer></script>`).join(""), `</body></html>`,
  ]);
}

/** Модал „виж на телефон и таблет“: iframe на демото в рамка (site.js: фокус, Escape, размери). */
export function devModal(ui) {
  const b = ui.brand;
  return `<div class="devmodal" id="devmodal" hidden role="dialog" aria-modal="true" aria-label="${esc(b.preview)}"><div class="dev-bar"><span class="dev-name"></span><div class="dev-switch" role="group" aria-label="${esc(b.preview)}"><button type="button" data-w="1440">${esc(b.devices.desktop)}</button><button type="button" data-w="834">${esc(b.devices.tablet)}</button><button type="button" class="on" data-w="390">${esc(b.devices.phone)}</button></div><a class="dev-open" href="#" target="_blank" rel="noopener">${esc(b.openNew)}</a><button type="button" class="dev-close" aria-label="${esc(b.close)}"></button></div><div class="dev-stage"><div class="dev-frame phone" style="--w:390px"><iframe title="${esc(b.preview)}" loading="lazy"></iframe></div></div></div>`;
}
export { CONTACT_URL };
