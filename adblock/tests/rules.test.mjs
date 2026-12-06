// DNR правила + manifest: структурна валидност, никой block не достига main_frame,
// бюджет, RULESET_IDS ↔ manifest синхрон, service worker санитизация.
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, done, loadBackground } from "./_harness.mjs";

const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
const VALID_TYPES = new Set(["main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object",
  "xmlhttprequest", "ping", "csp_report", "media", "websocket", "webtransport", "webbundle", "other"]);

let structural = true, reachMain = 0, blocks = 0, enabledTotal = 0;
for (const rr of manifest.declarative_net_request.rule_resources) {
  const rules = JSON.parse(readFileSync(join(ROOT, rr.path), "utf8"));
  const ids = new Set();
  for (const r of rules) {
    if (ids.has(r.id) || !r.action?.type) structural = false;
    ids.add(r.id);
    const c = r.condition || {};
    for (const t of c.resourceTypes || []) if (!VALID_TYPES.has(t)) structural = false;
    if (r.action.type === "block") {
      blocks++;
      const reaches = (c.resourceTypes || []).includes("main_frame") ||
        (!c.resourceTypes && c.excludedResourceTypes && !c.excludedResourceTypes.includes("main_frame"));
      if (reaches) reachMain++;
    }
  }
  if (rr.enabled) enabledTotal += rules.length;
}
ok("rules: every ruleset structurally valid (unique ids, valid types, action)", structural);
ok(`rules: 0 of ${blocks} block rules reach main_frame (navigation never blocked)`, reachMain === 0);
ok(`rules: enabled static budget ${enabledTotal} < 30000`, enabledTotal < 30000);

const bgSrc = readFileSync(join(ROOT, "background.js"), "utf8");
const codeIds = JSON.parse(bgSrc.match(/const RULESET_IDS = (\[[^\]]+\])/)[1]);
const manIds = manifest.declarative_net_request.rule_resources.map((r) => r.id);
// Filter lists: one ruleset per bundled list in rules/lists.json, named list_<id>,
// enabled at runtime (never in the manifest) — the code derives them from the catalog.
const catalog = JSON.parse(readFileSync(join(ROOT, "rules", "lists.json"), "utf8"));
const listIds = catalog.filter((e) => e.delivery === "bundled" && e.ruleset !== false).map((e) => "list_" + e.id);
ok("rules: RULESET_IDS (code) + list_<id> (catalog) ↔ manifest rule_resources in sync",
  [...codeIds, ...listIds].sort().join() === [...manIds].sort().join());
ok("rules: list rulesets are off in the manifest (the service worker decides)",
  manifest.declarative_net_request.rule_resources.filter((r) => r.id.startsWith("list_")).every((r) => r.enabled === false));
// Default budget: what a new user gets — manifest-enabled + default-on lists + the
// largest regional list the browser language can switch on. Chrome guarantees 30k.
const size = (id) => JSON.parse(readFileSync(join(ROOT, "rules", id.replace(/^list_/, "list_") + ".json"), "utf8")).length;
const defaultOn = catalog.filter((e) => e.delivery === "bundled" && e.ruleset !== false && e.default === "on").reduce((n, e) => n + size("list_" + e.id), 0);
const worstLang = Math.max(0, ...catalog.filter((e) => e.delivery === "bundled" && e.ruleset !== false && e.default === "lang").map((e) => size("list_" + e.id)));
ok(`rules: default static budget ${enabledTotal} + ${defaultOn} (default lists) + ${worstLang} (largest regional) < 30000`, enabledTotal + defaultOn + worstLang < 30000);
// 6.2.3 AdGuard Base + Social: the network part of what a new user gets (no regional list) keeps ≥ 3000 rules of
// Chrome's 30 000 free for the lists a user turns on; the worst case (largest regional list) is the check above.
ok(`rules: default-on static rules ${enabledTotal + defaultOn} leave ≥ 3000 of 30000 free`, enabledTotal + defaultOn <= 27000);
ok(`rules: default + largest regional keeps ≥ 100 free (${30000 - enabledTotal - defaultOn - worstLang}) — weekly list growth fails here, not in users' Chrome`, enabledTotal + defaultOn + worstLang <= 29900);
ok("rules: declared rulesets ≤ 100 and enabled by default (+ the largest regional) ≤ 50 (Chrome MAX_NUMBER_OF_[ENABLED_]STATIC_RULESETS)",
  manifest.declarative_net_request.rule_resources.length <= 100 &&
  manifest.declarative_net_request.rule_resources.filter((r) => r.enabled).length + catalog.filter((e) => e.delivery === "bundled" && e.ruleset !== false && e.default === "on").length + 1 <= 50);
