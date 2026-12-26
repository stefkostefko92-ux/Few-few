// 6.5: the site-specific cosmetics live in parts (rules/cosmetic/<src>/<NN>.json), split by a hash of the site key.
// The service worker reads only the parts of the keys of the page it answers — before, every enabled list's
// whole file (4.8 MB by default) stayed parsed in the worker (≈ 42 MB of its process with tools/perf_memory.mjs)
// and was parsed again on every wake before the first page got its selectors.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, done, loadBackground } from "./_harness.mjs";
import { makeChrome } from "./_chrome.mjs";
import { readCosmeticSource } from "./_cosmetic.mjs";

const J = (...p) => JSON.parse(readFileSync(join(ROOT, ...p), "utf8"));
const bgSrc = readFileSync(join(ROOT, "background.js"), "utf8");
const buildSrc = readFileSync(join(ROOT, "tools", "build_filters.mjs"), "utf8");

// ---- one hash, two copies (the build is MIT, the worker is ours): same function, same answers ----
const textOf = (src, name) => {
  const a = src.indexOf(`function ${name}(`);
  if (a < 0) return null;
  let depth = 0, i = src.indexOf("{", a);
  for (; i < src.length; i++) { if (src[i] === "{") depth++; else if (src[i] === "}" && --depth === 0) break; }
  return src.slice(a, i + 1);
};
// cosmeticPart uses cosmeticHash (6.5): both are taken from the same file
const fnOf = (src, name) => {
  const own = textOf(src, name), hash = textOf(src, "cosmeticHash");
  return own ? new Function(`${hash || ""}\n${name === "cosmeticHash" ? "" : own}; return ${name};`)() : null;
};
const swPart = fnOf(bgSrc, "cosmeticPart");
const buildPart = fnOf(buildSrc, "cosmeticPart");
ok("background.js and tools/build_filters.mjs both define cosmeticPart(key, n)", typeof swPart === "function" && typeof buildPart === "function");
const sample = ["example.com", "www.example.com", "www.*", "example.*", "bbc.co.uk", "реклама.бг", "xn--80aa.com", "a", "x".repeat(300)];
ok("…and agree on every key and part count (1, 7, 64, 256)", !!swPart && !!buildPart &&
  sample.every((k) => [1, 7, 64, 256].every((n) => swPart(k, n) === buildPart(k, n))));
ok("a part name is two hex digits below n", !!swPart && sample.every((k) => [1, 7, 64, 256].every((n) => {
  const p = swPart(k, n); return /^[0-9a-f]{2}$/.test(p) && parseInt(p, 16) < n;
})));

// ---- the shipped data: every source has its parts, each key in the part its hash names ----
const catalog = J("rules", "lists.json");
const sources = [["base", J("rules", "cosmetic_specific.json")]]
  .concat(catalog.filter((e) => e.delivery === "bundled").map((e) => [e.id, J("rules", `cosmetic_${e.id}.json`)]));
ok("base and every bundled list say how many parts they have (no whole map in the small file)",
  sources.every(([, m]) => Number.isInteger(m.parts) && m.parts >= 0 && m.parts <= 256 && !("specific" in m) && !("unhide" in m)));
let misplaced = 0, missing = 0, biggest = 0;
for (const [src, m] of sources) {
  for (let i = 0; i < m.parts; i++) {
    const f = join(ROOT, "rules", "cosmetic", src, i.toString(16).padStart(2, "0") + ".json");
    if (!existsSync(f)) { missing++; continue; }
    const text = readFileSync(f, "utf8");
    biggest = Math.max(biggest, text.length);
    for (const key of Object.keys(JSON.parse(text))) if (swPart && swPart(key, m.parts) !== i.toString(16).padStart(2, "0")) misplaced++;
  }
}
ok("every part file exists (an empty part is `{}`, never a 404 in the worker)", missing === 0);
ok("every key is in the part its hash names", misplaced === 0);
ok(`no part is over 96 KB (biggest ${biggest} B)`, biggest > 0 && biggest <= 96 * 1024);
// ---- the key index (rules/cosmetic/<src>/keys.bin): the worker reads a part only for a key that is there ----
const swHash = fnOf(bgSrc, "cosmeticHash"), buildHash = fnOf(buildSrc, "cosmeticHash");
ok("background.js and tools/build_filters.mjs both define cosmeticHash(key), and agree",
  typeof swHash === "function" && typeof buildHash === "function" && sample.every((k) => swHash(k) === buildHash(k)) && sample.every((k) => swPart(k, 7) === (swHash(k) % 7).toString(16).padStart(2, "0")));
