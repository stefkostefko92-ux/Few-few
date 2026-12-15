// 6.2.0 „Trackers in search results“ in a real Chromium, against LOCAL copies of Google, Bing and DuckDuckGo result
// pages (self-signed certificate, the hosts pointed at 127.0.0.1): a badge with the WhoTracks.me count after each
// known result (Google's /url?q= links and Bing's /ck/a links resolved to the real site), none for an unknown site,
// results added later get theirs too, and nothing at all when the feature is off or the search site is on Basic.
// Needs Playwright (PW_ROOT) and openssl; CI with PW_REQUIRED=1 fails without them.
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import https from "node:https";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(join(process.env.PW_ROOT || join(ROOT, "node_modules"), "/"));
let chromium;
try { ({ chromium } = require("playwright")); } catch { console.log("SKIP: playwright not available (PW_ROOT)"); process.exit(process.env.PW_REQUIRED ? 1 : 0); }
const tmp = mkdtempSync(join(tmpdir(), "search-cert-"));
try {
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(tmp, "k.pem"), "-out", join(tmp, "c.pem"), "-days", "1",
    "-subj", "/CN=www.google.com", "-addext", "subjectAltName=DNS:www.google.com,DNS:www.bing.com,DNS:duckduckgo.com"], { stdio: "ignore" });
} catch { console.log("SKIP: openssl not available"); process.exit(process.env.PW_REQUIRED ? 1 : 0); }

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log("  PASS " + name); } else { fail++; console.log("  FAIL " + name); } };

