// hosting.mjs — страницата „Хостинг и поддръжка": двата плана (цените от src/pricing.mjs по ДДС конвенцията),
// как е устроено, какво не е включено, FAQ (FAQPage JSON-LD).
import { esc, jsonLd, ORG, PATHS, SITE, BRAND_EMAIL } from "../lib/html.mjs";
import { I18N } from "../i18n/index.mjs";
import { ADDONS, money, shown, tx } from "../pricing.mjs";
import { page, pageHead, crumbs, contact, row, faqList } from "./layout.mjs";

export function renderHosting(lang) {
  const ui = I18N[lang], h = ui.hosting, p = ui.pricing, path = PATHS.hosting[lang];
  const price = (id) => ADDONS.find((a) => a.id === id);
  const plans = h.plans.map((pl) => { const a = price(pl.price); return `<article class="tier${pl.popular ? " pop" : ""}">${pl.popular ? `<span class="pop-badge">${esc(p.popular)}</span>` : ""}<h3>${esc(pl.name)}</h3><p class="tier-price"><strong>${money(shown(a.price, lang), lang)}</strong></p><p class="tier-vat">${esc(p.monthly)} · ${esc(p.hud)}</p><ul>${pl.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul><p class="tier-delivery"></p><a class="cta" href="mailto:${BRAND_EMAIL}?subject=${encodeURIComponent(pl.name + " — Carbon Stealth")}">${esc(p.choose)}</a></article>`; }).join("");
  const schema = jsonLd({ "@context": "https://schema.org", "@graph": [
    { "@type": "WebPage", "@id": SITE + path, url: SITE + path, name: h.title, description: tx(h.desc, lang), inLanguage: lang, isPartOf: { "@id": `${SITE}/#website` }, publisher: ORG },
    { "@type": "Service", name: h.eyebrow, serviceType: "Web hosting and maintenance", provider: { "@id": ORG["@id"] }, areaServed: ["BG", "IT", "EU"], offers: h.plans.map((pl) => ({ "@type": "Offer", name: pl.name, price: shown(price(pl.price).price, lang), priceCurrency: "EUR", priceSpecification: { "@type": "UnitPriceSpecification", price: shown(price(pl.price).price, lang), priceCurrency: "EUR", unitCode: "MON", valueAddedTaxIncluded: lang === "bg" } })) },
    { "@type": "FAQPage", mainEntity: h.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
    { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Carbon Stealth Portfolio", item: SITE + PATHS.hub[lang] }, { "@type": "ListItem", position: 2, name: h.eyebrow, item: SITE + path }] },
  ] });
  return page(lang, {
    title: h.title, description: tx(h.desc, lang), keywords: h.keywords, path, paths: PATHS.hosting, schema, css: ["/assets/page.css"],
    main: pageHead(lang, { crumb: crumbs(lang, [[null, h.eyebrow]]), h1: h.h1, lede: esc(h.lede), scene: "roof" })
      + `<div class="pg">${row(esc(h.plansTitle), `<div class="tiers t2">${plans}</div>`, { wide: true })}`
      + row(esc(h.factsTitle), h.facts.map(([t, d]) => `<h3>${esc(t)}</h3><p>${esc(d)}</p>`).join(""))
      + row(esc(h.notTitle), `<ul class="terms">${h.not.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`)
      + row(esc(h.faqTitle), faqList(h.faq), { id: "faq" }) + `</div>` + contact(lang, ui),
  });
}
