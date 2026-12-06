// 6.2.3 — AdGuard Base + Social Media в истинското разширение (unpacked, истински Chromium), БЕЗ мрежа:
// истинските адреси (reddit.com, amazon.com, linkedin.com, bing.com) се обслужват от фикстури през
// page.route(); разширението ги вижда като истински страници. Рекламните елементи трябва да са скрити
// (само от AdGuard Base — нито EasyList, нито uBO ги имат), а контролните — истинското съдържание — не.
// Не е в `npm test` (CI няма Playwright): `PW_ROOT=$(npm root -g) npm run test:browser`.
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

// [url, html, hidden ids (ads), visible ids (control: real content)]
const FIXTURES = [
  ["https://www.reddit.com/r/test/comments/abc/post/",
    `<shreddit-post id="real" style="display:block">A real post</shreddit-post>
     <shreddit-comment-tree-ad id="ad1" style="display:block">Promoted comment ad</shreddit-comment-tree-ad>
     <div id="sidebar-btf-1" style="min-height:20px">sidebar ad</div>
     <div id="keep-dbc" data-before-content="Related posts" style="display:block">a div with the attribute the audit warned about</div>
     <shreddit-comment id="c1" style="display:block">a real comment</shreddit-comment>`,
    ["ad1", "sidebar-btf-1"], ["real", "keep-dbc", "c1"]],
  ["https://www.amazon.com/s?k=usb+cable",
    `<div id="r1" data-component-type="s-search-result" style="display:block">USB cable (organic)</div>
     <div id="sp" style="display:block"><div id="sponsoredProducts_1" style="display:block">Sponsored products ad block</div></div>
     <div id="r2" data-component-type="s-search-result" style="display:block">USB-C cable 2 m</div>`,
    ["sponsoredProducts_1"], ["r1", "r2", "sp"]],
  ["https://www.linkedin.com/feed/",
    // `:has(…:has-text(/Sponsored|Promoted|…40 languages/))` is AdGuard's text rule for the feed — content.js cannot run an
    // operator inside :has() (the build leaves those rows out and counts them), so the two structural rows are what is proven here
    `<div class="feed-container"><div class="feed-item" id="fi-ad"><article data-is-sponsored="true" id="art-ad" style="display:block">sponsored article</article></div>
     <div class="feed-item" id="fi-org"><article id="art-org" style="display:block">organic article</article></div></div>
     <div class="feeds"><ol id="feed-container"><li id="li-ad" data-sponsored-sequence-number="1" style="display:block">sponsored li</li><li id="li-org" style="display:block">organic li</li></ol></div>`,
    ["art-ad", "li-ad"], ["art-org", "li-org", "fi-org"]],
  ["https://www.bing.com/search?q=usb+cable",
    `<ol id="b_results"><li class="b_algo" id="res" style="display:block"><h2><a href="https://example.org/">USB cable result</a></h2></li>
     <li class="b_ad" id="b-ad" style="display:block">legacy ad (EasyList)</li></ol>
     <div class="mmaAdCard" id="mma" style="display:block">Microsoft Advertising card</div>
     <div class="msan_ads_container" id="msan" style="display:block">ads container</div>
     <div class="b_adPATitleBlock" id="pa" style="display:block">PA title</div><div id="after-pa" style="display:block">the element right after the ad title block</div>`,
    ["mma", "msan", "after-pa"], ["res"]],
  // Social: the share/follow widgets of AdGuard Social Media (generic ids + a site row), and a real link stays
  ["https://www.example-news.test/article",
    `<article id="body" style="display:block">The article text <a id="more" href="/x">read more</a></article>
     <div id="addthis_toolbox" style="display:block">share buttons</div><div id="social_buttons_x" style="display:block">kept: not a known widget</div>`,
    ["addthis_toolbox"], ["body", "more", "social_buttons_x"]],
];

const profile = mkdtempSync(join(tmpdir(), "sa-adguard-"));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: "chromium", headless: true,
  args: ["--no-sandbox", `--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`],
});
try {
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  // both lists on by default (nothing stored) and their rulesets enabled in Chrome
  for (let i = 0; i < 50; i++) {
    const r = await sw.evaluate(async () => (await chrome.declarativeNetRequest.getEnabledRulesets()));
    if (r.includes("list_ag-base") && r.includes("list_ag-social")) { ok("both AdGuard rulesets are enabled by default (list_ag-base, list_ag-social)", !r.includes("list_ag-base-more")); break; }
    if (i === 49) ok("both AdGuard rulesets are enabled by default", false);
    await new Promise((r2) => setTimeout(r2, 200));
  }
  const left = await sw.evaluate(() => chrome.declarativeNetRequest.getAvailableStaticRuleCount());
  ok(`Chrome still has ${left} static rules free with the defaults on`, left >= 3000);

  for (const [url, html, hidden, visible] of FIXTURES) {
    const page = await ctx.newPage();
    await page.route("**/*", (route) => route.request().url() === url ? route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><title>f</title><body>${html}</body>` }) : route.abort());
    await page.goto(url);
    const host = new URL(url).hostname;
    const isHidden = (id) => page.evaluate((i) => { const e = document.getElementById(i); return !e || getComputedStyle(e).display === "none" || e.hidden || !e.offsetParent && getComputedStyle(e).position !== "fixed"; }, id);
    // the cosmetic engine answers asynchronously: wait for the FIRST ad to go, then judge everything
    await page.waitForFunction((i) => { const e = document.getElementById(i); return !e || getComputedStyle(e).display === "none"; }, hidden[0], { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(400);
    for (const id of hidden) ok(`${host}: #${id} (ad) is hidden`, await isHidden(id));
    for (const id of visible) ok(`${host}: #${id} (real content) stays visible`, !(await isHidden(id)));
    await page.close();
  }
} finally {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
