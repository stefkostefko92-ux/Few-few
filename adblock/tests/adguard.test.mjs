// 6.2.3 — AdGuard Base (without EasyList) + AdGuard Social Media, built in as their own lists (GPL-3.0).
// Не са в `npm test` само по мрежа: всичко тук чете билда (rules/, scriptlets/, THIRD_PARTY_NOTICES.txt).
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { domainToASCII } from "node:url";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { ROOT, ok, done } from "./_harness.mjs";
import { readCosmeticSource } from "./_cosmetic.mjs";

const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const src = J("tools/lists.json").lists, cat = J("rules/lists.json");
const byId = (a, id) => a.find((e) => e.id === id);
const ctx = { SA_POLICY: { protectedHost: () => false }, domainToASCII, URL, console };
runInNewContext(readFileSync(join(ROOT, "lib", "abp2dnr.js"), "utf8"), ctx, { filename: "abp2dnr.js" });
const { convertCosmetic } = ctx.ABP2DNR;

// --- catalog: the list names are DATA (not messages), both on by default, GPL-3.0, the variant without EasyList
for (const id of ["ag-base", "ag-social"]) {
  const e = byId(src, id), c = byId(cat, id);
  ok(`${id}: bundled, on by default, GPL-3.0, own catalog title (no new UI string)`, e && e.delivery === "bundled" && e.default === "on" && e.license === "GPL-3.0" && !!e.title && c && c.ruleset === true);
  ok(`${id}: rules + cosmetics ship in the package`, existsSync(join(ROOT, "rules", `list_${id}.json`)) && existsSync(join(ROOT, "rules", `cosmetic_${id}.json`)));
}
ok("Base is AdGuard's variant WITHOUT EasyList (we ship EasyList ourselves)", /2_without_easylist\.txt$/.test(byId(src, "ag-base").urls[0]));
ok("the rest of Base is its own ruleset, off by default", byId(cat, "ag-base-more")?.default === "off" && byId(src, "ag-base").splitTo === "ag-base-more");

