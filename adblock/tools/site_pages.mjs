#!/usr/bin/env node
// site_pages.mjs — страниците на сайта по намерение (6.2.0): разрешенията, Shorts/Фокус, pop-up, опасни сайтове,
// тракери, Manifest V3, Twitch и сравненията. Съдържанието е в tools/site-pages/pages.mjs; тук е общият вид
// (глава, JSON-LD, навигация, footer), за да са еднакви и да минават tests/site.test.mjs.
//
//   node tools/site_pages.mjs           # пише server/<slug>.html
//   node tools/site_pages.mjs --check   # нищо не пише; пада, ако страница е остаряла (в site.test.mjs)
//
// Не редактирай server/<slug>.html на ръка: промяната отива в pages.mjs и се генерира.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PAGES } from "./site-pages/pages.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = "https://adblock.carbonstealth.eu";
const LISTING = "https://chromewebstore.google.com/detail/chbjbiabkgocfbbfhednpbhfeipjcclk";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// visible HTML → plain text for JSON-LD (FAQ answers must equal the visible text)
const plain = (h) => String(h).replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
const store = (medium) => `${LISTING}?utm_source=site&amp;utm_medium=${medium}`;
const NAV = [["/youtube-ad-blocker", "YouTube"], ["/block-trackers", "Trackers"], ["/compare", "Compare"], ["/#features", "Features"], ["/support", "Support"], ["/privacy", "Privacy"]];

