// tools/live_filters.mjs — ежедневните филтри на сървъра: кои домейни влизат в публичния filters.json, колко стоят и
// какво става, когато листа не се свали. Без мрежа: листите са фикстури, пълнежът им — домейни от самия пакет.
// Изходът минава и през истинския sanitizeConfig на service worker-а: каквото той реже, не бива да се публикува.
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { ROOT, ok, done } from "./_harness.mjs";
import { KEEP_DAYS, LISTS, MAX_DOMAINS, MAX_NEW, check, compose, loadEngine, packaged, plan, readLists, signedFor, update } from "../tools/live_filters.mjs";

const DAY = 86400000, T0 = Date.parse("2026-12-21T06:00:00Z");
const { policy, conv } = loadEngine(ROOT);
const inPackage = packaged(ROOT);
const base = JSON.parse(readFileSync(join(ROOT, "server", "filters.json"), "utf8"));
const at = (days) => T0 + days * DAY;
const run = (block, o = {}) => plan({ block: new Set(block), allowed: new Set(o.allowed), inPackage: new Set(o.inPackage), policy, state: o.state, now: o.now ?? T0, accept: o.accept });

// --- четенето на листа: само „||домейн^“ без условия
{
  const r = readLists(["||plain-ad.com^\n||third-ad.com^$third-party\n||path-ad.com/x.js\n||only-on.com^$domain=site.com\nsite.com##.ad\n@@||good.com^\n@@||cdn.mixed.com/lib.js$script\n||gone.com^\n", "||gone.com^$badfilter\n||second.net^\n"], conv);
  ok("lists: only a bare ||domain^ is taken; a rule with options or a path never is", [...r.block].sort().join() === "plain-ad.com,second.net");
  ok("lists: $badfilter in one list cancels the rule of another", !r.block.has("gone.com"));
  ok("lists: every @@ exception is noted, whatever its options", r.allowed.has("good.com") && r.allowed.has("cdn.mixed.com"));
}

// --- какво е вече в пакета
{
  const json = (f) => JSON.parse(readFileSync(join(ROOT, f), "utf8"));
  const first = (f) => json(f).find((r) => r.action.type === "block" && Object.keys(r.condition).join() === "requestDomains").condition.requestDomains[0];
  ok("package: the lists the service worker turns on by default count too (they are off in the manifest)", inPackage.has(first("rules/list_ubo.json")) && inPackage.has(first("rules/easylist.json")));
}