const sites = JSON.parse(readFileSync(join(ROOT, "rules", "site_trackers.json"), "utf8")).sites;
const A = "cnn.com", B = "wikipedia.org", C = "dnevnik.bg";
const b64 = (s) => "a1" + Buffer.from(s).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const PAGES = {
  "www.google.com": `<!doctype html><title>g</title><div id="rso">
    <div class="g"><a id="r1" href="https://edition.${A}/2026/x"><h3>CNN</h3></a></div>
    <div class="g"><a id="r2" href="/url?q=https://en.${B}/wiki/X&sa=U"><h3>Wikipedia</h3></a></div>
    <div class="g"><a id="r3" href="https://unknown-site-xyz.example/"><h3>Unknown</h3></a></div>
    <div class="g"><a id="nav" href="https://www.google.com/search?q=more">More</a></div>
  </div><script>setTimeout(() => { document.getElementById("rso").insertAdjacentHTML("beforeend",
    '<div class="g"><a id="r4" href="https://www.${C}/a"><h3>Late</h3></a></div>'); }, 1500);</script>`,
  "www.bing.com": `<!doctype html><title>b</title><ol id="b_results"><li class="b_algo"><h2><a id="r1" href="https://www.bing.com/ck/a?!&&p=x&u=${b64("https://www." + A + "/x")}&ntb=1">CNN</a></h2><cite>https://www.${A} › x</cite></li></ol>`,
  "duckduckgo.com": `<!doctype html><title>d</title><article data-testid="result"><h2><a data-testid="result-title-a" id="r1" href="https://${B}/wiki/X">W</a></h2></article>`,
};
const srv = https.createServer({ key: readFileSync(join(tmp, "k.pem")), cert: readFileSync(join(tmp, "c.pem")) }, (q, r) => {
  r.setHeader("content-type", "text/html");
  r.end(PAGES[String(q.headers.host || "").split(":")[0]] || "<!doctype html><title>none</title>");
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const port = srv.address().port;
const profile = mkdtempSync(join(tmpdir(), "search-browser-"));
const ctx = await chromium.launchPersistentContext(profile, { channel: "chromium", headless: true, args: [
  "--no-sandbox", `--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`, "--ignore-certificate-errors", "--no-proxy-server",
  `--host-resolver-rules=MAP www.google.com 127.0.0.1:${port}, MAP www.bing.com 127.0.0.1:${port}, MAP duckduckgo.com 127.0.0.1:${port}`,
] });
const badgeOf = (p, id) => p.evaluate((id) => { const a = document.getElementById(id); const s = a && a.nextElementSibling; return s && s.tagName === "SPAN" ? { text: s.textContent, title: s.title } : null; }, id);
try {
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  await new Promise((r) => setTimeout(r, 2500));
  const p = await ctx.newPage();
  await p.goto(`https://www.google.com/search?q=news`);
  await p.waitForFunction(() => document.querySelector("#r1 + span"), null, { timeout: 8000 }).catch(() => {});
  const g1 = await badgeOf(p, "r1"), g2 = await badgeOf(p, "r2"), g3 = await badgeOf(p, "r3"), nav = await badgeOf(p, "nav");
  ok(`Google: a known site gets its count (subdomain → ${A}: ${JSON.stringify(g1)})`, !!g1 && g1.text === `Trackers: ${sites[A]}` && /WhoTracks\.me/.test(g1.title));
  ok(`Google: a /url?q= link is resolved to the real site (${B}: ${JSON.stringify(g2)})`, !!g2 && g2.text === `Trackers: ${sites[B]}`);
  ok("Google: an unknown site and Google's own links get nothing", g3 === null && nav === null);
  await p.waitForFunction(() => document.querySelector("#r4 + span"), null, { timeout: 6000 }).catch(() => {});
  const g4 = await badgeOf(p, "r4");
  ok(`Google: a result added later gets its badge too (${C}: ${JSON.stringify(g4)})`, !!g4 && g4.text === `Trackers: ${sites[C]}`);
  const contrast = await p.evaluate(() => { const s = document.querySelector("#r1 + span"); const cs = getComputedStyle(s); return [cs.color, cs.backgroundColor]; });
  ok(`Google: the badge carries its own colours (${contrast.join(" on ")})`, contrast[0] !== contrast[1] && !/rgba\(0, 0, 0, 0\)/.test(contrast[1]));
  await p.goto(`https://www.bing.com/search?q=news`);
  await p.waitForFunction(() => document.querySelector("#r1 + span"), null, { timeout: 8000 }).catch(() => {});
  ok(`Bing: the /ck/a link is resolved (${JSON.stringify(await badgeOf(p, "r1"))})`, (await badgeOf(p, "r1"))?.text === `Trackers: ${sites[A]}`);
  await p.goto(`https://duckduckgo.com/?q=news`);
  await p.waitForFunction(() => document.querySelector("#r1 + span"), null, { timeout: 8000 }).catch(() => {});
  ok(`DuckDuckGo: badge (${JSON.stringify(await badgeOf(p, "r1"))})`, (await badgeOf(p, "r1"))?.text === `Trackers: ${sites[B]}`);
  // off: the feature, then Basic for the search site
  await sw.evaluate(async () => { const { features = {} } = await chrome.storage.local.get("features"); await chrome.storage.local.set({ features: Object.assign({}, features, { searchTrackers: false }) }); });
  await p.goto(`https://www.google.com/search?q=news`);
  await p.waitForTimeout(1500);
  ok("feature off in Settings → no badge", (await badgeOf(p, "r1")) === null);
  await sw.evaluate(async () => { const { features = {} } = await chrome.storage.local.get("features"); await chrome.storage.local.set({ features: Object.assign({}, features, { searchTrackers: true }), siteModes: { "google.com": "basic" } }); });
  await p.goto(`https://www.google.com/search?q=news`);
  await p.waitForTimeout(1500);
  ok("google.com on Basic → no badge (Basic adds nothing to the page)", (await badgeOf(p, "r1")) === null);
  await sw.evaluate(async () => { await chrome.storage.local.set({ siteModes: {} }); });
  const ext = await p.evaluate(() => [...document.scripts].filter((s) => (s.src || "").startsWith("chrome-extension:")).length);
  ok("no extension <script> in the page", ext === 0);
} finally {
  await ctx.close(); srv.close();
  rmSync(profile, { recursive: true, force: true }); rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
