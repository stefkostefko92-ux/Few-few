// 6.2.0 „Trackers in search results“: the data (WhoTracks.me, CC BY 4.0, shipped), the build tool, the service
// worker's answer (only from the package, only where the feature and protection are on) and the wiring.
import { readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, done, loadBackground } from "./_harness.mjs";
import { makeChrome, sendMessage } from "./_chrome.mjs";
import { parseSites, splitCsv, patchNotices, noticeBlock, HOST_RE } from "../tools/build_search_trackers.mjs";

// ---- the shipped data ----
const DATA = join(ROOT, "rules", "site_trackers.json");
const data = JSON.parse(readFileSync(DATA, "utf8"));
const entries = Object.entries(data.sites || {});
ok(`data: WhoTracks.me ${data.month}, ${entries.length} sites, ${(statSync(DATA).size / 1024).toFixed(0)} KB`,
  data.v === 1 && /^\d{4}-\d{2}$/.test(data.month) && data.licence === "CC BY 4.0" && entries.length >= 5000 && statSync(DATA).size < 250 * 1024);
ok("data: every entry is a valid host (no www.) with a whole number ≥ 1",
  entries.every(([h, n]) => HOST_RE.test(h) && !h.startsWith("www.") && Number.isInteger(n) && n >= 1));
ok("data: sorted (stable diffs between months)", entries.map(([h]) => h).join() === entries.map(([h]) => h).sort().join());
const notices = readFileSync(join(ROOT, "THIRD_PARTY_NOTICES.txt"), "utf8");
ok("attribution: THIRD_PARTY_NOTICES names WhoTracks.me, the month, CC BY 4.0 and the source file",
  notices.includes("WhoTracks.me (Ghostery) — trackers per site, " + data.month) && notices.includes("licenses/CC-BY-4.0.txt") &&
  notices.includes(`data.whotracks.me/${data.month}/global/sites.csv`) && existsSync(join(ROOT, "licenses", "CC-BY-4.0.txt")));
ok("attribution: build_filters.mjs keeps that block when it rewrites the notices", /oldWho/.test(readFileSync(join(ROOT, "tools", "build_filters.mjs"), "utf8")));

// ---- the build tool ----
const csv = ',month,country,site,category,trackers,companies\n0,2026-10,global,www.Example.com,News,"14.4",3\n1,2026-10,global,"bad host",x,2,1\n2,2026-10,global,tiny.org,x,0.2,0\n3,2026-10,global,news.co.uk,x,nan,1\n';
const parsed = parseSites(csv);
ok(`build: parse → lower case, no www., rounded, at least 1, junk dropped (${JSON.stringify(parsed)})`,
  JSON.stringify(parsed) === JSON.stringify({ "example.com": 14, "tiny.org": 1 }));
ok("build: CSV quoting", JSON.stringify(splitCsv('a,"b,c","d""e"')) === JSON.stringify(["a", "b,c", 'd"e']));
const block = noticeBlock("2026-10", "abc");
const once = patchNotices("Head\n\nNot bundled — x\n", block);
ok("build: the notice block is inserted before „Not bundled“ and replaced, never duplicated",
  once.indexOf("WhoTracks.me") < once.indexOf("Not bundled") && patchNotices(once, noticeBlock("2026-11", "def")).split("WhoTracks.me (Ghostery)").length === 2 &&
  patchNotices(once, noticeBlock("2026-11", "def")).includes("2026-11"));

// ---- the service worker ----
const mock = makeChrome({ storage: { enabled: true, features: {}, allowlist: [], mode: "standard", siteModes: {} } });
globalThis.chrome = mock.chrome;
const fetched = [];
globalThis.fetch = async (u) => { fetched.push(String(u)); return { json: async () => JSON.parse(readFileSync(DATA, "utf8")) }; };
const bg = loadBackground({ chrome: mock.chrome, exports: "sanitizeConfig" });
const google = { id: "test-ext", url: "https://www.google.com/search?q=news", tab: { id: 3 }, frameId: 0 };
const ask = (msg, sender = google) => sendMessage(mock.listeners, Object.assign({ type: "searchTrackers" }, msg), sender);
const known = entries.slice(0, 3).map(([h]) => h);
const r = await ask({ hosts: [known[0], "www." + known[1], "deep.sub." + known[2], "unknown-site-xyz.example", "BAD HOST", 7] });
ok(`SW: counts from the package for known sites, www. and subdomains via the parent; unknown and junk left out (${JSON.stringify(r && r.counts)})`,
  r && r.ok === true && r.month === data.month && r.counts[known[0]] === data.sites[known[0]] && r.counts["www." + known[1]] === data.sites[known[1]] &&
  r.counts["deep.sub." + known[2]] === data.sites[known[2]] && !("unknown-site-xyz.example" in r.counts) && Object.keys(r.counts).length === 3);
