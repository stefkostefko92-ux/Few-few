// frontend/scripts/prerender.mjs
// Build-time static prerender — pure Node, NO browser (runs in node:22-alpine).
//
// Problem it solves: the app is a client-side SPA, so AEO crawlers that do not
// execute JavaScript (ClaudeBot, PerplexityBot, GPTBot, OAI-SearchBot) only see
// an empty <div id="root"> + <noscript>. This script post-processes `dist/`:
//   • localized routes (/bg …/pl) get their own index.html with translated
//     <title>/description/<html lang>, hreflang cluster, per-locale
//     WebPage+FAQPage JSON-LD, and a crawlable content snapshot in #root;
//   • the English root gets a crawlable content snapshot injected into #root;
//   • legal/status routes get correct per-route <title>/description/canonical;
//   • dist/404.html — the page nginx serves WITH status 404 for unknown paths
//     (noindex, no canonical, no JSON-LD). Without it every typo URL answered
//     200 + the homepage → „Soft 404“ in Search Console (SEO audit 22.10.2026).
//
// The build then VERIFIES its own output (see „gates“ at the bottom): every
// sitemap URL and every public route in App.jsx has a file (nginx now returns
// a real 404 for anything that has none), exactly one <h1> per page, and
// JSON-LD that parses, carries at most one FAQPage and no LocalBusiness.
//
// The SPA still boots normally: main.jsx uses createRoot().render(), which
// REPLACES the snapshot in #root on mount (no hydration, so no mismatch).
// Crawlers without JS read the snapshot; users get the live SPA.
//
// Wired into `npm run build` as `vite build && node scripts/prerender.mjs`.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LANDING_TRANSLATIONS } from "../src/i18n/landing.js";
import { LANDING_CONCEPT } from "../src/i18n/landingConcept.js";
import { BAIT_COPY } from "../src/i18n/landingBait.js";
import { COMMAND_CATALOG } from "../src/data/commandsCatalog.js";
import {
  TICKET_TOOL_COMPARE, APPY_COMPARE, BEST_TICKET_BOT_GUIDE, GDPR_GUIDE, PANEL_SETUP_GUIDE, CHECKED_DATE,
} from "../src/data/growthContent.js";
import { FEATURES_HUB, FEATURE_PAGES, featureJsonLd, hubJsonLd } from "../src/data/featurePages.js";
import { DOCS_HUB, DOCS_PAGES, DOCS_KINDS, docsPath } from "../src/data/docsPages.js";
import { parseInline, groupByKind, docsJsonLd, docsHubJsonLd } from "../src/data/docsFormat.js";
import { EN_LANDING_FAQ } from "../src/data/landingFaqEn.js";
import { DPA_MD } from "../src/data/dpaText.js";
import { DPA_HEAD } from "../src/data/dpaHead.js";
import { legalToHtml } from "../src/lib/legalMarkdown.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST = join(__dirname, "..", "dist");
const SITE = "https://supremebot.carbonstealth.eu";

// Keep in sync with src/components/Seo.jsx (LANDING_LOCALES + landingPath).
const LANDING_LOCALES = ["en", "bg", "de", "es", "fr", "it", "nl", "pl"];
const landingPath = (loc) => (loc === "en" ? "/" : `/${loc}`);
const OG_LOCALE = {
  en: "en_US", bg: "bg_BG", de: "de_DE", es: "es_ES",
  fr: "fr_FR", it: "it_IT", nl: "nl_NL", pl: "pl_PL",
};

// ─── helpers ────────────────────────────────────────────────────────────────
const esc = (s = "") =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// Safe JSON-LD embedding (prevent </script> breakout).
// `id` = "seo-route-jsonld" marks the ROUTE block: components/Seo.jsx looks the
// element up by that id and REPLACES its content on mount instead of appending
// a second copy — otherwise the rendered DOM (what Googlebot indexes) carried
// the same FAQPage twice („Duplicate field FAQPage“ in Search Console).
const ROUTE_JSONLD_ID = "seo-route-jsonld";
const jsonLd = (obj, id) =>
  `<script type="application/ld+json"${id ? ` id="${id}"` : ""}>${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`;
const routeJsonLd = (obj) => jsonLd(obj, ROUTE_JSONLD_ID);

// Replace exactly once; throw if the anchor is missing so the build fails loudly
// instead of silently shipping wrong <head> tags.
function replaceOnce(html, regex, replacement, label) {
  if (!regex.test(html)) throw new Error(`prerender: anchor not found for ${label}`);
  return html.replace(regex, replacement);
}

// ─── site-wide JSON-LD (index.html) scoped per route ─────────────────────────
// index.html's @graph describes the HOME page. Before (SEO audit 22.10.2026)
// the whole block — incl. the home WebPage (url „/“), its BreadcrumbList and an
// English FAQPage — was copied into EVERY route: /terms claimed to be the home
// page, /bg carried English Q&A nobody sees there, /features/* had two
// breadcrumb trails. Google's structured-data guidelines: mark up only content
// visible on THAT page. Now each route keeps only the nodes true for it.
const STATIC_LD_RE = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/;
const SITE_NODES = ["https://carbonstealth.eu/#organization", `${SITE}/#website`];
// Landings show the tiers and prices → the product + its offers are visible there.
const LANDING_NODES = [...SITE_NODES, `${SITE}/#software`, `${SITE}/#service`];

// ids = null → keep every node (the home page); [] → drop the block entirely.
function withSiteGraph(html, ids, extra = []) {
  const m = html.match(STATIC_LD_RE);
  if (!m) throw new Error("prerender: static JSON-LD block not found in index.html");
  const graph = JSON.parse(m[1]);
  const nodes = ids ? graph["@graph"].filter((n) => ids.includes(n["@id"])) : graph["@graph"];
  if (ids && nodes.length !== ids.length) {
    const have = new Set(nodes.map((n) => n["@id"]));
    throw new Error(`prerender: JSON-LD node(s) missing in index.html: ${ids.filter((i) => !have.has(i)).join(", ")}`);
  }
  const all = [...nodes, ...extra];
  // Function replacement: JSON may contain „$“, which a replacement STRING would interpret.
  return html.replace(STATIC_LD_RE, () => (all.length ? jsonLd({ "@context": graph["@context"], "@graph": all }) : ""));
}