const CSS = `  *{margin:0;padding:0;box-sizing:border-box}
  :root{color-scheme:dark;
    --bg:#030303; --bg2:#08090b; --panel:#0b0c0f; --line:#16181d; --line2:#22252c;
    --cyan:#00e5ff; --cyan-deep:#00b8d4; --cream:#f5f5f0; --body:#d9d9d2; --muted:#a3a39c; --muted2:#8f8f87; --amber:#e6bd4a; --green:#00ff88;
    --font:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Inter",Helvetica,Arial,sans-serif;
    --mono:ui-monospace,"SFMono-Regular","JetBrains Mono",Menlo,Consolas,"Liberation Mono",monospace}
  body{font-family:var(--font);background:var(--bg);color:var(--cream);line-height:1.6;-webkit-font-smoothing:antialiased;overflow-x:hidden}
  .field{position:fixed;inset:0;z-index:0;pointer-events:none;background:
    radial-gradient(1100px 620px at 82% -12%,rgba(0,229,255,.12),transparent 60%),
    radial-gradient(800px 520px at 6% 112%,rgba(0,255,136,.05),transparent 60%),var(--bg)}
  a{color:var(--cyan);text-underline-offset:3px}
  :focus-visible{outline:2px solid var(--cyan);outline-offset:3px;border-radius:6px}
  .skip{position:absolute;left:12px;top:-60px;z-index:100;background:var(--cyan);color:#001014;font-weight:800;padding:10px 16px;border-radius:10px;text-decoration:none}
  .skip:focus{top:12px}
  nav.top,.crumbs,main,footer{position:relative;z-index:1}
  .wrap{max-width:1120px;margin:0 auto;padding:0 24px}
  nav.top{display:flex;align-items:center;gap:14px;max-width:1120px;margin:0 auto;padding:22px 24px 0}
  nav.top .brand{display:flex;align-items:center;gap:12px;color:var(--cream);text-decoration:none}
  nav.top .mark{width:34px;height:34px;filter:drop-shadow(0 0 12px rgba(0,229,255,.45))}
  nav.top b{display:block;font-weight:800;letter-spacing:.4px;font-size:16px;line-height:1.1}
  nav.top .tag{font-size:10px;letter-spacing:2.5px;text-transform:uppercase;color:var(--cyan);font-family:var(--mono)}
  nav.top .sp{flex:1}
  nav.top .links{display:flex;gap:22px}
  nav.top .links a{font-size:13.5px;color:var(--muted);letter-spacing:.3px;text-decoration:none;padding:4px 0}
  nav.top .links a:hover{color:var(--cream)}
  nav.top .links a[aria-current="page"]{color:var(--cream);box-shadow:0 2px 0 var(--cyan)}
  @media(max-width:860px){nav.top .links{display:none}}
  .crumbs{max-width:1120px;margin:0 auto;padding:30px 24px 0;font-size:13.5px;color:var(--muted)}
  .crumbs ol{list-style:none;display:flex;flex-wrap:wrap;gap:8px}
  .crumbs li+li::before{content:"/";color:var(--muted2);margin-right:8px}
  .crumbs a{color:var(--muted);text-decoration:none}
  .crumbs a:hover{color:var(--cream);text-decoration:underline}
  .hero{padding:22px 0 8px}
  h1{font-size:clamp(36px,5vw,58px);line-height:1.05;font-weight:900;letter-spacing:-1.3px;max-width:20ch}
  .lead{margin-top:20px;font-size:clamp(17px,2vw,19px);color:var(--muted);max-width:64ch}
  .lead b{color:var(--cream);font-weight:600}
  .where{margin-top:14px;font-size:14.5px;color:var(--muted2);max-width:64ch}
  .cta{display:flex;flex-wrap:wrap;gap:12px;margin-top:28px}
  .btn{display:inline-flex;align-items:center;gap:9px;padding:14px 24px;border-radius:12px;font-size:15px;font-weight:700;letter-spacing:.2px;text-decoration:none;border:1px solid transparent;transition:border-color .2s,box-shadow .2s,color .2s}
  .btn.primary{background:linear-gradient(135deg,var(--cyan),var(--cyan-deep));color:#001014;box-shadow:0 10px 36px rgba(0,229,255,.25)}
  .btn.primary:hover{box-shadow:0 14px 48px rgba(0,229,255,.42)}
  .btn.ghost{background:rgba(255,255,255,.02);border-color:var(--line2);color:var(--cream)}
  .btn.ghost:hover{border-color:var(--cyan);color:var(--cyan)}
  .btn .ico{width:18px;height:18px;flex:none}
  section.blk{padding:60px 0 0}
  .prose>*{max-width:780px}
  .prose>.tbl{max-width:100%}
  h2{font-size:clamp(26px,3.3vw,36px);line-height:1.12;font-weight:850;letter-spacing:-.6px}
  h3{font-size:18.5px;line-height:1.3;font-weight:750;letter-spacing:-.1px;margin-top:28px;color:var(--cream)}
  p{color:var(--body);margin-top:12px}
  h2+p{margin-top:14px}
  h3+p{margin-top:6px}
  p b,li b,td b{color:var(--cream);font-weight:650}
  .dots{list-style:none;margin-top:14px}
  .dots li{position:relative;padding-left:24px;margin-top:10px;color:var(--body)}
  .dots li::before{content:"";position:absolute;left:4px;top:.66em;width:8px;height:8px;border-radius:50%;background:var(--cyan);box-shadow:0 0 10px rgba(0,229,255,.55)}
  .steps{list-style:none;counter-reset:st;margin-top:18px}
  .steps li{counter-increment:st;position:relative;padding-left:48px;margin-top:16px;color:var(--body);min-height:32px}
  .steps li::before{content:counter(st);position:absolute;left:0;top:-2px;width:32px;height:32px;border-radius:50%;border:1px solid rgba(0,229,255,.55);color:var(--cyan);font-weight:800;font-size:14px;display:flex;align-items:center;justify-content:center}
  .limit{margin-top:18px;border:1px solid var(--line2);border-left:3px solid var(--amber);border-radius:12px;background:var(--panel);padding:16px 20px}
  .limit p:first-child{margin-top:0}
  .src{font-size:13.5px;color:var(--muted2)}
  code{font-family:var(--mono);font-size:.88em;color:var(--cream);background:rgba(255,255,255,.05);border:1px solid var(--line2);border-radius:5px;padding:1px 5px}
  .tbl{margin-top:18px;overflow-x:auto;border:1px solid var(--line2);border-radius:14px;background:var(--panel)}
  table{border-collapse:collapse;width:100%;min-width:620px;font-size:14.5px}
  caption{text-align:left;padding:14px 16px 0;color:var(--muted);font-size:13.5px}
  th,td{text-align:left;padding:11px 16px;border-top:1px solid var(--line);vertical-align:top;color:var(--body)}
  thead th{border-top:0;color:var(--cream);font-weight:750;font-size:13.5px;letter-spacing:.2px}
  tbody th{color:var(--cream);font-weight:650}
  td.us{color:var(--cream)}
  .final{text-align:center;padding:80px 24px 10px}
  .final h2{max-width:24ch;margin:0 auto}
  .final p{max-width:60ch;margin:14px auto 0;color:var(--muted)}
  .final .cta{justify-content:center}
  footer{border-top:1px solid var(--line);margin-top:72px}
  footer .row{max-width:1120px;margin:0 auto;padding:30px 24px;display:flex;align-items:flex-start;gap:24px;flex-wrap:wrap;color:var(--muted2);font-size:13px}
  footer .who{display:flex;gap:12px;align-items:flex-start;max-width:560px}
  footer .who img{width:26px;height:26px;flex:none;margin-top:2px}
  footer .who p{color:var(--muted2);margin:0}
  footer .who p+p{margin-top:4px}
  footer nav{display:flex;gap:18px;flex-wrap:wrap;margin-left:auto}
  footer a{color:var(--muted)}
  footer nav a{text-decoration:none}
  footer nav a:hover{text-decoration:underline}
  footer a:hover{color:var(--cyan)}
  @media (prefers-reduced-motion: reduce){*{transition:none!important}}
  .ico{display:inline-block;flex:none;background-color:currentColor;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;-webkit-mask-position:center;mask-position:center;-webkit-mask-size:100% 100%;mask-size:100% 100%}
  @media(forced-colors:active){.ico{forced-color-adjust:none;background-color:currentColor!important}}
  .ic-bolt{-webkit-mask-image:url(/img/bolt.png);mask-image:url(/img/bolt.png)}`;