ok("rules: the rest of AdGuard Base (ag-base-more) is a separate ruleset, off by default",
  catalog.some((e) => e.id === "ag-base-more" && e.default === "off") && size("list_ag-base-more") > 0);
ok("rules: every bundled list has its cosmetics file", catalog.filter((e) => e.delivery === "bundled").every((e) => { try { readFileSync(join(ROOT, "rules", `cosmetic_${e.id}.json`)); return true; } catch { return false; } }));
// Settings links to it and CC BY-SA / GPL / MIT ask for attribution: it must exist and name
// every list whose rules we redistribute (5.1.0 shipped a build without it for a while).
const noticesPath = join(ROOT, "THIRD_PARTY_NOTICES.txt");
const notices = existsSync(noticesPath) ? readFileSync(noticesPath, "utf8") : "";
ok("notices: THIRD_PARTY_NOTICES.txt names every bundled list with its licence",
  !!notices && JSON.parse(readFileSync(join(ROOT, "tools", "lists.json"), "utf8")).lists.filter((e) => e.delivery === "bundled" && !e.selectors && !e.splitTo_of).every((e) => notices.includes(`${e.title}\n  Licence: ${e.license}`)));
{
  const files = [...notices.matchAll(/licenses\/[\w.-]+\.txt/g)].map((m) => m[0]);
  ok("notices: every licence text it points to ships in licenses/ (GPL/CC BY-SA/MPL/Apache/MIT ask for it)", files.length > 10 && files.every((f) => existsSync(join(ROOT, f))));
  ok("notices: says what was changed and where the unmodified source is", /What we changed/.test(notices) && /SHA-256/.test(notices) && !/content otherwise unchanged/.test(notices));
  // GPL/AGPL §6(d), MPL-2.0 §3.2: the exact text each bundled list was compiled from is published
  // (server/sources/<sha256>.txt.gz, copied by the deploy without --delete) — not just "on request".
  const { gunzipSync } = await import("node:zlib");
  const { createHash } = await import("node:crypto");
  // URLhaus is data under abuse.ch's own terms (no source to provide, republishing restricted): never archived.
  const allBlocks = notices.split("\n\n").map((b) => b.replace(/^\n+/, "")).filter((b) => /\n  Retrieved /.test(b));
  const urlhaus = allBlocks.find((b) => b.startsWith("URLhaus (abuse.ch)\n"));
  ok("notices: URLhaus is listed, never republished from our site", !!urlhaus && !/Exact copy/.test(urlhaus));
  const blocks = allBlocks.filter((b) => b !== urlhaus);
  const srcDir = join(ROOT, "server", "sources");
  const archived = existsSync(srcDir) ? readdirSync(srcDir).filter((f) => f.endsWith(".txt.gz")) : [];
  const bad = [];
  for (const b of blocks) {
    const sha = (b.match(/SHA-256[^:]*: ([0-9a-f]{64})/) || [])[1];
    const url = (b.match(/Exact copy of that text \(gzip\): (\S+)/) || [])[1];
    if (!sha || url !== `https://adblock.carbonstealth.eu/sources/${sha}.txt.gz`) { bad.push(b.split("\n")[0] + ": no exact copy"); continue; }
    const f = join(srcDir, sha + ".txt.gz");
    if (!existsSync(f)) { bad.push(b.split("\n")[0] + ": file missing"); continue; }
    if (createHash("sha256").update(gunzipSync(readFileSync(f))).digest("hex") !== sha) bad.push(b.split("\n")[0] + ": archived text differs from its SHA-256");
  }
  ok(`notices: every bundled list has its exact source text published by SHA-256 (${blocks.length} lists${bad.length ? "; " + bad.slice(0, 4).join(" | ") : ""})`, blocks.length >= 30 && bad.length === 0);
  const named = new Set(blocks.map((b) => (b.match(/sources\/([0-9a-f]{64}\.txt\.gz)/) || [])[1]));
  ok(`server/sources holds only the texts this version names (${archived.length} files)`, archived.length > 0 && archived.every((f) => named.has(f)));
  ok("notices: every bundled list points to a licence text or the author's recorded terms", blocks.every((b) => /full text: licenses\//.test(b)));
  ok("notices: Peter Lowe's list carries the author's terms; EasyList Thailand its copyright line (Apache-2.0 §4(c))",
    /Peter Lowe's ad and tracking server list\n  Licence: [^\n]*licenses\/PeterLowe-terms\.txt/.test(notices) && /EasyList Thailand\n  Licence: Apache-2\.0[^\n]*\n  Copyright: Copyright 2016-2017 EasyList Thailand/.test(notices));
  const deploy = readFileSync(join(ROOT, "..", "deploy", "autodeploy.sh"), "utf8");
  ok("deploy copies server/sources/ to the site without --delete (older versions' texts stay)", /rsync -a "\$d\/sources\/" "\$ADBLOCK_WWW\/sources\/"/.test(deploy) && !/rsync[^\n]*--delete[^\n]*sources/.test(deploy));
}
{
  const slots = catalog.filter((e) => e.delivery === "remote").map((e) => e.slot);
  ok("rules: every author-hosted list owns a fixed, unique dynamic-rule slot (0..3)", slots.every((n) => Number.isInteger(n) && n >= 0 && n < 4) && new Set(slots).size === slots.length);
}
ok("rules: remote lists carry an https URL and are never bundled", catalog.filter((e) => e.delivery === "remote").every((e) => /^https:\/\//.test(e.url) && !manIds.includes("list_" + e.id)));
ok("manifest: MV3, CSP strict, scripting present, no externally_connectable",
  manifest.manifest_version === 3 && /script-src 'self'/.test(manifest.content_security_policy?.extension_pages || "") &&
  manifest.permissions.includes("scripting") && !("externally_connectable" in manifest));
ok("package: scriptlets/main.js exists (dynamically registered, must ship)", existsSync(join(ROOT, "scriptlets", "main.js")));

// service worker: sanitizeConfig / safeSelector
const bg = loadBackground({ exports: "remoteRuleSafe" });
const cfg = bg.sanitizeConfig({ version: 7, blockDomains: ["||ads.example.com^", "youtube.com", "bad host"], cosmetic: [".ad", "input[type=password]", "[autocomplete*=cc-]", "html *", ".sponsored-box"],
  scriptlets: [
    { h: "Example.com", n: "aopr", a: ["adBlock"] }, { h: "", n: "set", a: ["x", "true"] },
    { h: "s.com", n: "remove-cookie", a: ["/x/"] }, { h: "s.com", n: "set-cookie", a: ["c", "accepted"] },
    { h: "s.com", n: "set-cookie", a: ["sid", "stolen"] }, { h: "youtube.com", n: "set", a: ["x", "true"] },
    { h: "s.com", n: "__proto__", a: ["x"] }, { h: "s.com", n: "trusted-replace-fetch-response", a: ["a", "b"] },
  ] });
ok("bg: blockDomains normalised, protected/invalid dropped", cfg.blockDomains.length === 1 && cfg.blockDomains[0] === "ads.example.com");
ok("bg: cosmetic guards (form/password/cc/universal) applied", cfg.cosmetic.join() === ".ad,.sponsored-box");
ok("bg: filters.json can never carry scriptlets — the key is dropped, only data survives", !("scriptlets" in cfg));
ok("bg: safeSelector refuses stylesheet escapes and the page itself as target",
  [".x{background:url(//t.example/b)}", ".y;", ".ad\\", ".a /* c", "body.x", ".a, body", "html > body:not(.a)", "body:has(.x)", ":root.x"].every((x) => !bg.safeSelector(x)) &&
  ["body.x .ad", ".ad-body", "html .ad", "#bodyx", ".tbody-ad"].every((x) => bg.safeSelector(x)));
ok("bg: safeSelector policy", bg.safeSelector(".ad-slot") && !bg.safeSelector("[type^=pass]") && !bg.safeSelector("div") && !bg.safeSelector(":not(#x)"));
ok("bg: parseUserDomains never blocks protected hosts", bg.parseUserDomains("||ads.x.com^\nyoutube.com\n! c\nnot a domain").join() === "ads.x.com");

// Сурогати: всеки redirect сочи към съществуващ ресурс; privacy: Set-Cookie strip; chunk-нати live правила
const surrogates = JSON.parse(readFileSync(join(ROOT, "rules", "surrogates.json"), "utf8"));
ok("surrogates: every redirect target exists under resources/ and beats block priority",
  surrogates.every((r) => r.action.type === "redirect" && r.priority > 1 && existsSync(join(ROOT, r.action.redirect.extensionPath.replace(/^\//, "")))));
ok("surrogates: IMA SDK, comScore and Outbrain are covered", ["ima3.js", "scorecardresearch.js", "outbrain.js"].every((f) => surrogates.some((r) => r.action.redirect.extensionPath.endsWith("/" + f))));
const privacy = JSON.parse(readFileSync(join(ROOT, "rules", "privacy.json"), "utf8"));
const strip = privacy.find((r) => r.action.type === "modifyHeaders");
ok("privacy: third-party Set-Cookie strip rule present, never main_frame",
  !!strip && strip.action.responseHeaders.some((h) => h.header === "set-cookie" && h.operation === "remove") && strip.condition.domainType === "thirdParty" && !(strip.condition.resourceTypes || []).includes("main_frame") && strip.condition.requestDomains.length >= 20);
const many = Array.from({ length: 20500 }, (_, i) => `d${i}.example`);
const live = bg.domainBlockRules(many, 100000, 20000);
ok("live rules: 20 000 domains → 20 chunked rules, ids 100000..100019, ≤1000 each, never main_frame",
  live.length === 20 && live[0].id === 100000 && live[19].id === 100019 && live.every((r) => r.condition.requestDomains.length <= 1000 && !r.condition.resourceTypes.includes("main_frame") && r.action.type === "block") && live.reduce((n, r) => n + r.condition.requestDomains.length, 0) === 20000);
ok("user rules: cap 2000 → 2 rules from 80000; empty → none", bg.domainBlockRules(many, 80000, 2000).length === 2 && bg.domainBlockRules([], 80000, 2000).length === 0);

const popupHosts = JSON.parse(readFileSync(join(ROOT, "rules", "popup_hosts.json"), "utf8"));
const countsJson = JSON.parse(readFileSync(join(ROOT, "rules", "counts.json"), "utf8"));
ok("counts.json carries popupHosts == popup_hosts.json length (health card reads it)", countsJson.popupHosts === popupHosts.length && popupHosts.length > 0);
ok("popup hosts: >1000 clean domains from EasyList $popup, none protected", popupHosts.length > 1000 && popupHosts.every((h) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h)) && !popupHosts.some((h) => /(^|\.)(youtube|google|googleapis|gstatic)\.com$/.test(h)));
ok("popup hosts are baked into shipped main.js", readFileSync(join(ROOT, "scriptlets", "main.js"), "utf8").includes(JSON.stringify(popupHosts.slice(0, 3)).slice(0, -1)));

// Author-hosted lists are unsigned third-party data: only plain block/allow survive.
{
  const r = (type, cond = {}) => ({ id: 1, priority: 1, action: { type, redirect: type === "redirect" ? { extensionPath: "/resources/noop.js" } : undefined }, condition: { urlFilter: "||x.com^", ...cond } });
  ok("remote lists: block/allow kept; redirect, modifyHeaders, allowAllRequests, main_frame dropped",
    bg.remoteRuleSafe(r("block")) && bg.remoteRuleSafe(r("allow")) && bg.remoteRuleSafe(r("block", { excludedResourceTypes: ["image", "main_frame"] })) &&
    !bg.remoteRuleSafe(r("redirect")) && !bg.remoteRuleSafe(r("modifyHeaders")) && !bg.remoteRuleSafe(r("allowAllRequests")) &&
    !bg.remoteRuleSafe(r("block", { resourceTypes: ["main_frame"] })) && !bg.remoteRuleSafe(r("block", { excludedResourceTypes: ["image"] })));
}

// Anti-adblock bait: the global uBO XHR redirects to ad networks keep working only for
// real ad resources (what detectors fetch); anything else to those networks is blocked.
{
  const ubo = JSON.parse(readFileSync(join(ROOT, "rules", "list_ubo.json"), "utf8"));
  const nets = /(^|\.)(doubleclick\.net|googlesyndication\.com)$/;
  const global = ubo.filter((r) => r.action.type === "redirect" && !r.condition.initiatorDomains && (r.condition.requestDomains || []).some((d) => nets.test(d)));
  const re = global.length ? new RegExp(global[0].condition.regexFilter || "$^") : null;
  ok("ubo: global ad-network XHR redirects are narrowed to bait paths (adsbygoogle.js, gpt.js, /pagead/id)",
    global.length > 0 && global.every((r) => r.condition.regexFilter && r.condition.requestDomains.every((d) => nets.test(d))) &&
    re.test("https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js") && re.test("https://securepubads.g.doubleclick.net/tag/js/gpt.js") &&
    !re.test("https://stats.g.doubleclick.net/fakepage.html"));
  const ad = JSON.parse(readFileSync(join(ROOT, "rules", "ad_rules.json"), "utf8")).find((r) => r.id === 238);
  ok("ad_rules: third-party tracker rule covers ads.youtube.com, Yahoo/Yandex/X/Huawei ad hosts — never first-party",
    ad.condition.domainType === "thirdParty" && ["ads.youtube.com", "gemini.yahoo.com", "adtech.yahooinc.com", "metrika.yandex.ru", "ads-api.twitter.com", "grs.hicloud.com"].every((d) => ad.condition.requestDomains.includes(d)));
}

// YouTube's own content pings must go out: a player that never reports playing is a strike signal.
{
  const yt = JSON.parse(readFileSync(join(ROOT, "rules", "youtube_rules.json"), "utf8"));
  const blocks = yt.filter((r) => r.action.type === "block").map((r) => r.condition.urlFilter || "");
  ok("youtube_rules: never block /ptracking (content playback) or ALL of /api/stats/atr — only ad endpoints",
    !blocks.some((f) => /ptracking|stats\/atr|stats\/qoe|stats\/watchtime|log_event/.test(f)) && blocks.some((f) => /stats\/ads/.test(f)));
}

// Breakage fix: EasyPrivacy's ||facebook.com/platform/plugin/page/logging/ made the Facebook
// Page Plugin throw for logged-in visitors (posts never load on any site that embeds it).
{
  const ad = JSON.parse(readFileSync(join(ROOT, "rules", "ad_rules.json"), "utf8"));
  const ep = JSON.parse(readFileSync(join(ROOT, "rules", "easyprivacy.json"), "utf8"));
  const fix = ad.find((r) => r.action.type === "allow" && r.condition.urlFilter === "||facebook.com/platform/plugin/page/logging/");
  const topBlock = Math.max(...ep.filter((r) => r.action.type === "block").map((r) => r.priority || 1));
  ok("ad_rules: the Facebook Page Plugin's logging is allowed from Facebook's own frame only, above every EasyPrivacy block",
    !!fix && fix.priority > topBlock && JSON.stringify(fix.condition.initiatorDomains) === JSON.stringify(["facebook.com"]) &&
    !fix.condition.resourceTypes.includes("main_frame") && !fix.condition.resourceTypes.includes("script"));
}

done();