// Apply the common <head> overrides (title, description trio, canonical, og:url,
// og:locale, html lang) to a copy of the template.
function withHead(template, { title, description, path, lang, keywords, graph = SITE_NODES }) {
  const url = `${SITE}${path}`;
  let h = withSiteGraph(template, graph);
  h = replaceOnce(h, /<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`, "title");
  h = replaceOnce(h, /(<meta name="description" content=")[\s\S]*?("\s*\/>)/,
    `$1${esc(description)}$2`, "meta description");
  // Per-route keyword override — root CLAUDE.md rule: ≥5 keywords, always incl.
  // "Carbon Stealth". Optional: routes that don't pass `keywords` keep the
  // default set already in index.html (which also satisfies the rule).
  if (keywords && keywords.length) {
    h = replaceOnce(h, /(<meta name="keywords" content=")[\s\S]*?("\s*\/>)/,
      `$1${esc(keywords.join(", "))}$2`, "meta keywords");
  }
  h = replaceOnce(h, /(<meta property="og:description" content=")[\s\S]*?("\s*\/>)/,
    `$1${esc(description)}$2`, "og:description");
  h = replaceOnce(h, /(<meta name="twitter:description" content=")[\s\S]*?("\s*\/>)/,
    `$1${esc(description)}$2`, "twitter:description");
  h = replaceOnce(h, /(<meta property="og:title" content=")[\s\S]*?("\s*\/>)/,
    `$1${esc(title)}$2`, "og:title");
  h = replaceOnce(h, /(<meta name="twitter:title" content=")[\s\S]*?("\s*\/>)/,
    `$1${esc(title)}$2`, "twitter:title");
  h = replaceOnce(h, /(<link rel="canonical" href=")[^"]*(")/, `$1${url}$2`, "canonical");
  h = replaceOnce(h, /(<meta property="og:url" content=")[^"]*(")/, `$1${url}$2`, "og:url");
  h = replaceOnce(h, /(<meta property="og:locale" content=")[^"]*(")/,
    `$1${OG_LOCALE[lang] || "en_US"}$2`, "og:locale");
  h = replaceOnce(h, /<html lang="[^"]*"/, `<html lang="${lang}"`, "html lang");
  return h;
}

// Inject extra <head> markup (hreflang links + per-route JSON-LD) before </head>.
function injectHead(html, markup) {
  return html.replace("</head>", `${markup}\n</head>`);
}

// Inject a crawlable content snapshot into the (empty) #root.
function injectRoot(html, snapshot) {
  return replaceOnce(html, /<div id="root">\s*<\/div>/,
    `<div id="root">${snapshot}</div>`, "#root");
}

function hreflangCluster() {
  const links = LANDING_LOCALES.map(
    (loc) => `<link rel="alternate" hreflang="${loc}" href="${SITE}${landingPath(loc)}" />`
  );
  links.push(`<link rel="alternate" hreflang="x-default" href="${SITE}/" />`);
  return links.join("\n  ");
}

function writeRoute(path, html) {
  const outDir = path === "/" ? DIST : join(DIST, path.replace(/^\//, ""));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "index.html"), html, "utf8");
}

// ─── вътрешни връзки към ръководствата ───────────────────────────────────────
// ЗАЩО (одит, 16.08.2026): футърът с тези пет връзки беше добавен в React-а
// (#214), но снимката ТУК не е рендериран React — тя е ръчно поддържан HTML.
// Тоест връзките ги виждаше само обхождач, който ИЗПЪЛНЯВА JavaScript, а тази
// снимка съществува точно заради онези, които НЕ изпълняват (ClaudeBot,
// PerplexityBot, GPTBot, OAI-SearchBot — изброени в заглавието на файла).
// Поправката от #214 не стигаше до аудиторията, за която е писана.
//
// Етикетите идват от СЪЩИЯ обект, който храни футъра (`t.guides`), за да не
// станат две определения на едно нещо — точно дефектът, гонен цяла сесия.
const GUIDE_LINKS = [
  ["/guides/ticket-panel-setup", "panel"],
  ["/guides/best-discord-ticket-bot", "best"],
  ["/guides/gdpr-discord-bot", "gdpr"],
  ["/compare/ticket-tool-alternative", "vsTicketTool"],
  ["/compare/appy-alternative", "vsAppy"],
];

// Връзки към /features/* — същият масив, който храни общия футър (components/LandingParts.jsx).
// Заглавието е на езика на посетителя (t.guides.features), етикетите са
// английските имена на страниците (съдържанието им е на английски).
function featureLinks(heading) {
  const items = FEATURE_PAGES.map((p) => `<li><a href="${p.path}">${esc(p.nav)}</a></li>`).join("");
  return `<nav><h2>${esc(heading)}</h2><ul>${items}<li><a href="${FEATURES_HUB.path}">${esc(FEATURES_HUB.nav)}</a></li></ul></nav>`;
}

// Връзки към /docs/* — ръководствата за клиенти (src/data/docsPages.js). На всяка
// начална страница, за да стига обхождачът (и човек без JavaScript) до тях.
function docsLinks() {
  if (!DOCS_PAGES.length) return "";
  const items = DOCS_PAGES.map((p) => `<li><a href="${docsPath(p)}">${esc(p.nav)}</a></li>`).join("");
  return `<nav><h2><a href="${DOCS_HUB.path}">${esc(DOCS_HUB.h1)}</a></h2><ul>${items}</ul></nav>`;
}

// Кой стои зад продукта и как се свързваш (доверие — tools/seo/doverie.md). Footer-ът на SPA-то
// (LandingParts.jsx) се рисува в браузъра; обхождач без JavaScript вижда само тази снимка.
// Същите данни като видимия footer: имейл, правни страници, седалище.
function contactFooter() {
  return `<footer><p>Supreme Bot by Carbon Stealth VCC — ul. Samuil 3, 2670 Bobov dol, Bulgaria. Contact: <a href="mailto:info@carbonstealth.eu">info@carbonstealth.eu</a></p>
    <p>Supreme Bot is not affiliated with, endorsed or sponsored by Discord Inc.</p>
    <ul><li><a href="/terms">Terms of Service</a></li><li><a href="/privacy">Privacy Policy</a></li><li><a href="/cookies">Cookie Policy</a></li><li><a href="/dpa">Data Processing Agreement</a></li><li><a href="/accessibility">Accessibility</a></li></ul></footer>`;
}

function guideLinks(t) {
  if (!t.guides) return "";
  const items = GUIDE_LINKS
    .filter(([, key]) => t.guides[key])
    .map(([href, key]) => `<li><a href="${href}">${esc(t.guides[key])}</a></li>`)
    .join("");
  return items ? `<nav><h2>${esc(t.guides.heading)}</h2><ul>${items}</ul></nav>` : "";
}

// v52 — каналът-стръв за спам ботове: заглавие, обяснение и точките (без демото).
function baitSnapshot(locale) {
  const h = BAIT_COPY[locale];
  if (!h) return "";
  return `<section><h2>${esc(h.heading)}</h2><p>${esc(h.sub)}</p><ul>${h.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul></section>`;
}

// ─── content snapshot from a landing translation object ──────────────────────
function landingSnapshot(t) {
  // Героят и заглавията — от одобрената концепция (същите като на живата страница).
  const c = LANDING_CONCEPT[t.locale] || LANDING_CONCEPT.en;
  const bots = c.bots.map(([n, d]) => `<li><h3>${esc(n)}</h3><p>${esc(d)}</p></li>`).join("");
  const features = t.features.map(
    (f) => `<li><h3>${esc(f.title)}</h3><p>${esc(f.desc)}</p></li>`
  ).join("");
  const eu = t.euBullets.map((b) => `<li>${esc(b)}</li>`).join("");
  const faq = t.faq.map(
    (f) => `<div><h3>${esc(f.q)}</h3><p>${esc(f.a)}</p></div>`
  ).join("");
  const tier = (x) =>
    `<div><h3>${esc(x.name)} — ${esc(x.price)}${esc(x.per || "")}</h3><ul>${
      x.bullets.map((b) => `<li>${esc(b)}</li>`).join("")
    }</ul></div>`;
  // Free-vs-Premium comparison as a real <table> so non-JS AEO crawlers can quote it.
  const compare = t.compare
    ? `<section><h2>${esc(t.compare.heading)}</h2><table><thead><tr><th>${esc(t.compare.colCap)}</th><th>${esc(t.compare.colFree)}</th><th>${esc(t.compare.colPremium)}</th></tr></thead><tbody>${
        t.compare.rows.map(([c, f, p]) => `<tr><td>${esc(c)}</td><td>${esc(f)}</td><td>${esc(p)}</td></tr>`).join("")
      }</tbody></table></section>`
    : "";
  return `<div class="prerender-content" style="max-width:72rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif">
    <p>${esc(c.eyebrow)}</p>
    <h1>${esc(c.h1.join(" "))}</h1>
    <p>${esc(c.sub)}</p>
    <section><h2>${esc(c.botsTitle)}</h2><p>${esc(c.botsSub)}</p><ul>${bots}</ul></section>
    <section><h2>${esc(c.featuresTitle)}</h2><p>${esc(c.featuresSub)}</p><ul>${features}</ul></section>
    ${t.game ? `<section><h2>${esc(t.game.heading)}</h2><p>${esc(t.game.sub)}</p><ul>${t.game.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul></section>` : ""}
    ${baitSnapshot(t.locale)}
    <section><h2>${esc(t.euHeading)}</h2><ul>${eu}</ul></section>
    ${compare}
    <section><h2>${esc(c.faqTitle)}</h2>${faq}</section>
    <section><h2>${esc(c.plansTitle)}</h2>${tier(t.tiers.free)}${tier(t.tiers.premium)}${tier(t.tiers.whitelabel)}${
      t.priceNote ? `<p>${esc(t.priceNote)}</p>` : ""
    }</section>
    ${guideLinks(t)}
    ${featureLinks(t.guides?.features || "Features")}
    ${docsLinks()}
    ${contactFooter()}
  </div>`;
}

function landingJsonLd(locale, t) {
  const path = landingPath(locale);
  // Same object LandingLocalized.jsx passes to <Seo jsonLd> → Seo replaces it, no copy.
  return routeJsonLd({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${SITE}${path}#webpage`,
        url: `${SITE}${path}`,
        name: t.title,
        description: t.description,
        inLanguage: locale,
        isPartOf: { "@id": `${SITE}/#website` },
        about: { "@id": `${SITE}/#software` },
      },
      {
        "@type": "FAQPage",
        "@id": `${SITE}${path}#faq`,
        inLanguage: locale,
        mainEntity: t.faq.map(({ q, a }) => ({
          "@type": "Question",
          name: q,
          acceptedAnswer: { "@type": "Answer", text: a },
        })),
      },
    ],
  });
}

