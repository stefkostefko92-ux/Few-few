// pricing.mjs — страницата с цени: пакети → добавки → сравнение → пазарни диапазони → ДДС → условия → въпроси →
// източници. Числата идват САМО от src/pricing.mjs, показани по ДДС конвенцията на carbonstealth.eu: BG бруто
// „с включен 20% ДДС“, EN/IT нето (shown/shownMarket). Без публично „X% под пазара“ и без задраскани пазарни
// цени (решение на собственика, 17.09.2026); таблицата с диапазоните е справка с източници, не обещание.
import { esc, jsonLd, ORG, PATHS, SITE, BRAND_EMAIL, dateFmt } from "../lib/html.mjs";
import { I18N } from "../i18n/index.mjs";
import { TIERS, ADDONS, MARKET_RANGES, SOURCES, RESEARCH_DATE, fmt, money, shown, shownMarket, tx, VAT_CONVENTION } from "../pricing.mjs";
import { page, pageHead, crumbs, contact, row, faqList } from "./layout.mjs";

const range = ([a, b], lang, suffix = "") => `${lang === "en" ? "€" : ""}${fmt(shownMarket(a, lang), lang)} – ${money(shownMarket(b, lang), lang)}${suffix}`;
const mail = (subject) => `mailto:${BRAND_EMAIL}?subject=${encodeURIComponent(subject + " — Carbon Stealth")}`;

function market(p, lang) {
  const monthly = new Set(["maint", "seo"]);
  return row(esc(p.marketTitle), `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(p.marketTitle)}"><table><thead><tr><th>${esc(p.marketCols.item)}</th><th>${esc(p.marketCols.bg)}</th><th>${esc(p.marketCols.it)}</th><th>${esc(p.marketCols.eu)}</th></tr></thead><tbody>${MARKET_RANGES.map((r) => { const s = monthly.has(r.id) ? " " + p.perMonth : ""; return `<tr><th scope="row">${esc(p.marketRows[r.id])}</th><td>${range(r.bg, lang, s)}</td><td>${range(r.it, lang, s)}</td><td>${range(r.eu, lang, s)}</td></tr>`; }).join("")}</tbody></table></div>`, { id: "market", wide: true, lede: esc(p.marketLede) });
}

const tiers = (p, lang) => row(esc(p.packagesTitle), `<div class="tiers">${TIERS.map((t) => { const x = p.tiers[t.id]; return `<article class="tier${t.popular ? " pop" : ""}" id="${t.id}">${t.popular ? `<span class="pop-badge">${esc(p.popular)}</span>` : ""}<h3>${esc(x.name)}</h3><p class="tier-tag">${esc(x.tag)}</p><p class="tier-price"><strong>${money(shown(t.price, lang), lang)}</strong></p><p>${esc(x.desc)}</p><ul>${x.features.map((f) => `<li>${esc(f)}</li>`).join("")}</ul><p class="tier-delivery">${esc(p.delivery)}: ${t.days[0]}–${t.days[1]} ${esc(p.days)}</p><a class="cta" href="${mail(x.name)}">${esc(p.choose)}</a></article>`; }).join("")}</div>`, { id: "packages", wide: true, lede: esc(p.packagesLede) });

const addons = (p, lang) => row(esc(p.addonsTitle), `<div class="addons">${ADDONS.map((a) => `<div class="addon"><span>${esc(p.addons[a.id])}</span><span class="addon-price"><strong>${money(shown(a.price, lang), lang)}</strong> <small>${esc(a.kind === "monthly" ? p.monthly : p.once)}</small></span></div>`).join("")}</div>`, { id: "addons", lede: esc(p.addonsLede) });

const vat = (p) => row(esc(p.vatTitle), p.vat.items.map(([h, d]) => `<h3>${esc(h)}</h3><p>${esc(d)}</p>`).join("") + `<p class="tiny">${esc(p.vat.note)}</p>`, { id: "vat" });

const compare = (p, lang) => row(esc(p.compareTitle), `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(p.compareTitle)}"><table class="table-compare"><thead><tr><td></td>${p.compareCols.map((c, i) => `<th scope="col"${i === 0 ? ' class="us"' : ""}>${esc(c)}</th>`).join("")}</tr></thead><tbody>${p.compareRows.map((r) => `<tr><th scope="row">${esc(r[0])}</th>${r.slice(1).map((c, i) => `<td${i === 0 ? ' class="us"' : ""}>${esc(tx(c, lang))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`, { id: "compare", wide: true, lede: esc(p.compareLede) });

const sources = (p, lang) => row(esc(p.sourcesTitle), `<p>${esc(p.sourcesLede)} <time datetime="${RESEARCH_DATE}">${dateFmt(RESEARCH_DATE, lang)}</time></p><ol class="sources">${SOURCES.map((s) => `<li><a href="${s.url}" target="_blank" rel="noopener nofollow">${esc(s.name)}</a></li>`).join("")}</ol>`, { id: "sources" });

function schema(lang, ui, path) {
  const p = ui.pricing, gross = VAT_CONVENTION[lang] === "gross";
  return jsonLd({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebPage", "@id": SITE + path, url: SITE + path, name: tx(ui.meta.pricingTitle, lang), description: tx(ui.meta.pricingDesc, lang), inLanguage: lang, isPartOf: { "@id": `${SITE}/#website` }, publisher: ORG },
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Carbon Stealth Portfolio", item: SITE + PATHS.hub[lang] }, { "@type": "ListItem", position: 2, name: p.packagesTitle, item: SITE + path }] },
      ...TIERS.map((t) => ({ "@type": "Product", name: `${p.tiers[t.id].name} — ${p.tiers[t.id].tag}`, description: p.tiers[t.id].desc, brand: { "@type": "Brand", name: "Carbon Stealth" }, offers: { "@type": "Offer", price: shown(t.price, lang), priceCurrency: "EUR", url: SITE + path + "#" + t.id, availability: "https://schema.org/InStock", priceSpecification: { "@type": "UnitPriceSpecification", price: shown(t.price, lang), priceCurrency: "EUR", valueAddedTaxIncluded: gross }, seller: { "@id": ORG["@id"] } } })),
      { "@type": "FAQPage", mainEntity: p.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
    ],
  });
}

export function renderPricing(lang) {
  const ui = I18N[lang], p = ui.pricing, path = PATHS.pricing[lang];
  return page(lang, {
    title: tx(ui.meta.pricingTitle, lang), description: tx(ui.meta.pricingDesc, lang), keywords: ui.meta.pricingKeywords, path, paths: PATHS.pricing, schema: schema(lang, ui, path), css: ["/assets/page.css"],
    main: pageHead(lang, { crumb: crumbs(lang, [[null, p.eyebrow]]), h1: p.title, lede: esc(p.lede), extra: `<p class="small">${esc(p.hud)}</p><div class="ctas"><a class="cta" href="${PATHS.quote[lang]}">${esc(ui.quote.eyebrow)}</a><a class="go" href="${PATHS.hosting[lang]}">${esc(ui.hosting.eyebrow)}</a></div>`, scene: "door" })
      + `<div class="pg">${tiers(p, lang)}${addons(p, lang)}${compare(p, lang)}${market(p, lang)}${vat(p)}${row(esc(p.termsTitle), `<ul class="terms">${p.terms.map((t) => `<li>${esc(tx(t, lang))}</li>`).join("")}</ul>`, { id: "terms" })}${row(esc(p.faqTitle), faqList(p.faq), { id: "faq" })}${sources(p, lang)}</div>`
      + contact(lang, ui, p.ctaTitle, p.ctaLede),
  });
}
