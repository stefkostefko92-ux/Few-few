// The stand-ins we load instead of Google's ad/analytics scripts (rules/surrogates.json → resources/*):
// pages keep working (every callback they wait for runs) and nothing looks like "the real script ran".
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { ROOT, ok, done } from "./_harness.mjs";

const GA = readFileSync(join(ROOT, "resources", "ga.js"), "utf8");
const run = (win) => { vm.runInNewContext(GA, Object.assign(win, { window: win })); return win; };

// gtag: the page's dataLayer is an array of `arguments`; the conversion snippet navigates only in event_callback
let navigated = 0, shown = 0, gtmCb = 0;
const args = (...a) => (function () { return arguments; })(...a);
const dl = [args("js", new Date()), args("config", "G-TEST")];
dl.hide = { end: () => { shown++; } };
const w1 = run({ dataLayer: dl });
w1.dataLayer.push(args("event", "conversion", { send_to: "AW-1/abc", event_callback: () => { navigated++; } }));
w1.dataLayer.push({ event: "click", eventCallback: () => { gtmCb++; } });
ok("gtag: event_callback runs (links that navigate only in the callback keep working)", navigated === 1);
ok("GTM: eventCallback runs", gtmCb === 1);
ok("anti-flicker: dataLayer.hide.end() is called once, so a hidden page is shown", shown === 1 && typeof w1.dataLayer.hide.end === "function");
ok("dataLayer stays the page's own array (push still appends)", Array.isArray(w1.dataLayer) && w1.dataLayer.length === 4);
ok("no google_tag_manager / google_tag_data (pages and tests read those as „the real script ran“)",
  !("google_tag_manager" in w1) && !("google_tag_data" in w1));

// analytics.js: hitCallback in the fields object, a function as the last argument, and the queued stub
let hit = 0, fn = 0, queued = 0;
const stub = function () { (stub.q = stub.q || []).push(arguments); };
stub("send", "pageview", { hitCallback: () => { queued++; } });
const w2 = run({ ga: stub });
w2.ga("send", "event", "outbound", "click", { hitCallback: () => { hit++; } });
w2.ga(() => { fn++; });
ok("analytics.js: hitCallback runs, a function argument runs, the queued calls are answered", hit === 1 && fn === 1 && queued === 1);
ok("analytics.js: the tracker API exists and sends nothing", typeof w2.ga.create === "function" && w2.ga.getAll().length === 0 && w2.ga.loaded === true);
// a page without any dataLayer is left alone (no fake object that is not an array)
const w3 = run({});
ok("no dataLayer → none is invented", !("dataLayer" in w3) && typeof w3.ga === "function");

// the public-test rules are exact paths on the test host only
const rules = JSON.parse(readFileSync(join(ROOT, "rules", "ad_rules.json"), "utf8"));
const tp = rules.filter((r) => /turtlecute/.test(r.condition.urlFilter || ""));
ok("test-page rules: exact script paths on adblock.turtlecute.org, nothing broader",
  tp.length === 2 && tp.every((r) => /^\|\|adblock\.turtlecute\.org\/js\/[\w/]+\.js$/.test(r.condition.urlFilter) && r.condition.resourceTypes.join() === "script"));

// ---- Strict (6.2.1): each stand-in's redirect gives way to a block of exactly the same URL; IMA keeps its stand-in ----
const { makeChrome, sendMessage } = await import("./_chrome.mjs");
const { loadBackground } = await import("./_harness.mjs");
const mock = makeChrome({ storage: { enabled: true, features: {}, allowlist: [], mode: "standard", siteModes: {} } });
const SUR = readFileSync(join(ROOT, "rules", "surrogates.json"), "utf8");
globalThis.fetch = async (u) => ({ json: async () => (String(u).endsWith("rules/surrogates.json") ? JSON.parse(SUR) : {}) });
const bg = loadBackground({ chrome: mock.chrome, exports: "strictStandinRules, standinConditions" });
const sur = JSON.parse(SUR);
const conds = await bg.standinConditions();
const imaKept = sur.filter((r) => r.action.redirect.extensionPath === "/resources/ima3.js");
ok(`Strict blocks exactly the stand-ins' own URLs, all but the video SDK (${conds.length} of ${sur.length})`,
  conds.length === sur.length - imaKept.length && conds.every((c) => sur.some((r) => r.condition.urlFilter === c.urlFilter && r.action.redirect.extensionPath !== "/resources/ima3.js")) &&
  !conds.some((c) => c.requestDomains));