export function render(p) {
  const url = `${BASE}/${p.slug}`;
  const graph = [
    { "@type": "WebPage", "@id": `${url}#webpage`, url, name: p.title, description: p.ldDesc || p.desc, inLanguage: "en",
      isPartOf: { "@id": `${BASE}/#site` }, about: { "@id": `${BASE}/#app` }, publisher: { "@id": "https://carbonstealth.eu/#organization" },
      breadcrumb: { "@id": `${url}#breadcrumb` }, primaryImageOfPage: `${BASE}/og.png`, datePublished: p.published, dateModified: p.modified },
    { "@type": "BreadcrumbList", "@id": `${url}#breadcrumb`, itemListElement: [
      { "@type": "ListItem", position: 1, name: "Supreme AdBlock", item: `${BASE}/` },
      ...(p.parent ? [{ "@type": "ListItem", position: 2, name: p.parent[1], item: `${BASE}${p.parent[0]}` }] : []),
      { "@type": "ListItem", position: p.parent ? 3 : 2, name: p.crumb, item: url }] },
  ];
  if (p.faq && p.faq.length) {
    graph.push({ "@type": "FAQPage", "@id": `${url}#faq`, mainEntity: p.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: plain(a) } })) });
  }
  const ld = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }, null, 2);
  const nav = NAV.map(([h, t]) => `      <a href="${h}"${h === "/" + p.slug || (p.navCurrent && h === p.navCurrent) ? ' aria-current="page"' : ""}>${t}</a>`).join("\n");
  const crumbs = [`      <li><a href="/">Supreme AdBlock</a></li>`]
    .concat(p.parent ? [`      <li><a href="${p.parent[0]}">${esc(p.parent[1])}</a></li>`] : [])
    .concat([`      <li><span aria-current="page">${esc(p.crumb)}</span></li>`]).join("\n");
  const cta = (extra = "") => `<div class="cta">
            <a class="btn primary" href="${store(p.medium)}" target="_blank" rel="noopener"><span class="ico ic-bolt" aria-hidden="true"></span>Add to Chrome — free</a>${extra}
          </div>`;
  const sections = p.sections.map((s) => `    <section class="blk" id="${s.id}">
      <div class="wrap prose">
        <h2>${s.h2}</h2>
${s.html.trim().split("\n").map((l) => "        " + l.trim()).join("\n")}
      </div>
    </section>`).join("\n\n");
  const faq = p.faq && p.faq.length ? `

    <section class="blk" id="faq">
      <div class="wrap prose">
        <h2>${esc(p.faqTitle || "Questions")}</h2>
${p.faq.map(([q, a]) => `        <h3>${esc(q)}</h3>\n        <p>${a}</p>`).join("\n")}
      </div>
    </section>` : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.desc)}" />