let badIndex = [];
for (const [src, m] of sources) {
  if (!m.parts) continue;
  const f = join(ROOT, "rules", "cosmetic", src, "keys.bin");
  if (!existsSync(f)) { badIndex.push(src + ": missing"); continue; }
  const b = readFileSync(f), got = [];
  for (let i = 0; i < b.length; i += 4) got.push(b.readUInt32LE(i));
  const c = readCosmeticSource(ROOT, src);
  const want = [...new Set([...Object.keys(c.specific), ...Object.keys(c.unhide), ...c.genericHide].map(swHash))].sort((x, y) => x - y);
  if (b.length % 4 || got.join() !== want.join()) badIndex.push(src);
}
ok(`every source with parts has keys.bin = the sorted hashes of exactly its keys (${badIndex.join(", ") || "all"})`, badIndex.length === 0);

const base = readCosmeticSource(ROOT, "base");
ok("EasyList site-specific cosmetics are there (thousands of keys)", Object.keys(base.specific).length > 5000);
ok("AdGuard Base cosmetics are there", Object.keys(readCosmeticSource(ROOT, "ag-base").specific).length > 10000);

// ---- the worker: same answer as the whole maps, from the parts of the page's keys only ----
const mock = makeChrome({ storage: { enabled: true } });
const fetched = [];
globalThis.fetch = async (url) => {
  const p = String(url).replace("chrome-extension://test-ext/", "");
  fetched.push(p);
  const f = join(ROOT, p);
  if (!existsSync(f)) return { ok: false, status: 404, json: async () => { throw new Error("404 " + p); } };
  const buf = readFileSync(f), text = buf.toString("utf8");
  return { ok: true, status: 200, json: async () => JSON.parse(text), text: async () => text,
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) };
};
const bg = loadBackground({ chrome: mock.chrome, exports: "cosmeticFor, listState, domainChain, entityKeysOf, cosmeticCacheSize: () => partCache.size, clearPartCache: () => partCache.clear(), resetBaseMeta: () => { baseCosmeticMeta = null; }" });

// Reference: the 6.2 algorithm over the whole maps (put back together from every part by the helper).
const whole = new Map(sources.map(([src, m]) => [src, { ...readCosmeticSource(ROOT, src), css: m.css || "" }]));
async function reference(host) {
  const chain = bg.domainChain(host).concat(bg.entityKeysOf(host));
  const b = whole.get("base");
  const hide = [], unhide = [];
  for (const d of chain) { if (b.specific[d]) hide.push(...b.specific[d]); if (b.unhide[d]) unhide.push(...b.unhide[d]); }
  const ghHere = chain.some((d) => b.genericHide.includes(d));
  const { catalog: cat, on } = await bg.listState();
  const lh = [], lu = [], css = [];
  let lgh = false;
  for (const e of cat) {
    if (!on.has(e.id) || e.delivery !== "bundled") continue;
    const c = whole.get(e.id);
    for (const d of chain) { if (c.specific[d]) lh.push(...c.specific[d]); if (c.unhide[d]) lu.push(...c.unhide[d]); }
    if (chain.some((d) => c.genericHide.includes(d))) lgh = true; else if (c.css) css.push(c.css);
  }
  return { hide: hide.concat(lh), unhide: unhide.concat(lu), genericHide: ghHere || lgh, css: ghHere ? [] : css };
}
// hosts that hit base, the AdGuard lists, uBO entity keys, generichide, and nothing at all
const pick = (src, n) => Object.keys(whole.get(src).specific).filter((k) => !k.endsWith(".*")).slice(0, n);
const hosts = [...new Set([
  ...pick("base", 15), ...pick("ag-base", 15), ...pick("ag-social", 10), ...pick("ubo", 10),
  ...whole.get("base").genericHide.filter((k) => !k.endsWith(".*")).slice(0, 5),
  ...Object.keys(whole.get("ubo").specific).filter((k) => k.endsWith(".*")).slice(0, 5).map((k) => "www." + k.slice(0, -2) + ".de"),
  "www.linkedin.com", "www.reddit.com", "news.bbc.co.uk", "www.amazon.de", "nothing-here.example",
])];
let same = 0, firstBad = "";
for (const h of hosts) {
  const [got, want] = [await bg.cosmeticFor(h), await reference(h)];
  if (JSON.stringify(got) === JSON.stringify(want)) same++; else if (!firstBad) firstBad = h;
}
ok(`cosmeticFor answers exactly like the whole maps on ${hosts.length} hosts${firstBad ? " (first different: " + firstBad + ")" : ""}`, same === hosts.length);