ok("SW: the data is read from the package, never the network", fetched.length >= 1 && fetched.every((u) => u === "chrome-extension://test-ext/rules/site_trackers.json"));
const many = await ask({ hosts: Array.from({ length: 200 }, () => known[0]) });
ok("SW: at most 60 hosts are looked up per message", many && many.ok && Object.keys(many.counts).length === 1);
const off = async (patch) => { for (const [k, v] of Object.entries(patch)) mock.store.set(k, v); const x = await ask({ hosts: [known[0]] }); return !x || x.ok === false; };
ok("SW: feature off → no answer", await off({ features: { searchTrackers: false } }));
mock.store.set("features", {});
ok("SW: protection off → no answer", await off({ enabled: false }));
mock.store.set("enabled", true);
ok("SW: paused → no answer", await off({ pausedUntil: Date.now() + 60000 }));
mock.store.set("pausedUntil", 0);
ok("SW: the search site allowed → no answer", await off({ allowlist: ["google.com"] }));
mock.store.set("allowlist", []);
ok("SW: the search site on Basic → no answer (Basic adds nothing to the page)", await off({ siteModes: { "google.com": "basic" } }));
mock.store.set("siteModes", {});
ok("SW: …and back on", (await ask({ hosts: [known[0]] })).ok === true);
ok("SW: a page of the extension is not a search page", (await ask({ hosts: [known[0]] }, { id: "test-ext", url: "chrome-extension://test-ext/options/options.html" })) === undefined);
// the live selector goes through sanitizeConfig like everything from filters.json (review 6.2.0: it used to be cut there)
const live = bg.sanitizeConfig({ version: 9, search: { google: "#rso a:has(h3)", bing: "<script>", ddg: 5, yahoo: "a" } });
ok(`sanitizeConfig keeps a search selector for the three engines it knows, checked (${JSON.stringify(live.search)})`,
  JSON.stringify(live.search) === JSON.stringify({ google: "#rso a:has(h3)" }));
mock.store.set("liveConfig", live);
const g = await ask({ hosts: [], engine: "google" });
const b = await ask({ hosts: [], engine: "bing" });
ok("SW: live data may replace an engine's selector (data only: no markup)", g.selector === "#rso a:has(h3)" && !("selector" in b));
// a subdomain of a parent that hosts other people's sites does not borrow its count (review 6.2.0)
const shared = data.shared.filter((h) => h in data.sites);
const sh = shared[0];
const parent = entries.find(([h]) => !data.shared.includes(h) && h.split(".").length === 2)[0];
const s2 = await ask({ hosts: ["someone." + sh, sh, "www." + sh, "news." + parent] });
ok(`SW: someone.${sh} gets nothing, ${sh} itself and www. keep theirs, news.${parent} borrows from ${parent} (${JSON.stringify(s2.counts)})`,
  !("someone." + sh in s2.counts) && s2.counts[sh] === data.sites[sh] && s2.counts["www." + sh] === data.sites[sh] && s2.counts["news." + parent] === data.sites[parent]);
ok("data: the shared parents ship with the data (wordpress.com, vercel.app, github.io…)", ["wordpress.com", "vercel.app", "github.io", "blogspot.com"].every((h) => data.shared.includes(h)));

// ---- wiring ----
const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
const cs = manifest.content_scripts.find((c) => (c.js || []).includes("search_trackers.js"));
ok("manifest: search_trackers.js only on Google, Bing and DuckDuckGo result pages (include_globs), idle, top frame",
  !!cs && cs.run_at === "document_idle" && !cs.all_frames && cs.include_globs.every((gl) => /google|bing\.com\/search|duckduckgo/.test(gl)));
const src = readFileSync(join(ROOT, "search_trackers.js"), "utf8");
ok("content script: no network, no innerHTML, no eval — text in a <span> after the link",
  !/fetch\(|XMLHttpRequest|innerHTML|insertAdjacentHTML|eval\(|new Function/.test(src) && /createElement\("span"\)/.test(src) && /\.after\(/.test(src));
const bgSrc = readFileSync(join(ROOT, "background.js"), "utf8");
ok("SW: searchTrackers is a content-script message; the feature defaults on", /CONTENT_MESSAGES = new Set\(\[[^\]]*"searchTrackers"/.test(bgSrc) && /searchTrackers: true/.test(bgSrc));
const schema = JSON.parse(readFileSync(join(ROOT, "managed_schema.json"), "utf8"));
ok("policy: an administrator can switch it off (managed_schema features.searchTrackers)", schema.properties.features.properties.searchTrackers.type === "boolean");
ok("privacy policy describes it", /WhoTracks\.me/.test(readFileSync(join(ROOT, "server", "privacy.html"), "utf8")));

done();