// ─── main ─────────────────────────────────────────────────────────────────
const template = readFileSync(join(DIST, "index.html"), "utf8");
let count = 0;

// 1) Localized landing routes (/bg …/pl) — full snapshot + per-locale head.
for (const [locale, t] of Object.entries(LANDING_TRANSLATIONS)) {
  if (locale === "en") continue; // root handled below
  let html = withHead(template, {
    title: t.title, description: t.description, path: landingPath(locale), lang: locale,
    graph: LANDING_NODES,
  });
  html = injectHead(html, `  ${hreflangCluster()}\n  ${landingJsonLd(locale, t)}`);
  html = injectRoot(html, landingSnapshot(t));
  writeRoute(landingPath(locale), html);
  count++;
}

// 2) English root "/" — keep its full @graph, add hreflang + crawlable snapshot.
//    FAQ: ONE list (src/data/landingFaqEn.js) feeds the visible React section
//    (Login.jsx), this snapshot AND the FAQPage JSON-LD — so the structured
//    data always equals what Google sees rendered. The FAQPage lives only here.
{
  const faqHtml = EN_LANDING_FAQ.map(
    ({ q, a }) => `<div><h3>${esc(q)}</h3><p>${esc(a)}</p></div>`
  ).join("");
  const rootFaq = {
    "@type": "FAQPage",
    "@id": `${SITE}/#faq`,
    inLanguage: "en",
    mainEntity: EN_LANDING_FAQ.map(({ q, a }) => ({
      "@type": "Question",
      name: q,
      acceptedAnswer: { "@type": "Answer", text: a },
    })),
  };
  // English answer-content for the x-default root. Kept at parity with the
  // localized snapshots (features + pricing + FAQ) so the most-important page
  // is not the thinnest for AEO crawlers. Features mirror the SoftwareApplication
  // featureList; pricing mirrors the enforced tiers (premium.js) and EUR offers.
  const EN_FEATURES = [
    ["Ticket system", "Unlimited tickets with button panels, claim, escalation, rename, two-step close and full HTML transcripts that survive channel deletion."],
    ["Forms & applications", "Multi-step questionnaires with validation, logic branching and an approve/deny review workflow — a full Appy.bot replacement."],
    ["Verification & anti-bot", "One-click button or math captcha, account-age requirements and brute-force protection."],
    ["Bait channel for spam bots", "A channel spam bots can't resist: whoever writes there is kicked (soft-ban, deletes their last hour of messages), banned or timed out for 24 hours. Owner and staff exempt; message text is never read. Free."],
    ["Polls & giveaways", "Live polls (up to 9 options) and giveaways with role requirements, scheduled end and re-roll."],
    ["Automation", "Sticky messages and one-off or recurring (daily/weekly/monthly) scheduled messages."],
    ["Support desk", "Knowledge-base suggestions in new tickets, canned replies with /tag and SLA alerts; every reply comes from your staff."],
    ["Webhooks & API", "HMAC-signed webhook events and a public REST API with scoped bearer keys."],
    ["White-label bot", "White-label servers run their own branded bot from their own Discord bot application; its token is encrypted with AES-256-GCM."],
  ];
  const featuresHtml = EN_FEATURES.map(([t, d]) => `<li><h3>${esc(t)}</h3><p>${esc(d)}</p></li>`).join("");
  const pricingHtml = `<div><h3>Free — €0</h3><ul><li>1 ticket panel</li><li>2 application forms (up to 5 questions each)</li><li>1 verification panel</li><li>Persistent transcripts (30-day retention)</li></ul></div>`
    + `<div><h3>Premium — €4.99 / server / month</h3><ul><li>Up to 50 panels, 50 forms, 50 questions each</li><li>Round-robin assignment and SLA alerts</li><li>Webhooks (HMAC), public REST API, advanced analytics, unlimited retention</li></ul></div>`
    + `<div><h3>White-label — €9.99 / server / month</h3><ul><li>Everything in Premium</li><li>White-label custom bot — connect your own Discord bot application (bot token from the Discord Developer Portal)</li><li>Runs under your own brand (name & avatar)</li></ul></div>`
    + `<p>Prices are indicative, in EUR · per server, monthly · Discord shows the final price with VAT before you pay · sold and billed through the Discord store (Discord is the seller of record) · subscriptions renew automatically until cancelled.</p>`;
  // Free-vs-Premium comparison — the most AI-citable, answer-first content.
  // Rendered as a real <table> so non-JS AEO crawlers (ClaudeBot/GPTBot/Perplexity)
  // can quote it; the SPA replaces it on mount. Mirrors the visible CompareRow table.
  const compareRows = [
    ["Ticket panels", "1", "50"],
    ["Application forms", "2 (5 questions each)", "50 (50 questions each)"],
    ["Form logic", "—", "Conditional branching + regex validation"],
    ["Verification", "Button", "Button + math captcha + account-age gates"],
    ["Ticket workflow", "Basic", "Claim · escalate · rename · round-robin"],
    ["White-label bot", "—", "Separate tier (White-label)"],
    ["Webhooks", "—", "20 HMAC-signed integrations"],
    ["Transcript retention", "30 days", "Unlimited"],
    ["Price", "€0 forever", "€4.99/mo · billed through Discord"],
  ];
  const compareHtml = `<table><thead><tr><th>Capability</th><th>Free</th><th>Premium</th></tr></thead><tbody>${
    compareRows.map(([c, f, p]) => `<tr><td>${esc(c)}</td><td>${esc(f)}</td><td>${esc(p)}</td></tr>`).join("")
  }</tbody></table>`;
  const upsellPassage = "Free gets you running; Premium gets you scaling. The Free tier gives one ticket panel, two application forms and 30-day transcript retention — enough to run real support today at no cost. Premium (€4.99 per server per month, sold as a monthly subscription in the Discord store) raises the limits to 50 panels, 50 forms and 50 questions each, and unlocks round-robin assignment, conditional form logic, 20 webhook integrations, a public REST API, advanced analytics and unlimited transcript retention. The White-label tier (€9.99/month) adds a custom bot that runs under your own brand. Billing is per server and handled by Discord, so a small community can stay on Free while your main server runs Premium; cancel anytime in Discord; panels, forms and settings are kept, while transcripts of tickets closed more than 30 days ago are deleted once the server is back on Free.";
  const rootSnapshot = `<div class="prerender-content" style="max-width:72rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif">
    <p>${esc(LANDING_CONCEPT.en.eyebrow)}</p>
    <h1>${esc(LANDING_CONCEPT.en.h1.join(" "))}</h1>
    <p>${esc(LANDING_CONCEPT.en.sub)} Supreme Bot is a Discord ticket bot and all-in-one platform: tickets, applications, verification, giveaways, scheduled messages and webhooks. Multi-tenant Discord bot management by Carbon Stealth VCC — EU-hosted (Germany), GDPR-native.</p>
    <section><h2>${esc(LANDING_CONCEPT.en.botsTitle)}</h2><p>${esc(LANDING_CONCEPT.en.botsSub)}</p><ul>${LANDING_CONCEPT.en.bots.map(([n, d]) => `<li><h3>${esc(n)}</h3><p>${esc(d)}</p></li>`).join("")}</ul></section>
    <section><h2>Free vs Premium</h2><p>${upsellPassage}</p>${compareHtml}</section>
    <section><h2>Everything, integrated</h2><ul>${featuresHtml}</ul></section>
    <section><h2>Simple pricing, per server</h2>${pricingHtml}</section>
    <section><h2>Frequently asked questions</h2>${faqHtml}</section>
    ${guideLinks({
      guides: {
        heading: "Guides & comparisons",
        panel: "Ticket panel & button setup",
        best: "Choosing a Discord ticket bot",
        gdpr: "GDPR for Discord bots",
        vsTicketTool: "Supreme Bot vs Ticket Tool",
        vsAppy: "Supreme Bot vs Appy",
      },
    })}
    ${featureLinks("Features")}
    ${docsLinks()}
    ${contactFooter()}
  </div>`;
  let html = withSiteGraph(template, null, [rootFaq]);
  html = injectHead(html, `  ${hreflangCluster()}`);
  html = injectRoot(html, rootSnapshot);
  writeRoute("/", html);
  count++;
}

