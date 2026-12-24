// 6.5: uBO скриптлетите — данни като низове по домейн от първо ниво (scriptlets/ubo/dNN.js, регистрирани на
// `*://*.<tld>/*`) вместо 64 парчета на 16 817 шаблона (Chrome копира всеки шаблон във всеки renderer, ~9 MB на
// процес на страница); страницата разбира само файла на своя TLD (~7 µs на KB).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, done, makeWorld, loadEngine } from "./_harness.mjs";
import { encodeUboData, decodeUboKey, uboBucket, UBO_BUCKETS, groupUboByTld, UBO_GROUP_TARGET, tldOf } from "../tools/ubo_data.mjs";
import { readShippedUbo } from "./_ubo.mjs";

const shipped = readShippedUbo();

// the engine's own lookup (scriptlets/engine.js), with the natives it captures
const eng = readFileSync(join(ROOT, "scriptlets", "engine.js"), "utf8");
const uboLookup = new Function("nativeIsArray", "nativeImul", "nativeCharCodeAt", "nativeIndexOf", "nativeSplit", "nativeStrSlice", "nativeParseInt",
  eng.slice(eng.indexOf("function uboLookup("), eng.indexOf("// end uboLookup")) + "; return uboLookup;")(
  Array.isArray, Math.imul, String.prototype.charCodeAt, String.prototype.indexOf, String.prototype.split, String.prototype.slice, parseInt);

// ---- the format: encode → decode is the map, order and duplicates kept ----
{
  const map = {};
  for (let i = 0; i < 400; i++) map[`site${i}.example`] = [["set-constant", `flag${i % 90}`, "true"], ["no-setTimeout-if", "ad", String(i % 7)]];
  map["a.example"] = [["remove-attr", "x"], ["#@", "set-constant", "flag3", "true"], ["remove-attr", "x"]];
  map["www.a.example"] = [["json-prune", "ads adPlacements"]];
  const data = encodeUboData(map);
  const bad = Object.keys(map).filter((h) => JSON.stringify(decodeUboKey(data, h)) !== JSON.stringify(map[h]));
  ok(`format: every host decodes to its directives, in order, duplicates and #@ kept (${bad.length} differ)`, bad.length === 0);
  ok("format: 256 buckets, each host in its own bucket by FNV-1a", data.b.length === UBO_BUCKETS && Object.keys(map).every((h) => data.b[uboBucket(h)].includes("\n" + h + "\t")));
  ok("format: more than 32 directives → several groups, ids in base 36", data.d.length > 3 && data.b.join("").split("\n").some((l) => /\t[0-9a-z]{2}/.test(l)));
  // no-setTimeout-if ad 0 and …1 are on 58 hosts each, the others on 57; a tie goes to the one seen first
  ok("format: the most used directive gets id 0", data.d[0].split("\n")[0] === "no-setTimeout-if\tad\t0");
  const engineSame = Object.keys(map).every((h) => JSON.stringify((uboLookup(data, ["", h]) || {})[h]) === JSON.stringify(map[h]));
  ok("format: the engine's uboLookup returns the same as the reference decode", engineSame);
  const chainHit = uboLookup(data, ["", "x.www.a.example", "www.a.example", "a.example", "example"]);
  ok("format: a chain returns exactly its keys that are in the data", JSON.stringify(Object.keys(chainHit || {})) === '["www.a.example","a.example"]');
  ok("format: a page in no bucket → null", uboLookup(data, ["", "nothing.test", "test"]) === null && decodeUboKey(data, "nothing.test") === null);
  ok("format: a prefix or suffix of a host is not that host", uboLookup(data, ["", "ite1.example", "1.example"]) === null);
  const refuse = (m) => { try { encodeUboData(m); return false; } catch { return true; } };
  ok("format: a tab or newline in a field is refused at build time (it would split the directive)",
    refuse({ "a.b": [["set-constant", "x\ty", "1"]] }) && refuse({ "a.b": [["set-constant", "x\ny", "1"]] }) && refuse({ "a\tb": [["remove-attr", "x"]] }));
  ok("format: garbage data → null, never a throw", uboLookup({ b: [], d: [] }, ["", "a.b"]) === null && uboLookup({ b: "x", d: 1 }, ["", "a.b"]) === null);
}