// --- планът
{
  const r = run(["new-ad.com", "sub.new-ad.com", "old.com", "a.old.com", "youtube.com", "x.googlevideo.com", "evil.github.io", "github.io", "co.uk", "shop.com", "cdn.shop2.com", "shop3.com", "not a domain", "1.2.3.4"],
    { inPackage: ["old.com"], allowed: ["shop.com", "shop2.com", "img.shop3.com"] });
  ok("plan: a new domain goes in; its own subdomain is redundant", r.domains.includes("new-ad.com") && !r.domains.includes("sub.new-ad.com"));
  ok("plan: nothing the package already blocks, directly or through a parent", !r.domains.includes("old.com") && !r.domains.includes("a.old.com"));
  ok("plan: protected hosts, shared hosting and public suffixes never go in", !["youtube.com", "x.googlevideo.com", "github.io", "co.uk"].some((d) => r.domains.includes(d)));
  ok("plan: one bad site on shared hosting does", r.domains.includes("evil.github.io"));
  ok("plan: no domain with an exception for it, its parent or its subdomain", !["shop.com", "cdn.shop2.com", "shop3.com"].some((d) => r.domains.includes(d)));
  ok("plan: nothing that is not a domain name", r.domains.every((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) && r.domains.length === 2);
}
{
  const d1 = run(["a.com", "b.com"]);
  ok("plan: first run — everything counts as new", d1.fresh === 2 && d1.seen["a.com"] === "2026-12-21");
  const later = run(["a.com", "b.com", "c.com"], { state: d1, now: at(40) });
  ok("plan: while the package lacks it, a domain stays — also after 40 days", later.domains.join() === "a.com,b.com,c.com" && later.fresh === 1);
  const cov = run(["a.com", "b.com"], { state: later, now: at(41), inPackage: ["a.com"] });
  ok("plan: in the new package → still sent (older versions do not have it)", cov.domains.join() === "a.com,b.com" && cov.covered["a.com"] === "2027-01-31");
  const still = run(["a.com", "b.com"], { state: cov, now: at(41 + KEEP_DAYS - 1), inPackage: ["a.com"] });
  const out = run(["a.com", "b.com"], { state: still, now: at(41 + KEEP_DAYS), inPackage: ["a.com"] });
  ok(`plan: … for ${KEEP_DAYS} days, then it goes and does not come back`, still.domains.includes("a.com") && out.domains.join() === "b.com" && run(["a.com", "b.com"], { state: out, now: at(70), inPackage: ["a.com"] }).domains.join() === "b.com");
  ok("plan: a domain the list authors removed goes at once (their false positive)", run(["b.com"], { state: d1, now: at(1) }).domains.join() === "b.com");
  ok("plan: an exception that appears later removes the domain", run(["a.com", "b.com"], { state: d1, now: at(1), allowed: ["a.com"] }).domains.join() === "b.com");
}
{
  const many = Array.from({ length: MAX_DOMAINS + 50 }, (_, i) => `n${i}.com`);
  const st = run(["old-one.com"], { now: at(-3) });
  const r = run(["old-one.com", ...many], { state: st, accept: true });
  ok(`plan: at most ${MAX_DOMAINS} domains, the oldest are the ones left out`, r.domains.length === MAX_DOMAINS && !r.domains.includes("old-one.com"));
  ok(`plan: more than ${MAX_NEW} new ones in one go is refused until a person accepts them`, run(many, { state: st }).tooMany === true && r.tooMany === false);
}

// --- версията: само нагоре, под границата на разширението
{
  const c1 = compose({ base, domains: ["a.com"], sources: [], state: null, now: T0 });
  ok("version: YYYYMMDD00 on the first run of a day", c1.version === 2026122100 && c1.config.updated === "2026-12-21");
  const st = { version: c1.version, hash: c1.hash };
  ok("version: the same content → no new version, even if the sources' hashes changed", compose({ base, domains: ["a.com"], sources: [{ sha256: "x" }], state: st, now: at(1) }).changed === false);
  ok("version: grows within the day and never goes back when the clock does", compose({ base, domains: ["b.com"], sources: [], state: st, now: T0 }).version === 2026122101 && compose({ base, domains: ["b.com"], sources: [], state: st, now: at(-9) }).version === 2026122101);
  ok("version: a new server without state continues from the published file", compose({ base, domains: ["b.com"], sources: [], state: null, now: T0, floor: 2026122107 }).version === 2026122108);
  let threw = false;
  try { compose({ base, domains: [], sources: [], state: { version: 9999999999, hash: "" }, now: T0 }); } catch { threw = true; }
  ok("version: past the extension's limit → an error, not a file every client refuses", threw);
}

// --- цялото пускане, с истинския пакет
const dir = mkdtempSync(join(tmpdir(), "sa-live-"));
const pad = [...inPackage].slice(0, 20000);
const lists = (extra = [], short = -1) => LISTS.map((l, i) => (i === short ? "||cut.com^" : pad.slice(0, l.min).map((d) => `||${d}^`).join("\n") + "\n" + (i === 0 ? extra.map((d) => `||${d}^`).join("\n") : "")));
const go = (texts, o = {}) => update({ root: ROOT, stateDir: join(dir, o.dir || "s"), texts: async () => { if (texts instanceof Error) throw texts; return texts; }, now: o.now ?? T0, accept: o.accept, current: o.current });
const file = (d = "s") => JSON.parse(readFileSync(join(dir, d, "filters.json"), "utf8"));
const state = (d = "s") => JSON.parse(readFileSync(join(dir, d, "state.json"), "utf8"));
{
  const r1 = await go(lists(["fresh-ad.example.com", "another-ad.net"]));
  const f1 = file();
  ok("run: the new domains and nothing the package has", r1.error === "" && f1.blockDomains.join() === "another-ad.net,fresh-ad.example.com");
  ok("run: the manual fields come from server/filters.json unchanged", ["cosmetic", "youtube"].every((k) => JSON.stringify(f1[k]) === JSON.stringify(base[k])));
  ok("run: attribution and the exact source of every list are in the file", /EasyList/.test(f1.attribution) && /GPL-3\.0/.test(f1.attribution) && f1.sources.length === LISTS.length && f1.sources.every((s) => /^[0-9a-f]{64}$/.test(s.sha256) && s.url && s.license));
  const r2 = await go(lists(["another-ad.net", "fresh-ad.example.com"]), { now: T0 + 43200000 });
  ok("run: nothing new → the same version", !r2.changed && file().version === f1.version);

  const gone = await go(new Error("easylist: HTTP 503"), { now: at(1) });
  ok("run: a list that does not download keeps the last domains and remembers why", /503/.test(gone.error) && file().version === f1.version && state().domains.length === 2 && state().ok === T0 + 43200000);
  const cut = await go(lists(["third-ad.org"], 1), { now: at(1) });
  ok("run: a cut list is refused whole — half a list would drop domains", /easyprivacy/.test(cut.error) && file().blockDomains.length === 2);
  const flood = await go(lists(Array.from({ length: MAX_NEW + 1 }, (_, i) => `flood${i}.com`)), { now: at(1) });
  ok("run: a flood of new domains is refused", /adblock-filters-accept/.test(flood.error) && file().blockDomains.length === 2);
  const back = await go(lists(["third-ad.org", "another-ad.net", "fresh-ad.example.com"]), { now: at(2) });
  ok("run: the next good download clears the error and raises the version", back.error === "" && file().version === 2026122300 && file().blockDomains.length === 3);

  rmSync(join(dir, "s", "filters.json"));
  await go(lists(["third-ad.org", "another-ad.net", "fresh-ad.example.com"]), { now: at(2) });
  ok("run: a lost file is written again with a higher version", file().version === 2026122301 && file().blockDomains.length === 3);

  const first = await go(new Error("offline"), { dir: "n" });
  ok("run: first run without network — the manual fields still go out (the emergency stop must reach people)", first.error === "offline" && file("n").blockDomains.join() === base.blockDomains.join() && state("n").ok === 0);

  // истинският клиент
  const bg = readFileSync(join(ROOT, "background.js"), "utf8");
  const cut1 = (name) => { const i = bg.indexOf(name); return bg.slice(i, bg.indexOf("\n}\n", i) + 2); };
  const ctx = { SA_POLICY: policy };
  runInNewContext([/const LIVE_RULE_MAX = \d+;/.exec(bg)[0], "const isProtected = (d) => SA_POLICY.protectedHost(d);", bg.slice(bg.indexOf("const strArr ="), bg.indexOf("// Scriptlet directives are NEVER")), /const SEARCH_SELECTOR_RE = .*;/.exec(bg)?.[0] || "", cut1("function sanitizeConfig("), "this.out = sanitizeConfig;"].join("\n"), ctx);
  const seen = ctx.out(file());
  ok("client: sanitizeConfig keeps every published domain and the version", seen.blockDomains.length === 3 && seen.version === file().version);
}

// --- последната врата преди подписа
{
  const good = file();
  const bad = (o) => check({ ...good, ...o }, policy, base, at(2));
  ok("check: a generated file passes", check(good, policy, base, at(2)) === "");
  ok("check: an unknown key is refused", /scriptlets/.test(bad({ scriptlets: [] })));
  ok("check: the generator cannot change a manual field", /cosmetic/.test(bad({ cosmetic: ["body"] })) && /youtube/.test(bad({ youtube: { ...base.youtube, noShapes: true } })));
  ok("check: a protected host or not a domain is refused", bad({ blockDomains: ["youtube.com"] }) !== "" && bad({ blockDomains: ["a.com/x"] }) !== "" && bad({ blockDomains: [{}] }) !== "");
  ok("check: a version from the future is refused — signed once, it would lock every client out of later updates",
    check({ ...good, version: 9999999999 }, policy, base, at(2)) !== "" && check({ ...good, version: 2026122500 }, policy, base, at(2)) !== "" && check({ ...good, version: 2026122499 }, policy, base, at(2)) === "");
  ok("check: too many domains or a version out of range is refused", bad({ blockDomains: Array(MAX_DOMAINS + 1001).fill("a.com") }) !== "" && bad({ version: 1e10 }) !== "" && bad({ version: 1.5 }) !== "");

  const k = generateKeyPairSync("ed25519"), other = generateKeyPairSync("ed25519");
  const raw = k.publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
  mkdirSync(join(dir, "app"));
  writeFileSync(join(dir, "app", "background.js"), `const SIG_PUBKEYS_B64 = ["${"A".repeat(43)}=", "${raw}"]; // keys\n`);
  const bytes = Buffer.from(JSON.stringify(good));
  ok("signature: accepted from any key the extension carries, refused from any other or for other bytes",
    signedFor(join(dir, "app"), bytes, sign(null, bytes, k.privateKey).toString("base64") + "\n")
    && !signedFor(join(dir, "app"), bytes, sign(null, bytes, other.privateKey).toString("base64"))
    && !signedFor(join(dir, "app"), Buffer.from("x"), sign(null, bytes, k.privateKey).toString("base64")));
  ok("signature: the real background.js is parsed (a key is found there)", /const SIG_PUBKEYS_B64 = \[[^\]]*"[A-Za-z0-9+/=]{44}"/.test(readFileSync(join(ROOT, "background.js"), "utf8")));
}
rmSync(dir, { recursive: true, force: true });
done();