// I/O: one lookup reads only parts of its own keys and the small per-list files — never a whole map
fetched.length = 0;
const host = "shop.nothing-here-either.example";
await bg.cosmeticFor(host);
const keys = bg.domainChain(host).concat(bg.entityKeysOf(host));
const partReads = fetched.filter((p) => p.startsWith("rules/cosmetic/"));
const { on } = await bg.listState();
const onSources = 1 + catalog.filter((e) => e.delivery === "bundled" && on.has(e.id)).length;
ok(`a lookup reads at most one part per key and source (${partReads.length} ≤ ${keys.length} × ${onSources})`, partReads.length <= keys.length * onSources);
ok(`a site in no list reads no part at all — only the key indexes (${partReads.filter((p) => p.endsWith(".json")).length} parts)`, partReads.filter((p) => p.endsWith(".json")).length === 0);
ok("…and every part it reads is a part of one of the page's keys",
  partReads.every((p) => { const [, , src, f] = p.split("/"); const n = (whole.get(src) || {}).parts; return f === "keys.bin" || keys.some((k) => swPart(k, n) + ".json" === f); }));
bg.clearPartCache();
fetched.length = 0;
const fresh = "www." + pick("ag-base", 200)[150];
await bg.cosmeticFor(fresh);
const freshParts = fetched.filter((p) => p.startsWith("rules/cosmetic/") && p.endsWith(".json"));
ok(`a site in the lists reads only the parts of keys it has (${fresh}: ${freshParts.length} parts)`, freshParts.length > 0 && freshParts.length <= 4);
ok("…and no lookup reads a whole cosmetic map over 64 KB",
  fetched.every((p) => !existsSync(join(ROOT, p)) || readFileSync(join(ROOT, p)).length <= 64 * 1024 || !p.startsWith("rules/cosmetic")));

// memory: the cache of parts is bounded, however many sites the browser visits
for (let i = 0; i < 400; i++) await bg.cosmeticFor(`site${i}.example${i % 7}.org`);
ok(`the parts cache stays bounded after 400 different sites (${bg.cosmeticCacheSize()} ≤ 48)`, bg.cosmeticCacheSize() <= 48);
ok("the worker no longer keeps a whole cosmetic map (no cosmeticBundle / whole-list cache)", !/cosmeticBundle\s*=\s*await/.test(bgSrc) && !/\bgetCosmeticBundle\b/.test(bgSrc));

// a read error is not remembered (review 6.5): the lookup that hit it hides less (fail-open), the next one reads again
bg.clearPartCache();
const healthy = JSON.stringify(await bg.cosmeticFor(fresh));
bg.clearPartCache();
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  if (/rules\/cosmetic\/[^/]+\/[0-9a-f]{2}\.json$/.test(String(url))) throw new TypeError("Failed to fetch");
  return realFetch(url);
};
const broken = await bg.cosmeticFor(fresh);
globalThis.fetch = realFetch;
ok("a part that failed to load hides less, never more (fail-open)", broken.hide.length < JSON.parse(healthy).hide.length);
ok("…and the next lookup reads the part again and answers in full", JSON.stringify(await bg.cosmeticFor(fresh)) === healthy);

// two first lookups at once (a page and its frames as the worker wakes): the base meta file is read once
fetched.length = 0;
bg.resetBaseMeta();
await Promise.all([bg.cosmeticFor(fresh), bg.cosmeticFor("www.example.org")]);
const metaReads = fetched.filter((p) => p === "rules/cosmetic_specific.json").length;
ok(`two first lookups at once read cosmetic_specific.json once (${metaReads})`, metaReads === 1);

done();