// ---- grouping by top-level domain ----
{
  const map = {};
  for (let i = 0; i < 3000; i++) map[`a-long-host-name-${i}.com`] = [["set-constant", `f${i % 50}`, "true"]];
  for (let i = 0; i < 40; i++) map[`site${i}.de`] = [["remove-attr", "x"]];
  for (let i = 0; i < 40; i++) map[`site${i}.co.uk`] = [["remove-attr", "y"]];
  map["1.2.3.4"] = [["remove-attr", "z"]];
  const groups = groupUboByTld(map, 4096);
  const tlds = groups.flatMap((g) => g.tlds);
  ok("groups: every TLD in exactly one group; a host's group holds its TLD", new Set(tlds).size === tlds.length &&
    groups.every((g) => Object.keys(g.map).every((h) => g.tlds.includes(tldOf(h)))));
  ok("groups: a TLD bigger than the target is alone (.com); the small ones share one", groups.find((g) => g.tlds.includes("com")).tlds.length === 1 &&
    groups.find((g) => g.tlds.includes("de")).tlds.includes("uk"));
  ok("groups: every host kept, except an IP address (no name as TLD)", groups.reduce((n, g) => n + Object.keys(g.map).length, 0) === Object.keys(map).length - 1 && !tlds.includes("4"));
}