<meta name="keywords" content="${esc(p.keywords.join(", "))}" />
<meta name="author" content="Carbon Stealth" />
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
<meta name="theme-color" content="#030303" />
<link rel="canonical" href="${url}" />
<link rel="icon" href="/favicon-48.png" sizes="48x48" type="image/png" />
<link rel="icon" href="/icon-512.png" sizes="512x512" type="image/png" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Supreme AdBlock — Carbon Stealth" />
<meta property="og:title" content="${esc(p.title)}" />
<meta property="og:description" content="${esc(p.desc)}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${BASE}/og.png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="Supreme AdBlock shield by Carbon Stealth" />
<meta property="og:locale" content="en_US" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(p.title)}" />
<meta name="twitter:description" content="${esc(p.desc)}" />
<meta name="twitter:image" content="${BASE}/og.png" />
<meta name="twitter:image:alt" content="Supreme AdBlock shield by Carbon Stealth" />
<script type="application/ld+json">
${ld}
</script>
<style>
${CSS}
</style>
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <div class="field" aria-hidden="true"></div>

  <nav class="top" aria-label="Main">
    <a class="brand" href="/">
      <img class="mark" src="/shield-96.webp?v=4c70aee9f0" alt="" width="34" height="34" />
      <span><b>Supreme AdBlock</b><span class="tag">Carbon Stealth</span></span>
    </a>
    <span class="sp"></span>
    <div class="links">
${nav}
    </div>
  </nav>

  <nav class="crumbs" aria-label="Breadcrumb">
    <ol>
${crumbs}
    </ol>
  </nav>

  <main id="main">
    <header class="hero">
      <div class="wrap">
        <h1>${p.h1}</h1>
        <p class="lead">${p.lead}</p>
        ${p.where ? `<p class="where">${p.where}</p>\n        ` : ""}${cta(p.heroLink ? `\n            <a class="btn ghost" href="${p.heroLink[0]}">${esc(p.heroLink[1])}</a>` : "")}
      </div>
    </header>

${sections}${faq}

    <div class="final">
      <h2>${p.final.h2}</h2>
      <p>${p.final.p}</p>
      ${cta(`\n            <a class="btn ghost" href="/#features">See every feature</a>`)}
    </div>
  </main>

  <footer>
    <div class="row">
      <div class="who">
        <img src="/shield-96.webp?v=4c70aee9f0" alt="" width="26" height="26" />
        <div>
          <p><b style="color:var(--cream)">Supreme AdBlock</b> is made by Carbon Stealth VCC, UIC (ЕИК) 208725180</p>
          <p>3 Samuil St., 2670 Bobov Dol, Bulgaria, <a href="mailto:info@carbonstealth.eu">info@carbonstealth.eu</a></p>
          <p>Free and open source (<a href="https://github.com/stefkostefko92-ux/Few-few/tree/main/adblock">MIT licence</a>). Created and Designed by <a href="https://carbonstealth.eu" target="_blank" rel="noopener">Carbon Stealth VCC</a></p>
        </div>
      </div>
      <nav aria-label="Footer">
        <a href="/">Home</a>
        <a href="/youtube-ad-blocker">YouTube ad blocker</a>
        <a href="/block-trackers">Tracker blocker</a>
        <a href="/compare">Compare</a>
        <a href="/permissions">Permissions</a>
        <a href="/support">Support</a>
        <a href="/privacy">Privacy</a>
        <a href="${store(p.medium)}" target="_blank" rel="noopener">Chrome Web Store</a>
      </nav>
    </div>
  </footer>
</body>
</html>
`;
}

function main() {
  const check = process.argv.includes("--check");
  const stale = [];
  for (const p of PAGES) {
    const out = join(ROOT, "server", `${p.slug}.html`);
    const html = render(p);
    if (check) { if (!existsSync(out) || readFileSync(out, "utf8") !== html) stale.push(p.slug); continue; }
    writeFileSync(out, html);
  }
  if (check) {
    if (stale.length) { console.error(`site pages stale: ${stale.join(", ")} — run: node tools/site_pages.mjs`); process.exit(1); }
    console.log(`site pages: fresh (${PAGES.length})`);
  } else console.log(`site pages: wrote ${PAGES.length} (${PAGES.map((p) => p.slug).join(", ")})`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