// 3) Public commands reference — full catalog as a crawlable snapshot (the
//    AEO content for this route; mirrors PublicCommandsPage.jsx exactly so
//    the snapshot and the live SPA never drift).
{
  const totalCommands = COMMAND_CATALOG.reduce((n, cat) => n + (cat.commands || []).length, 0);
  const totalCategories = COMMAND_CATALOG.length;
  const title = "Supreme Bot Commands — Full Reference";
  const description = `Every Supreme Bot slash command and dashboard feature: ${totalCommands} commands across ${totalCategories} categories — tickets, forms, verification, polls, giveaways, automation, and more.`;
  const PREMIUM_MARK = /\s*\(Premium\)\s*$/;
  const stripPremium = (label) => label.replace(PREMIUM_MARK, "");
  const isPremium = (label) => PREMIUM_MARK.test(label);
  const catHtml = COMMAND_CATALOG.map((cat) => {
    const cmds = (cat.commands || []).map((cmd) => `<li><code>${esc(stripPremium(cmd.name))}</code>${
      isPremium(cmd.name) ? " (Premium)" : ""
    } — <span>${esc(cmd.signature || "")}</span><p>${esc(cmd.description)}</p></li>`).join("");
    const dashOnly = (cat.dashboardOnly || []).map((f) => `<li><strong>${esc(stripPremium(f.feature))}</strong>${
      isPremium(f.feature) ? " (Premium)" : ""
    } — dashboard-only<p>${esc(f.description)}</p></li>`).join("");
    return `<section><h2>${esc(cat.icon)} ${esc(cat.category)}</h2><p>${esc(cat.description)}</p><ul>${cmds}${dashOnly}</ul></section>`;
  }).join("");
  const snapshot = `<div class="prerender-content" style="max-width:72rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif">
    <h1>${esc(title)}</h1>
    <p>Supreme Bot has ${totalCommands} slash commands across ${totalCategories} categories — tickets, panels, forms &amp; applications, verification, polls, giveaways, scheduled &amp; sticky messages, integrations, and server administration. Most features are also reachable from the web dashboard; this page is the full reference (the same list <code>/help</code> shows in Discord).</p>
    ${catHtml}
  </div>`;
  let html = withHead(template, { title, description, path: "/commands", lang: "en" });
  html = injectRoot(html, snapshot);
  writeRoute("/commands", html);
  count++;
}

