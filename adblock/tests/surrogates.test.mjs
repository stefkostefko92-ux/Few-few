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

// ---- Strict (6.2.1): the stand-ins give way to an outright block; the video SDK keeps its stand-in ----
const { makeChrome, sendMessage } = await import("./_chrome.mjs");
const { loadBackground } = await import("./_harness.mjs");
const mock = makeChrome({ storage: { enabled: true, features: {}, allowlist: [], mode: "standard", siteModes: {} } });
const bg = loadBackground({ chrome: mock.chrome, exports: "strictStandinRules, STANDIN_HOSTS" });
const sur = JSON.parse(readFileSync(join(ROOT, "rules", "surrogates.json"), "utf8"));
const hostOf = (f) => f.replace(/^\|\|/, "").split("/")[0].replace(/^www\./, "");
const covered = (h) => bg.STANDIN_HOSTS.some((s) => h === s || h.endsWith("." + s));
const notCovered = sur.map((r) => hostOf(r.condition.urlFilter)).filter((h) => !covered(h));
ok(`Strict covers every stand-in host but the video SDK (left: ${[...new Set(notCovered)].join(", ")})`,
  JSON.stringify([...new Set(notCovered)]) === JSON.stringify(["imasdk.googleapis.com"]));
const prio = Math.max(...sur.map((r) => r.priority));
const R = (m, sm) => bg.strictStandinRules(m, sm);
ok("Standard / Basic with no site set to Strict: no rule (the stand-ins answer as before)", R("standard", {}).length === 0 && R("basic", { "a.com": "basic" }).length === 0);
const g = R("strict", {});
ok("global Strict: one script block over the stand-ins (priority above the redirect, far below the allowlist)",
  g.length === 1 && g[0].priority === prio + 1 && g[0].priority < 10 && g[0].action.type === "block" && g[0].condition.resourceTypes.join() === "script");
const mixed = R("strict", { "news.com": "basic", "shop.com": "standard", "deep.news.com": "strict" });
ok("global Strict: sites set lower keep the stand-ins; a Strict site under them gets its own rule",
  JSON.stringify(mixed[0].condition.excludedInitiatorDomains.sort()) === JSON.stringify(["news.com", "shop.com"]) &&
  JSON.stringify(mixed[1].condition.initiatorDomains) === JSON.stringify(["deep.news.com"]));
const one = R("standard", { "x.org": "strict" });
ok("a single site at Strict under Standard: only that site", one.length === 1 && JSON.stringify(one[0].condition.initiatorDomains) === JSON.stringify(["x.org"]));
// through the service worker, as the Settings page does it
await sendMessage(mock.listeners, { type: "setMode", mode: "strict" });
const after = mock.dynamic().filter((r) => r.id === 69990 || r.id === 69991);
await sendMessage(mock.listeners, { type: "setMode", mode: "standard" });
const back = mock.dynamic().filter((r) => r.id === 69990 || r.id === 69991);
ok("Settings → Strict adds the rule; back to Standard removes it", after.length === 1 && after[0].id === 69990 && back.length === 0);
const bgSrc = readFileSync(join(ROOT, "background.js"), "utf8");
ok("the stand-in rules are counted as our core rules in „Blocked on this page“",
  /id === STRICT_STANDIN_RULE_ID \|\| id === STRICT_STANDIN_SITES_RULE_ID\) return "core"/.test(bgSrc));

done();