// --- notices: licence, authors, source, SHA-256, exact copy (GPL §6)
const notices = readFileSync(join(ROOT, "THIRD_PARTY_NOTICES.txt"), "utf8");
for (const [id, title] of [["ag-base", "AdGuard Base filter"], ["ag-social", "AdGuard Social Media filter"]]) {
  const m = notices.match(new RegExp("\\n" + title + "\\n((?: {2}[^\\n]*\\n)+)"));
  const b = m ? m[1] : "";
  ok(`${id}: notice block — GPL-3.0 + licence file, authors, Source, Retrieved, SHA-256, Exact copy`,
    /Licence: GPL-3\.0 — full text: licenses\/GPL-3\.0-only\.txt/.test(b) && /Authors \/ homepage: AdGuard — https:\/\/github\.com\/AdguardTeam\/AdguardFilters/.test(b) &&
    /Source: https:\/\/filters\.adtidy\.org\/extension\/ublock\/filters\//.test(b) && /Retrieved \d{4}-\d\d-\d\d/.test(b) && /[0-9a-f]{64}/.test(b) && /Exact copy/.test(b));
  const sha = (b.match(/: ([0-9a-f]{64})/) || [])[1], f = join(ROOT, "server", "sources", sha + ".txt.gz");
  ok(`${id}: the exact copy exists under its SHA-256 and says whose list it is`, !!sha && existsSync(f) &&
    createHash("sha256").update(gunzipSync(readFileSync(f))).digest("hex") === sha && /AdGuard/.test(gunzipSync(readFileSync(f)).toString("utf8", 0, 600)));
}
ok("the 'Base without EasyList' block does not claim EasyList's authors (it does not contain it)", !/AdGuard Base filter\n(?: {2}[^\n]*\n)*? {2}Authors[^\n]*EasyList/.test(notices));

// --- no AdGuard name/logo in anything a user or a store reviewer reads as OUR text (legal: no "from/approved by AdGuard")
const texts = readdirSync(join(ROOT, "_locales")).map((l) => readFileSync(join(ROOT, "_locales", l, "messages.json"), "utf8"));
const listing = existsSync(join(ROOT, "docs", "listing")) ? readdirSync(join(ROOT, "docs", "listing")).map((f) => readFileSync(join(ROOT, "docs", "listing", f), "utf8")) : [];
// (the migration text "moving from uBlock Origin, AdGuard or Adblock Plus?" names a product to import FROM — older, not ours to ban)
ok("no _locales message or store listing says our lists are AdGuard's / approved by AdGuard (list names live in the catalog data)",
  ![...texts, ...listing].some((t) => /AdGuard (Base|Social)|AdGuard (filter|list)s?\b|(approved|endorsed|certified|powered|made|built)\s+(by|with)\s+AdGuard|(includes?|bundles?)\s+AdGuard|by AdGuard/i.test(t)));
ok("no AdGuard logo/image in the package", !readdirSync(ROOT, { recursive: true }).some((f) => /adguard.*\.(png|webp|jpe?g|gif|ico)$/i.test(String(f))));

// --- budget: the network part stays inside what Chrome guarantees (the rules.test.mjs ceiling) and nothing is doubled
const rules = (id) => J(`rules/${id}.json`);
const key = (r) => JSON.stringify({ priority: r.priority, action: r.action, condition: r.condition });
const have = new Set(["easylist", "easyprivacy", "ad_rules", "youtube_rules", "removeparam", "surrogates", "headers", "privacy", "list_ubo", "list_plowe"].flatMap((id) => rules(id).map(key)));
ok("Base + Social carry no rule that an always-on ruleset already has (build-time deduplication)", ["list_ag-base", "list_ag-social", "list_ag-base-more"].every((id) => rules(id).every((r) => !have.has(key(r)))));
ok("default part of Base: ≤ the netCap of the catalog, and no exception rules (they ride with the rest)", rules("list_ag-base").length <= byId(src, "ag-base").netCap && rules("list_ag-base").every((r) => r.action.type === "block" || r.action.type === "redirect"));
ok("rule ids unique inside every AdGuard ruleset", ["list_ag-base", "list_ag-social", "list_ag-base-more"].every((id) => new Set(rules(id).map((r) => r.id)).size === rules(id).length));
ok("DNR safety: no AdGuard block rule can reach main_frame", ["list_ag-base", "list_ag-social", "list_ag-base-more"].every((id) => rules(id).every((r) => r.action.type !== "block" || !(r.condition.resourceTypes || []).includes("main_frame"))));

// --- cosmetics: every shipped selector passed selectorTextOk; the non-ASCII ones (LinkedIn/2ip :has-text) are in
const all = ["ag-base", "ag-social"].map((id) => readCosmeticSource(ROOT, id)); // 6.5: the parts in rules/cosmetic/<id>/
const specific = all.flatMap((c) => Object.entries(c.specific).flatMap(([h, v]) => v.map((s) => [h, s])));
const nonAscii = specific.filter(([, s]) => /[^\x20-\x7e]/.test(s));
ok(`${specific.length} specific selectors; ${nonAscii.length} non-ASCII ones, all :has-text(...) text only`, specific.length > 50000 && nonAscii.length >= 100 && nonAscii.every(([, s]) => /:has-text\(/.test(s)));
ok("a non-ASCII selector outside :has-text and an invisible (ZWJ/bidi) one are still refused",
  convertCosmetic("a.com##.реклама").specific.size === 0 && convertCosmetic("a.com##.x:has-text(/a‍b/)").specific.size === 0 && convertCosmetic("a.com##.x:has-text(/‮a/)").specific.size === 0);
ok("AdGuard's `:contains(...)` is read as `:has-text(...)`; `:-abp-contains` is not touched",
  [...convertCosmetic("a.com##p:contains(/Ad/)").specific.get("a.com")].join() === "p:has-text(/Ad/)" && ![...(convertCosmetic("a.com##p:-abp-contains(Ad)").specific.get("a.com") || [])].some((x) => /has-text/.test(x)));
// content.js runs a procedural operator inside :has(...) (6.2.3): AdGuard's rows of that shape (LinkedIn's 40-language "Sponsored"…)
// ship, except the few shapes it cannot run (a combinator after the :has(), a sibling `:has(+ …)`, an action inside) — the build
// asks content.js's own parser, so a row shipped here is a row the engine runs
{
  const src = readFileSync(join(ROOT, "content.js"), "utf8");
  const doc = { createElement: () => ({ querySelector(q) { if (/:has-text\(|\($|^\s*$/.test(q)) throw new SyntaxError(q); return null; } }) };
  const c = { document: doc, location: { pathname: "/", search: "" }, window: {}, XPathResult: {}, result: null };
  runInNewContext(`${src.slice(src.indexOf("// <proc-engine>"), src.indexOf("// </proc-engine>"))}\nresult = parseProcedural;`, c);
  const nested = specific.filter(([, x]) => /:has\((?:[^()]|\([^()]*\))*:(?:has-text|matches-css|upward|xpath)\(/.test(x));
  ok(`${nested.length} AdGuard rows with an operator inside :has(...) ship, and content.js runs every one of them`, nested.length >= 600 && nested.every(([, x]) => c.result(x)));
  ok("LinkedIn's `.feed-shared-update-v2:has(… :has-text(/Sponsored|Promoted|…/))` is among them", (all[0].specific["linkedin.com"] || []).some((x) => /^\.feed-shared-update-v2:has\(.*:has-text\(\/Sponsored\|Promoted\|/.test(x)));
}
ok("the one known-too-broad Reddit row (bare div[data-before-content]) is left out", !(all[0].specific["reddit.com"] || []).includes("div[data-before-content]"));
ok("4 platform rows from the audit are present (Reddit, Amazon, LinkedIn, Bing)", [["reddit.com", "shreddit-comment-tree-ad"], ["amazon.com", 'div[id^="sponsoredProducts"]'], ["linkedin.com", ".feeds > ol#feed-container > li[data-sponsored-sequence-number]"], ["bing.com", ".mmaAdCard"]]
  .every(([h, s]) => (all[0].specific[h] || []).includes(s)));
ok("no bare-tag or bare-attribute generic selector in the AdGuard generic CSS (indexable blocks only)", all.every((c) => !/[{,]\s*(?:div|span|a|body|\*)\s*[,}]/.test(c.css)));

// --- scriptlets: AdGuard's `ublock` build is uBO syntax; they ride the same validated data as uBO's
const ubo = readFileSync(join(ROOT, "scriptlets", "list_ubo.txt"), "utf8");
ok("scriptlet data names its sources (uBO + AdGuard, GPL-3.0) and carries AdGuard's directives", /AdGuard Base and AdGuard Social Media \(all GPL-3\.0\)/.test(ubo) && /^(?:[^#\n]+)##\+js\(set-constant/m.test(ubo));
ok("a global (host-less) directive from a list never reaches the data", !/^##\+js\(/m.test(ubo));
ok("AdGuard's own ytInitialPlayerResponse hooks for youtube.com are not in the data (youtube_main.js owns www.youtube.com)",
  !ubo.split("\n").some((l) => /^(?:[^#]*,)?(?:www\.)?youtube\.com(?:,[^#]*)?##\+js\(set-constant, ytInitialPlayerResponse/.test(l) && !l.startsWith("www.youtube.com##")));
done();