// 4) Growth Level-2 content pages (docs/PRODUCT_ROADMAP.md) — /compare and
//    /guides. Answer-first paragraph + the comparison table as a real <table>
//    (the AEO meat: non-JS crawlers can quote cells directly), FAQ as
//    Q/A pairs. Data comes from src/data/growthContent.js — the SAME object
//    the live React pages render — so the snapshot can never drift from the
//    live page's numbers.
function compareSnapshot(d) {
  const rows = d.rows.map(
    ([cap, supreme, competitor]) => `<tr><td>${esc(cap)}</td><td>${esc(supreme)}</td><td>${esc(competitor)}</td></tr>`
  ).join("");
  const faq = d.faq.map((f) => `<div><h3>${esc(f.q)}</h3><p>${esc(f.a)}</p></div>`).join("");
  const sources = d.sourceUrls.map((u) => `<a href="${esc(u)}">${esc(u)}</a>`).join(", ");
  return `<div class="prerender-content" style="max-width:72rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif">
    <h1>Supreme Bot vs ${esc(d.competitor)}</h1>
    <p>${esc(d.answer)}</p>
    <p><small>Checked ${esc(CHECKED_DATE)} against ${sources}. Prices as published by each vendor, not converted.</small></p>
    <section><h2>Feature &amp; pricing comparison</h2><table><thead><tr><th>Capability</th><th>Supreme Bot</th><th>${esc(d.competitor)}</th></tr></thead><tbody>${rows}</tbody></table></section>
    <section><h2>Frequently asked questions</h2>${faq}</section>
  </div>`;
}

for (const d of [TICKET_TOOL_COMPARE, APPY_COMPARE]) {
  const keywords = d === TICKET_TOOL_COMPARE
    ? ["discord ticket bot", "ticket tool alternative", "best discord ticket bot", "supreme bot", "discord bot comparison", "carbon stealth"]
    : ["discord application bot", "appy bot alternative", "discord ticket bot", "supreme bot", "discord bot comparison", "carbon stealth"];
  let html = withHead(template, { title: d.title, description: d.description, path: d.path, lang: "en", keywords });
  html = injectRoot(html, compareSnapshot(d));
  writeRoute(d.path, html);
  count++;
}

{
  const d = BEST_TICKET_BOT_GUIDE;
  const criteria = d.criteria.map(
    (c) => `<div><h3>${esc(c.title)}</h3><p>${esc(c.body)}</p><p><strong>How Supreme Bot covers this:</strong> ${esc(c.supreme)}</p></div>`
  ).join("");
  const snapshot = `<div class="prerender-content" style="max-width:72rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif">
    <h1>How to choose the best Discord ticket bot</h1>
    <p>${esc(d.answer)}</p>
    ${criteria}
    <section><h2>Other bots worth evaluating</h2><p>${esc(d.mentions)}</p></section>
  </div>`;
  let html = withHead(template, {
    title: d.title, description: d.description, path: d.path, lang: "en",
    keywords: ["best discord ticket bot", "discord ticket bot", "how to choose a discord bot", "supreme bot", "discord support tool", "carbon stealth"],
  });
  html = injectRoot(html, snapshot);
  writeRoute(d.path, html);
  count++;
}

{
  const d = GDPR_GUIDE;
  const sections = d.sections.map((s) => `<div><h3>${esc(s.title)}</h3><p>${esc(s.body)}</p></div>`).join("");
  const snapshot = `<div class="prerender-content" style="max-width:72rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif">
    <h1>GDPR &amp; EU hosting for Discord communities</h1>
    <p>${esc(d.answer)}</p>
    ${sections}
    <p><small>${esc(d.disclaimer)}</small></p>
  </div>`;
  let html = withHead(template, {
    title: d.title, description: d.description, path: d.path, lang: "en",
    keywords: ["gdpr discord bot", "eu hosted discord bot", "discord data residency", "supreme bot", "discord dpa", "carbon stealth"],
  });
  html = injectRoot(html, snapshot);
  writeRoute(d.path, html);
  count++;
}

