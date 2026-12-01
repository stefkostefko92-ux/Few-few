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

done();
