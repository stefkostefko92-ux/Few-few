// 6.2.3 — a procedural operator INSIDE :has(...) in the real extension (unpacked, real Chromium), no network:
// linkedin.com / tumblr.com are served from fixtures through page.route(). The LinkedIn rows are AdGuard's / EasyList's
// `.feed-shared-update-v2:has(.update-components-actor__sub-description:has-text(/Sponsored|Promoted|…40 languages/))`.
// A sponsored post (EN / DE / JA label) must go, an ordinary post (also one that only talks about "sponsored" in its body)
// must stay, and so must a post whose label arrives AFTER the post (React fills it in) or that the page adds later.
// Not in `npm test` (CI has no Playwright): `PW_ROOT=$(npm root -g) node tests/browser/procedural_has.browser.mjs`.
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(join(process.env.PW_ROOT || join(ROOT, "node_modules"), "/"));
let chromium;
try { ({ chromium } = require("playwright")); } catch {
  console.log("SKIP: playwright not available (PW_ROOT)"); process.exit(process.env.PW_REQUIRED ? 1 : 0);
}
let pass = 0, fail = 0;
const ok = (name, cond) => { console.log(`  ${cond ? "PASS" : "FAIL"} ${name}`); cond ? pass++ : fail++; };

const post = (id, label, body = "Great news from our team today.") =>
  `<div class="feed-shared-update-v2" id="${id}" style="display:block"><div class="update-components-actor"><span class="update-components-actor__sub-description" id="${id}-sub">${label}</span></div><p class="body">${body}</p></div>`;
const LINKEDIN = `<main><div class="scaffold-finite-scroll__content" id="feed">
  ${post("p-en", "Promoted")}
  ${post("p-de", "Gesponsert")}
  ${post("p-ja", "プロモーション")}
  ${post("p-org", "2d &bull; Edited")}
  ${post("p-talk", "5h", "We stopped being a Sponsored account long ago, and nobody has Promoted us since.")}
  ${post("p-late", "")}
</div></main>`;
const TUMBLR = `<div id="tp" style="top:69px;display:block"><h1>Sponsor</h1><p>x</p></div><div id="to" style="top:69px;display:block"><h1>Your dashboard</h1></div>`;

const profile = mkdtempSync(join(tmpdir(), "sa-prochas-"));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: "chromium", headless: true,
  args: ["--no-sandbox", `--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`],
});
const open = async (url, html) => {
  const page = await ctx.newPage();
  await page.route("**/*", (route) => route.request().url() === url ? route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: `<!doctype html><meta charset="utf-8"><title>f</title><body>${html}</body>` }) : route.abort());
  await page.goto(url);
  return page;
};
const gone = (page, id) => page.evaluate((i) => { const e = document.getElementById(i); return !e || getComputedStyle(e).display === "none"; }, id);
const waitGone = (page, id) => page.waitForFunction((i) => { const e = document.getElementById(i); return !e || getComputedStyle(e).display === "none"; }, id, { timeout: 10000 }).catch(() => {});
try {
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  // the SW registers the content scripts at start-up: judge a page only after that (the first page would miss them)
  for (let i = 0; i < 50; i++) {
    const n = await sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length).catch(() => 0);
    if (n) break;
    await new Promise((r) => setTimeout(r, 200));
  }

  const li = await open("https://www.linkedin.com/feed/", LINKEDIN);
  await waitGone(li, "p-en");
  await li.waitForTimeout(300);
  ok("linkedin: the post labelled “Promoted” is hidden", await gone(li, "p-en"));
  ok("linkedin: the post labelled “Gesponsert” (German) is hidden", await gone(li, "p-de"));
  ok("linkedin: the post labelled “プロモーション” (Japanese) is hidden", await gone(li, "p-ja"));
  ok("linkedin: an ordinary post stays visible", !(await gone(li, "p-org")));
  ok("linkedin: a post that only TALKS about “Sponsored” in its body stays visible (the label is what counts)", !(await gone(li, "p-talk")));
  ok("linkedin: the post whose label is still empty stays visible for now", !(await gone(li, "p-late")));

  // the label arrives after the post: a text node added to an existing element, no new element at all
  await li.evaluate(() => { document.getElementById("p-late-sub").textContent = "Sponsored"; });
  await waitGone(li, "p-late");
  ok("linkedin: the label filled in later (text only) hides the post", await gone(li, "p-late"));

  // the page adds posts while scrolling: judged on the added subtree only
  await li.evaluate(() => {
    const mk = (id, label) => { const d = document.createElement("div"); d.className = "feed-shared-update-v2"; d.id = id; d.innerHTML = `<span class="update-components-actor__sub-description">${label}</span><p>hello</p>`; document.getElementById("feed").appendChild(d); };
    mk("n-ad", "Promoted"); mk("n-org", "1w");
  });
  await waitGone(li, "n-ad");
  ok("linkedin: a sponsored post added later is hidden", await gone(li, "n-ad"));
  ok("linkedin: an ordinary post added later stays visible", !(await gone(li, "n-org")));

  // cost: 150 busy ordinary posts + a stream of small additions — the page's main thread must not be taxed
  const cost = await li.evaluate(async () => {
    const feed = document.getElementById("feed");
    for (let i = 0; i < 150; i++) {
      const d = document.createElement("div"); d.className = "feed-shared-update-v2";
      d.innerHTML = `<span class="update-components-actor__sub-description">3d</span>` + "<div><p>text <b>bold</b> <i>it</i></p></div>".repeat(40);
      feed.appendChild(d);
    }
    await new Promise((r) => setTimeout(r, 600));
    let longest = 0, n = 0;
    const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) { longest = Math.max(longest, e.duration); n++; } });
    try { po.observe({ type: "longtask", buffered: false }); } catch {}
    const t0 = performance.now();
    for (let i = 0; i < 60; i++) { // 60 frames, one small node each (a ticker, a toast, a like count)
      const s = document.createElement("span"); s.textContent = String(i); feed.children[i % 100].appendChild(s);
      await new Promise((r) => requestAnimationFrame(r));
    }
    await new Promise((r) => setTimeout(r, 300));
    return { ms: Math.round(performance.now() - t0), longest: Math.round(longest), long: n, hidden: [...feed.children].filter((e) => getComputedStyle(e).display === "none").length };
  });
  console.log(`  info: 60 frames with 150 ordinary posts: ${cost.ms} ms, ${cost.long} long task(s), longest ${cost.longest} ms`);
  ok("linkedin cost: no long task (> 50 ms) while small nodes are added into a 150-post feed", cost.long === 0);
  ok("linkedin cost: only the sponsored ones are hidden (the busy ordinary posts stay)", cost.hidden === 5);
  await li.close();

  const tu = await open("https://www.tumblr.com/dashboard", TUMBLR);
  await waitGone(tu, "tp");
  ok("tumblr: `div[style^=\"top:69px\"]:has(h1:has-text(/^Sponsor|…/))` hides the sponsor box", await gone(tu, "tp"));
  ok("tumblr: the same container with another heading stays", !(await gone(tu, "to")));
  await tu.close();
} finally {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