// ---- the shipped files ----
{
  const all = shipped.groups.flatMap((g) => g.hosts);
  ok(`shipped: ${shipped.groups.length} files carry ${all.length} hosts (more than 15 000), each host once`, all.length > 15000 && new Set(all).size === all.length);
  ok("shipped: each file holds exactly the hosts of its TLDs", shipped.groups.every((g) => g.hosts.every((h) => g.tlds.includes(tldOf(h)))));
  ok("shipped: each TLD in one file only", (() => { const t = shipped.groups.flatMap((g) => g.tlds); return new Set(t).size === t.length; })());
  ok("shipped: data files are data only — one defineProperty with strings, no function, no arrow",
    shipped.groups.every((g) => g.src.split("\n").filter(Boolean).length === 2 && !/function|=>/.test(g.src.split("\n")[1].replace(/"(?:[^"\\]|\\.)*"/g, ""))));
  // the package check (tools/package.sh) refuses these patterns in any .js; a needle after a "\t" escape once slipped
  // past the build's word-boundary escape ("…\tnew Function(atob(")
  ok("shipped: no eval( / new Function( text in the data files (needles escaped as \\u0028 / \\u0020)",
    shipped.groups.every((g) => !/\beval\s*\(|new\s+Function\s*\(/.test(g.src)) && shipped.groups.some((g) => g.src.includes("new\\u0020Function")));
  const sizes = shipped.groups.map((g) => g.src.length);
  const shared = shipped.groups.filter((g) => g.tlds.length > 1);
  ok(`shipped: a page parses only its TLD's file — .com ${Math.round(shipped.groupOf("x.com").src.length / 1024)} KB, a shared file ≤ ${Math.round(UBO_GROUP_TARGET * 1.25 / 1024)} KB (${shared.map((g) => Math.round(g.src.length / 1024)).join(", ")} KB)`,
    shared.every((g) => g.src.length <= UBO_GROUP_TARGET * 1.25) && Math.max(...sizes) < 700 * 1024);
  const wrong = [];
  for (const g of shipped.groups) for (const h of g.hosts) if (JSON.stringify((uboLookup(g.data, ["", h]) || {})[h]) !== JSON.stringify(decodeUboKey(g.data, h))) wrong.push(h);
  ok(`shipped: the engine finds every host's directives exactly as the reference decode (${wrong.length} differ)`, wrong.length === 0);
  ok("shipped: no 6.4 chunk files left", !/scriptlets\/ubo\/c\d+\.js/.test(readFileSync(join(ROOT, "background.js"), "utf8")) && shipped.groups.every((g) => /\/d\d+\.js$/.test(g.file)));
}

// ---- the chunk engine on a page that is not in the data: takes the data away and does nothing else ----
{
  const { win } = makeWorld("not-in-the-data.com");
  const st = win.setTimeout, parse = JSON.parse;
  Object.defineProperty(globalThis.document, "__tbabScriptletChunk", { value: shipped.groupOf("x.com").data, configurable: true });
  loadEngine(join(ROOT, "scriptlets", "ubo_engine.js"));
  ok("miss: the data is removed from the page, nothing is replaced",
    !Object.getOwnPropertyDescriptor(globalThis.document, "__tbabScriptletChunk") && win.setTimeout === st && JSON.parse === parse);
  ok("miss: ubo_engine.js stops before the policy and the routines (the role check sits above them)",
    eng.indexOf("if (!EXTRA) return;") > 0 && eng.indexOf("if (!EXTRA) return;") < eng.indexOf("/*__SCRIPTLET_POLICY__*/") &&
    eng.indexOf("if (!EXTRA) return;") < eng.indexOf("var IMPL = {"));
}

// ---- the service worker: one registration, on every http(s) page, every frame ----
{
  const { makeChrome } = await import("./_chrome.mjs");
  const { loadBackground } = await import("./_harness.mjs");
  const lists = readFileSync(join(ROOT, "rules", "lists.json"), "utf8");
  const mock = makeChrome({ storage: { enabled: true, allowlist: ["allowed.example"], features: {}, mode: "standard", siteModes: {} } });
  globalThis.chrome = mock.chrome;
  const uboIndex = readFileSync(join(ROOT, "scriptlets", "ubo_index.json"), "utf8");
  globalThis.fetch = async (u) => ({ json: async () => (String(u).endsWith("rules/lists.json") ? JSON.parse(lists) : String(u).endsWith("scriptlets/ubo_index.json") ? JSON.parse(uboIndex) : []) });
  const bg = loadBackground({ chrome: mock.chrome, exports: "doSyncScriptlets" });
  // a 6.4 install: 64 chunk registrations, restored by Chrome before the update's first sync
  await mock.chrome.scripting.registerContentScripts([{ id: "sa-ubo-07", matches: ["*://*.old.example/*"], js: ["scriptlets/ubo/c07.js", "scriptlets/ubo_engine.js"], world: "MAIN" }]);
  await bg.doSyncScriptlets(true);
  const ubo = mock.registered().filter((s) => /^sa-ubo-(d)?\d+$/.test(s.id));
  ok(`SW: one registration per data file, the 6.4 chunks gone (${ubo.length} of ${shipped.index.length})`,
    ubo.length === shipped.index.length && ubo.every((s) => /^sa-ubo-d\d+$/.test(s.id)));
  ok("SW: each — its data file first, then the engine; MAIN world, document_start, every frame, persistent",
    ubo.every((u, i) => (u.js || []).join() === shipped.index[i].file + ",scriptlets/ubo_engine.js" && u.world === "MAIN" && u.runAt === "document_start" && u.allFrames === true && u.persistAcrossSessions === true));
  ok("SW: on its top-level domains only (http and https, never file:), ~1 pattern per TLD instead of one per host",
    ubo.every((u, i) => u.matches.join() === shipped.index[i].tlds.map((t) => `*://*.${t}/*`).join()) && ubo.reduce((n, u) => n + u.matches.length, 0) < 1000);
  ok("SW: an allowed site gets none of it", ubo.every((u) => (u.excludeMatches || []).includes("*://allowed.example/*") && (u.excludeMatches || []).includes("*://*.allowed.example/*")));
  mock.store.set("ytBypassUntil", Date.now() + 3600e3);
  await bg.doSyncScriptlets(true);
  ok("SW: during a YouTube bypass, nothing of ours on YouTube", (mock.registered().find((s) => s.id === "sa-ubo-d00").excludeMatches || []).includes("*://*.youtube.com/*"));
  mock.store.set("ytBypassUntil", 0);
  mock.store.set("mode", "basic");
  await bg.doSyncScriptlets(true);
  ok("SW: Basic for every site → no uBO data", !mock.registered().some((s) => /^sa-ubo-d/.test(s.id)));
  mock.store.set("mode", "standard");
  mock.store.set("lists", { ubo: false });
  await bg.doSyncScriptlets(true);
  ok("SW: the uBO list off → no uBO data, the entity data is dropped first",
    !mock.registered().some((s) => /^sa-ubo-d/.test(s.id)) && mock.registered().some((s) => s.id === "sa-ubo-entities-off"));
  mock.store.set("lists", {});
  await bg.doSyncScriptlets(true);
  const u0 = mock.calls.unregistered.length, r0 = mock.calls.registered.length;
  await bg.doSyncScriptlets(true);
  ok("SW: the same plan again (browser start) → nothing re-registered", mock.calls.unregistered.length === u0 && mock.calls.registered.length === r0);
}

done();