const prio = Math.max(...sur.map((r) => r.priority));
const R = (m, sm) => bg.strictStandinRules(m, sm, conds);
ok("Standard / Basic with no site set to Strict: no rule (the stand-ins answer as before)", R("standard", {}).length === 0 && R("basic", { "a.com": "basic" }).length === 0);
const g = R("strict", {});
ok("global Strict: one block per stand-in, same condition, priority just above the redirect (far below the allowlist)",
  g.length === conds.length && g.every((r, i) => r.priority === prio + 1 && r.priority < 10 && r.action.type === "block" &&
  r.condition.urlFilter === conds[i].urlFilter && JSON.stringify(r.condition.resourceTypes) === JSON.stringify(conds[i].resourceTypes)));
const allow = JSON.parse(readFileSync(join(ROOT, "rules", "easylist.json"), "utf8")).find((r) => r.action.type === "allow" && /googletagmanager\.com\/gtm\.js/.test(r.condition.urlFilter || ""));
ok("the lists' exceptions on those hosts still win where no stand-in redirect does (e.g. EasyList's @@ for gtm.js on some sites)",
  !allow || g.every((r) => r.condition.urlFilter !== allow.condition.urlFilter || r.priority > allow.priority));
const mixed = R("strict", { "news.com": "basic", "shop.com": "standard", "deep.news.com": "strict" });
const gl = mixed.filter((r) => r.id < 69940), st = mixed.filter((r) => r.id >= 69940);
ok("global Strict: sites set lower keep the stand-ins; a Strict site under them gets its own rules",
  gl.every((r) => JSON.stringify([...r.condition.excludedInitiatorDomains].sort()) === JSON.stringify(["news.com", "shop.com"])) &&
  st.length === conds.length && st.every((r) => JSON.stringify(r.condition.initiatorDomains) === JSON.stringify(["deep.news.com"])));
const nested = R("standard", { "news.com": "strict", "sub.news.com": "basic" });
ok("a subdomain set lower under a Strict site keeps the stand-ins (review 6.2.1)",
  nested.length === conds.length && nested.every((r) => JSON.stringify(r.condition.initiatorDomains) === JSON.stringify(["news.com"]) &&
  JSON.stringify(r.condition.excludedInitiatorDomains) === JSON.stringify(["sub.news.com"])));
const ids = [...g, ...st].map((r) => r.id);
ok("ids stay inside 69900…69979 and never repeat", ids.every((i) => i >= 69900 && i < 69980) && new Set(R("strict", { "x.org": "strict", "y.org": "basic" }).map((r) => r.id)).size === 2 * conds.length);
// through the service worker, as the Settings page does it
const inRange = () => mock.dynamic().filter((r) => r.id >= 69900 && r.id < 69980);
await sendMessage(mock.listeners, { type: "setMode", mode: "strict" });
const after = inRange().length;
await sendMessage(mock.listeners, { type: "setMode", mode: "standard" });
ok(`Settings → Strict adds the blocks (${after}); back to Standard removes them`, after === conds.length && inRange().length === 0);
const bgSrc = readFileSync(join(ROOT, "background.js"), "utf8");
ok("the blocks are counted as our core rules in „Blocked on this page“", /id >= STRICT_STANDIN_BASE && id < STRICT_STANDIN_BASE \+ 2 \* STRICT_STANDIN_SPAN\) return "core"/.test(bgSrc));

// ---- ga.js twice on one page (gtag + gtm), a real tracker already there, a frozen dataLayer (review 6.2.1) ----
let once = 0;
const dl2 = [args("event", "conversion", { event_callback: () => { once++; } })];
const w4 = run({ dataLayer: dl2 }); run(w4);
w4.dataLayer.push(args("event", "x", { event_callback: () => { once++; } }));
ok("loaded twice: each callback runs once", once === 2);
const real = function () {}; real.loaded = true; real.getByName = () => ({ get: () => "real" });
const w5 = run({ ga: real });
ok("a working analytics.js (self-hosted) is left in place", w5.ga === real);
const frozen = Object.freeze([args("js", 1)]);
let threw = false;
try { run({ dataLayer: frozen }); } catch (e) { threw = true; }
ok("a frozen dataLayer does not make the stand-in throw", !threw);

done();