{
  const d = PANEL_SETUP_GUIDE;
  const optRows = (rows) => rows.map(
    (r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.body)}</td><td>${esc(r.values)}</td></tr>`
  ).join("");
  const layouts = d.layoutModes.map((m) => `<div><h3>${esc(m.name)}</h3><p>${esc(m.body)}</p></div>`).join("");
  const limits = d.limits.map(([c, v]) => `<tr><td>${esc(c)}</td><td>${esc(v)}</td></tr>`).join("");
  const snapshot = `<div class="prerender-content" style="max-width:72rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif">
    <h1>Ticket panel &amp; button setup</h1>
    <p>${esc(d.answer)}</p>
    <section><h2>The panel message</h2><table><thead><tr><th>Option</th><th>What it does</th><th>Values</th></tr></thead><tbody>${optRows(d.panelOptions)}</tbody></table></section>
    <section><h2>Layouts</h2>${layouts}</section>
    <section><h2>Button options</h2><table><thead><tr><th>Option</th><th>What it does</th><th>Values</th></tr></thead><tbody>${optRows(d.buttonOptions)}</tbody></table></section>
    <section><h2>Close, claim &amp; the other actions are automatic</h2><p>${esc(d.inTicketButtons)}</p></section>
    <section><h2>Limits</h2><table><tbody>${limits}</tbody></table></section>
  </div>`;
  let html = withHead(template, {
    title: d.title, description: d.description, path: d.path, lang: "en",
    keywords: ["discord ticket panel", "ticket panel setup", "discord ticket bot buttons", "supreme bot", "discord support tool", "carbon stealth"],
  });
  html = injectRoot(html, snapshot);
  writeRoute(d.path, html);
  count++;
}

// 4б) /features + /features/* — по една страница за функция, която хората
//     търсят като отделен бот. Данни: src/data/featurePages.js (СЪЩИЯТ обект,
//     който рендерира FeaturePage.jsx). Снимката е пълна: отговор отпред, стъпки
//     като <ol>, Free/Premium като <table>, FAQ като H3/P, свързани връзки —
//     обхождач без JavaScript получава всичко цитируемо; JSON-LD (WebPage +
//     BreadcrumbList + FAQPage) влиза в <head>.
function featureSnapshot(p) {
  const steps = p.steps.map((s) => `<li><strong>${esc(s.title)}.</strong> ${esc(s.body)}</li>`).join("");
  const tiers = p.tiers.map(([c, f, pr]) => `<tr><td>${esc(c)}</td><td>${esc(f)}</td><td>${esc(pr)}</td></tr>`).join("");
  const faq = p.faq.map((f) => `<div><h3>${esc(f.q)}</h3><p>${esc(f.a)}</p></div>`).join("");
  const related = p.related.map((r) => `<li><a href="${r}">${esc(r)}</a></li>`).join("");
  return `<div class="prerender-content" style="max-width:72rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif">
    <nav><a href="/">Supreme Bot</a> / <a href="${FEATURES_HUB.path}">Features</a> / ${esc(p.nav)}</nav>
    <h1>${esc(p.h1)}</h1>
    <p>${esc(p.answer)}</p>
    <section><h2>How it works</h2><ol>${steps}</ol></section>
    <section><h2>Free vs Premium</h2><table><thead><tr><th>Capability</th><th>Free</th><th>Premium</th></tr></thead><tbody>${tiers}</tbody></table></section>
    <section><h2>Frequently asked questions</h2>${faq}</section>
    <section><h2>Related</h2><ul>${related}</ul></section>
  </div>`;
}

{
  const hubItems = FEATURE_PAGES.map(
    (p) => `<li><h2><a href="${p.path}">${esc(p.h1)}</a></h2><p>${esc(p.description)}</p></li>`
  ).join("");
  const hubSnapshot = `<div class="prerender-content" style="max-width:72rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif">
    <h1>${esc(FEATURES_HUB.h1)}</h1>
    <p>${esc(FEATURES_HUB.answer)}</p>
    <ul>${hubItems}</ul>
  </div>`;
  let html = withHead(template, { title: FEATURES_HUB.title, description: FEATURES_HUB.description, path: FEATURES_HUB.path, lang: "en", keywords: FEATURES_HUB.keywords });
  html = injectHead(html, `  ${routeJsonLd(hubJsonLd())}`);
  html = injectRoot(html, hubSnapshot);
  writeRoute(FEATURES_HUB.path, html);
  count++;
  for (const p of FEATURE_PAGES) {
    let page = withHead(template, { title: p.title, description: p.description, path: p.path, lang: "en", keywords: p.keywords });
    page = injectHead(page, `  ${routeJsonLd(featureJsonLd(p))}`);
    page = injectRoot(page, featureSnapshot(p));
    writeRoute(p.path, page);
    count++;
  }
}

// 4в) /docs + /docs/* — ръководствата за клиенти. Данни: src/data/docsPages.js
//     (СЪЩИЯТ обект, който рендерира DocsPage.jsx). Снимката е пълна — заглавия,
//     абзаци, стъпки като <ol>, таблици, код, въпроси — и носи JSON-LD
//     (TechArticle + BreadcrumbList + FAQPage).
const inlineHtml = (text) => parseInline(text).map((t) => (
  t.type === "code" ? `<code>${esc(t.value)}</code>`
    : t.type === "link" ? `<a href="${esc(t.href)}">${esc(t.value)}</a>`
      : esc(t.value)
)).join("");

function docsSectionHtml(sec) {
  const body = (sec.body || []).map((p) => `<p>${inlineHtml(p)}</p>`).join("");
  const steps = sec.steps?.length ? `<ol>${sec.steps.map((x) => `<li>${inlineHtml(x)}</li>`).join("")}</ol>` : "";
  const list = sec.list?.length ? `<ul>${sec.list.map((x) => `<li>${inlineHtml(x)}</li>`).join("")}</ul>` : "";
  const table = sec.table
    ? `<table><thead><tr>${sec.table.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${sec.table.rows.map((r) => `<tr>${r.map((c) => `<td>${inlineHtml(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`
    : "";
  const code = sec.code ? `<pre><code>${esc(sec.code)}</code></pre>` : "";
  const note = sec.note ? `<p><strong>Note:</strong> ${inlineHtml(sec.note)}</p>` : "";
  return `<section id="${esc(sec.id)}"><h2>${esc(sec.heading)}</h2>${body}${steps}${list}${table}${code}${note}</section>`;
}

function docsSnapshot(p) {
  const requires = p.requires?.length ? `<section><h2>Before you start</h2><ul>${p.requires.map((r) => `<li>${inlineHtml(r)}</li>`).join("")}</ul></section>` : "";
  const faq = p.faq?.length ? `<section id="faq"><h2>Questions people ask</h2>${p.faq.map((f) => `<div><h3>${esc(f.q)}</h3><p>${inlineHtml(f.a)}</p></div>`).join("")}</section>` : "";
  const related = p.related?.length ? `<section><h2>Keep going</h2><ul>${p.related.map((r) => `<li><a href="${esc(r)}">${esc(r)}</a></li>`).join("")}</ul></section>` : "";
  return `<div class="prerender-content" style="max-width:48rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif">
    <nav><a href="/">Supreme Bot</a> / <a href="${DOCS_HUB.path}">Documentation</a> / ${esc(DOCS_KINDS[p.kind].label)}</nav>
    <h1>${esc(p.title)}</h1>
    <p>${inlineHtml(p.answer)}</p>
    ${requires}
    ${p.sections.map(docsSectionHtml).join("")}
    ${faq}
    ${related}
    <p>Checked against the bot on ${esc(p.updated)}.</p>
  </div>`;
}

if (DOCS_PAGES.length) {
  const groups = groupByKind(DOCS_PAGES).map((g) => `<section><h2>${esc(g.plural)}</h2><ul>${g.pages.map(
    (p) => `<li><h3><a href="${docsPath(p)}">${esc(p.nav)}</a></h3><p>${esc(p.description)}</p></li>`
  ).join("")}</ul></section>`).join("");
  const hubSnapshot = `<div class="prerender-content" style="max-width:72rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif">
    <h1>${esc(DOCS_HUB.h1)}</h1>
    <p>${esc(DOCS_HUB.answer)}</p>
    ${groups}
  </div>`;
  let html = withHead(template, { title: DOCS_HUB.title, description: DOCS_HUB.description, path: DOCS_HUB.path, lang: "en", keywords: DOCS_HUB.keywords });
  html = injectHead(html, `  ${jsonLd(docsHubJsonLd(DOCS_PAGES))}`);
  html = injectRoot(html, hubSnapshot);
  writeRoute(DOCS_HUB.path, html);
  count++;
  for (const p of DOCS_PAGES) {
    let page = withHead(template, { title: `${p.title} | Supreme Bot`, description: p.description, path: docsPath(p), lang: "en", keywords: p.keywords });
    page = injectHead(page, `  ${jsonLd(docsJsonLd(p))}`);
    page = injectRoot(page, docsSnapshot(p));
    writeRoute(docsPath(p), page);
    count++;
  }
}

// 5) Legal / status routes — correct per-route head + a minimal heading so
//    crawlers don't index them all under the homepage title.
const STATIC_ROUTES = {
  "/status":        ["Service Status — Supreme Bot", "Real-time service status for Supreme Bot: uptime and component health for the database, Discord bot, API and web dashboard."],
  "/terms":         ["Terms of Service — Supreme Bot", "Terms of Service for Supreme Bot by Carbon Stealth VCC."],
  "/privacy":       ["Privacy Policy — Supreme Bot", "Privacy Policy for Supreme Bot: what data we process, legal bases, retention and your GDPR rights."],
  "/cookies":       ["Cookie Policy — Supreme Bot", "Cookie Policy for Supreme Bot: a single strictly-necessary session cookie and a consent record, no advertising or tracking."],
  "/eula":          ["End User License Agreement — Supreme Bot", "End User License Agreement (EULA) for Supreme Bot by Carbon Stealth VCC."],
  "/accessibility": ["Accessibility Statement — Supreme Bot", "Accessibility Statement for Supreme Bot: our WCAG 2.1 AA / EN 301 549 commitment and how to report issues."],
};
for (const [path, [title, description]] of Object.entries(STATIC_ROUTES)) {
  let html = withHead(template, { title, description, path, lang: "en" });
  html = injectRoot(html, `<div class="prerender-content" style="max-width:48rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif"><h1>${esc(title)}</h1><p>${esc(description)}</p></div>`);
  writeRoute(path, html);
  count++;
}

// 5a) /dpa — договорът е в снимката целият (3.25.1, ТС5.2): Terms и EULA сочат към него, затова
//     текстът се чете и без JavaScript. Договорът носи собственото си <h1>.
const DPA_ROUTES = { "/dpa": DPA_HEAD };
for (const [path, head] of Object.entries(DPA_ROUTES)) {
  const [heading, body] = legalToHtml(DPA_MD).split(/(?<=<\/h1>)/);
  const html = injectRoot(withHead(template, { ...head, lang: "en" }),
    `<div class="prerender-content" style="max-width:48rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif">
      <h1>${heading.replace(/<\/?h1>/g, "")}</h1>
      ${body}
    </div>`);
  writeRoute(path, html);
  count++;
}

// 6) dist/404.html — served by nginx (`error_page 404 /404.html`) WITH status
//    404 for every path that has no file and is not an app route. Google treats
//    200 + the homepage on a junk URL as a „Soft 404“ and wastes crawl budget on
//    it. The page is a helpful dead end: noindex, no canonical (it is not a copy
//    of „/“), no structured data, links to the main sections. The SPA still
//    boots on it and React Router renders NotFoundPage (same content).
{
  let html = withSiteGraph(template, []);
  html = replaceOnce(html, /<title>[\s\S]*?<\/title>/, "<title>Page Not Found — Supreme Bot</title>", "404 title");
  const desc = "The page you are looking for does not exist. Find Supreme Bot features, commands, guides and service status from here.";
  for (const [re, label] of [
    [/(<meta name="description" content=")[\s\S]*?("\s*\/>)/, "404 description"],
    [/(<meta property="og:description" content=")[\s\S]*?("\s*\/>)/, "404 og:description"],
    [/(<meta name="twitter:description" content=")[\s\S]*?("\s*\/>)/, "404 twitter:description"],
  ]) html = replaceOnce(html, re, `$1${esc(desc)}$2`, label);
  html = replaceOnce(html, /(<meta name="robots" content=")[^"]*(")/, "$1noindex, follow$2", "404 robots");
  html = replaceOnce(html, /(<meta name="googlebot" content=")[^"]*(")/, "$1noindex, follow$2", "404 googlebot");
  html = replaceOnce(html, /\s*<link rel="canonical" href="[^"]*" \/>/, "", "404 canonical");
  html = replaceOnce(html, /\s*<meta property="og:url" content="[^"]*" \/>/, "", "404 og:url");
  const links = [
    ["/", "Home"], [FEATURES_HUB.path, "Features"], ["/commands", "Commands"],
    ["/guides/ticket-panel-setup", "Ticket panel setup guide"], ["/status", "Service status"],
    ["/terms", "Terms"], ["/privacy", "Privacy"],
  ].map(([href, label]) => `<li><a href="${href}">${esc(label)}</a></li>`).join("");
  html = injectRoot(html, `<div class="prerender-content" style="max-width:48rem;margin:0 auto;padding:2rem;color:#c9c9c9;font-family:system-ui,sans-serif"><h1>Page not found</h1><p>The page you're looking for doesn't exist or has been moved. Try one of these instead:</p><nav aria-label="Navigation"><ul>${links}</ul></nav></div>`);
  writeFileSync(join(DIST, "404.html"), html, "utf8");
  count++;
}

console.log(`[prerender] ✅ wrote ${count} static route(s) under dist/`);

// ─── gates: the build checks its own output (fails loudly, like replaceOnce) ──
// nginx now answers 404 for any path without a file (except the /dashboard app
// shell), so a public page that is routed in React or listed in the sitemap but
// NOT prerendered would silently turn into a 404 for users and for Google.
{
  const problems = [];
  const fileFor = (path) => (path === "/" ? join(DIST, "index.html") : join(DIST, path.replace(/^\//, ""), "index.html"));
  // Kept in sync with nginx.conf: the only routes served by the SPA shell
  // without a prerendered file (auth-gated, Disallowed in robots.txt).
  const SPA_ONLY = /^\/dashboard(?:\/|$)/;

  // a) every <loc> in the sitemap → a prerendered page whose canonical is itself
  const sitemap = readFileSync(join(DIST, "sitemap.xml"), "utf8");
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  if (locs.length === 0) problems.push("sitemap.xml has no <loc>");
  for (const loc of locs) {
    const path = loc.slice(SITE.length) || "/";
    const f = fileFor(path);
    if (!loc.startsWith(SITE)) { problems.push(`sitemap: foreign URL ${loc}`); continue; }
    if (!existsSync(f)) { problems.push(`sitemap: ${path} has no prerendered file → would be 404`); continue; }
    const page = readFileSync(f, "utf8");
    if (!page.includes(`<link rel="canonical" href="${loc}"`)) problems.push(`sitemap: ${path} canonical is not itself`);
    if (/<meta name="robots" content="[^"]*noindex/.test(page)) problems.push(`sitemap: ${path} is noindex`);
  }

  // b) every absolute public route in App.jsx → a prerendered file
  const app = readFileSync(join(__dirname, "..", "src", "App.jsx"), "utf8");
  for (const [, path] of app.matchAll(/<Route\s+path="(\/[^"]*)"/g)) {
    if (SPA_ONLY.test(path)) continue;
    // Параметричните маршрути, чиито стойности се пререндерират една по една (FEATURE_PAGES, DOCS_PAGES).
    const paths =
      path === "/features/:slug" ? FEATURE_PAGES.map((p) => p.path)
      : path === "/docs/:slug" ? DOCS_PAGES.map((p) => docsPath(p))
      : [path];
    for (const p of paths) {
      if (p.includes(":")) { problems.push(`App.jsx: parametric route ${p} — prerender each value or add it to SPA_ONLY + nginx.conf`); continue; }
      if (!existsSync(fileFor(p))) problems.push(`App.jsx: public route ${p} has no prerendered file → would be 404`);
    }
  }

  // c) every page we wrote: exactly one <h1>, valid JSON-LD, ≤1 FAQPage, no LocalBusiness
  const LOCAL_BUSINESS = new Set(["LocalBusiness", "ProfessionalService", "Store", "Restaurant"]);
  const pages = [...new Set([...locs.map((l) => fileFor(l.slice(SITE.length) || "/")), join(DIST, "404.html")])];
  for (const f of pages) {
    if (!existsSync(f)) continue; // already reported above
    const page = readFileSync(f, "utf8");
    const rel = f.slice(DIST.length) || "/";
    const h1 = (page.match(/<h1[\s>]/gi) || []).length;
    if (h1 !== 1) problems.push(`${rel}: ${h1} <h1> elements (exactly 1 required)`);
    const types = [];
    const walk = (n) => {
      if (Array.isArray(n)) return n.forEach(walk);
      if (n && typeof n === "object") {
        for (const t of [].concat(n["@type"] || [])) types.push(t);
        Object.values(n).forEach(walk);
      }
    };
    for (const [, raw] of page.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
      try { walk(JSON.parse(raw)); } catch (e) { problems.push(`${rel}: JSON-LD does not parse (${e.message})`); }
    }
    const faq = types.filter((t) => t === "FAQPage").length;
    if (faq > 1) problems.push(`${rel}: ${faq} FAQPage blocks (max 1)`);
    const lb = types.filter((t) => LOCAL_BUSINESS.has(t));
    if (lb.length) problems.push(`${rel}: LocalBusiness-type structured data (${lb.join(", ")}) on an online SaaS`);
  }
  const nf = readFileSync(join(DIST, "404.html"), "utf8");
  if (!/<meta name="robots" content="noindex/.test(nf)) problems.push("404.html is not noindex");
  if (/rel="canonical"/.test(nf)) problems.push("404.html declares a canonical");

  if (problems.length) {
    console.error(`[prerender] ❌ ${problems.length} problem(s):\n  • ${problems.join("\n  • ")}`);
    process.exit(1);
  }
  console.log(`[prerender] ✅ gates: ${locs.length} sitemap URL(s) prerendered, 1×<h1> and clean JSON-LD on ${pages.length} page(s), 404.html noindex`);
}
