// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Carbon Stealth VCC
// Билд на статичните рулсети от публичните листи (dev-only, не влиза в пакета).
//
//   node tools/build_filters.mjs [--local <dir>] [--out <dir>] [--report]
//
// Сваля EasyList + EasyPrivacy + URLhaus (или чете свалени копия от <dir>) и
// генерира:
//   rules/easylist.json        мрежови block/allow правила (DNR)
//   rules/easyprivacy.json     тракер block/allow правила (DNR)
//   rules/urlhaus.json         malware домейни (DNR, изключен по подразбиране)
//   rules/counts.json          брой правила по рулсет (за статистиката в UI)
//   cosmetic_generic.css       генерични козметични селектори (гейтнати с
//                              html[data-tbab-on], иначе би скривало и при OFF)
//   rules/cosmetic/<src>/<NN>.json  домейн-специфичните селектори + unhide + generichide на един източник
//                              (base = EasyList + EasyPrivacy, иначе id на листа), разделени по хеш на ключа
//                              (cosmeticPart — същата функция в background.js); rules/cosmetic_specific.json и
//                              rules/cosmetic_<id>.json казват само колко са частите (+ генеричния CSS на листа)
//
// Компресия: чистите ||domain^ правила се сливат по сигнатура на опциите в
// малко на брой DNR правила с requestDomains масиви (както прави uBOL), така
// ~100k ABP реда се събират в бюджета от 30 000 статични правила на Chrome.
//
// Лицензи: EasyList/EasyPrivacy © The EasyList authors (GPLv3 / CC BY-SA 3.0),
// URLhaus (abuse.ch) НЕ е CC0 — условия на abuse.ch + Auth-Key. Виж docs/LICENSES.md.

import { writeFileSync, readFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, domainToASCII } from "node:url";
import { runInNewContext } from "node:vm";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { genericCss } from "./generic_css.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const SOURCES = {
  easylist: "https://easylist.to/easylist/easylist.txt",
  easyprivacy: "https://easylist.to/easylist/easyprivacy.txt",
  urlhaus: "https://urlhaus.abuse.ch/downloads/hostfile/", // спрян (HTTP 410) — виж URLHAUS_EXPORT
};
// URLhaus от октомври 2026: само с Auth-Key, при условията на abuse.ch (собственикът ги прие —
// docs/LICENSES.md). Ключът е ТАЙНА: идва само от средата (ABUSECH_AUTH_KEY), никога от файл в репото,
// и не се печата никъде — грешките показват адреса с „<Auth-Key>“.
const URLHAUS_EXPORT = "https://urlhaus-api.abuse.ch/v2/files/exports/<Auth-Key>/hostfile.txt";
const URLHAUS_KEY = (process.env.ABUSECH_AUTH_KEY || "").trim();

// Пътни (не-domain) правила: капове, за да останем в бюджета от 30k статични
// правила общо с ad_rules/youtube_rules/removeparam.
const PATTERN_CAP = { easylist: 15000, easyprivacy: 9000 };
const DOMAINS_PER_RULE = 1000; // requestDomains chunk на едно DNR правило

// Никога не блокираме core video/CDN домейни (счупват сайтове/видео). Списъкът е
// в scriptlets/policy.js (единствен източник — същият, който пази live канала и
// потребителските филтри); зареждаме го през vm като build_scriptlets.mjs.
const SA_POLICY = (() => {
  const ctx = {};
  runInNewContext(readFileSync(join(ROOT, "scriptlets", "policy.js"), "utf8"), ctx, { filename: "policy.js" });
  return ctx.SA_POLICY;
})();
if (!SA_POLICY || typeof SA_POLICY.protectedHost !== "function") { console.error("ERROR: scriptlets/policy.js did not define SA_POLICY"); process.exit(1); }
const isProtected = (d) => SA_POLICY.protectedHost(d);

// Converter (parse ABP/uBO lines → DNR rules + cosmetics) lives in lib/abp2dnr.js —
// shared with the service worker, loaded here through node:vm like policy.js.
const CONV = (() => {
  const ctx = { SA_POLICY, domainToASCII, URL, console };
  runInNewContext(readFileSync(join(ROOT, "lib", "abp2dnr.js"), "utf8"), ctx, { filename: "abp2dnr.js" });
  return ctx.ABP2DNR;
})();
const { convertCosmetic, collectGenericHide, badfiltersOf, preprocess, hostsToAbp, validDomain, SKIP_REASONS } = CONV;
const POPUP_HOSTS = new Set();
const BADFILTER = new Set();
const convertList = (text, key, popups = true) =>
  CONV.convertList(text, key, { cap: PATTERN_CAP[key] ?? Infinity, badfilter: BADFILTER, popups: popups ? POPUP_HOSTS : null });

// Site-specific cosmetics in parts (6.5): the service worker reads only the parts of the keys of the page it
// answers, instead of keeping every enabled list's whole map parsed (4.8 MB by default, ≈ 42 MB of its process).
// One source per directory, so each file carries one list (and one licence). The same function is in
// background.js (tests/cosmetic_parts.test.mjs checks they agree): FNV-1a of the key, modulo n, two hex digits.
function cosmeticHash(key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
function cosmeticPart(key, n) {
  return (cosmeticHash(key) % n).toString(16).padStart(2, "0");
}
const PART_TARGET = 40 * 1024; // bytes of JSON per part, on average
const PARTS_WRITTEN = new Set();
// specific/unhide: { key: [selector] }, genericHide: [key] → rules/cosmetic/<src>/<NN>.json + keys.bin; returns the part count
function writeCosmeticParts(src, specific, unhide, genericHide) {
  const entries = new Map();
  const at = (k) => { if (!entries.has(k)) entries.set(k, {}); return entries.get(k); };
  for (const [k, v] of Object.entries(specific)) if (v.length) at(k).h = v;
  for (const [k, v] of Object.entries(unhide)) if (v.length) at(k).u = v;
  for (const k of genericHide) at(k).g = 1;
  const dir = join(OUT, "rules", "cosmetic", src);
  if (existsSync(dir)) for (const f of readdirSync(dir)) unlinkSync(join(dir, f));
  PARTS_WRITTEN.add(src);
  if (!entries.size) return 0;
  const bytes = JSON.stringify(Object.fromEntries(entries)).length;
  const n = Math.min(256, Math.max(1, Math.ceil(bytes / PART_TARGET)));
  const parts = Array.from({ length: n }, () => ({}));
  for (const k of [...entries.keys()].sort()) parts[parseInt(cosmeticPart(k, n), 16)][k] = entries.get(k);
  mkdirSync(dir, { recursive: true });
  parts.forEach((p, i) => writeFileSync(join(dir, i.toString(16).padStart(2, "0") + ".json"), JSON.stringify(p)));
  // keys.bin: the sorted hashes of every key, uint32 little-endian — the worker reads a part only for a key of
  // the page that is here (most keys of most pages are in no list: without it a new site read ~25 parts)
  const hashes = [...new Set([...entries.keys()].map(cosmeticHash))].sort((a, b) => a - b);
  const index = Buffer.alloc(hashes.length * 4);
  hashes.forEach((h, i) => index.writeUInt32LE(h, i * 4));
  writeFileSync(join(dir, "keys.bin"), index);
  return n;
}

// --- main --------------------------------------------------------------------
const localDir = process.argv.includes("--local")
  ? process.argv[process.argv.indexOf("--local") + 1]
  : null;
// --out <dir>: пиши генерираните файлове там вместо в репото (тестовете пускат
// конвертора наистина, върху фикстури, без да пипат rules/). Четенията
// (policy.js, ръчните рулсети за counts) остават от репото.
const OUT = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : ROOT;
mkdirSync(join(OUT, "rules"), { recursive: true });
mkdirSync(join(OUT, "scriptlets"), { recursive: true });

// Временна мрежова грешка или 5xx не бива да маха листа от пакета (пропусната листа изпада и от
// manifest-а): до 3 опита с пауза; 4xx (410 Gone, 404) е окончателен отговор — без повторение.
async function fetchRetry(url) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url);
      if (res.status < 500 || i === 2) return res;
    } catch (e) { if (i === 2) throw e; }
    await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
  }
}

async function getText(key) {
  if (localDir) {
    const p = join(localDir, key + ".txt");
    if (existsSync(p)) return readFileSync(p, "utf-8");
  }
  if (key === "urlhaus") {
    if (!/^[0-9A-Fa-f]{20,128}$/.test(URLHAUS_KEY)) throw new Error("urlhaus: no ABUSECH_AUTH_KEY in the environment");
    let res;
    try { res = await fetchRetry(URLHAUS_EXPORT.replace("<Auth-Key>", URLHAUS_KEY)); }
    catch (e) { throw new Error("urlhaus: " + String(e.message).split(URLHAUS_KEY).join("<Auth-Key>")); }
    if (!res.ok) throw new Error(`urlhaus: HTTP ${res.status} from ${URLHAUS_EXPORT}`);
    return res.text();
  }
  const res = await fetchRetry(SOURCES[key]);
  if (!res.ok) throw new Error(key + ": HTTP " + res.status);
  return res.text();
}

async function fetchText(url, depth = 0) {
  const res = await fetchRetry(url);
  if (!res.ok) throw new Error(url + ": HTTP " + res.status);
  let text = await res.text();
  if (/^\s*<(!doctype|html)/i.test(text)) throw new Error(url + ": HTML instead of a filter list");
  // `!#include file` — само относителен път на същия хост (така прави и uBO).
  if (depth < 2 && text.includes("!#include ")) {
    const parts = [];
    for (const line of text.split("\n")) {
      const m = /^!#include\s+(\S+)\s*$/.exec(line.trim());
      if (!m || /^[a-z]+:/i.test(m[1]) || m[1].includes("..")) { parts.push(line); continue; }
      const inc = new URL(m[1], url);
      // `//other.host/x` or `\\other.host` resolve to ANOTHER host — whose licence we never checked
      if (inc.origin !== new URL(url).origin) { parts.push(line); continue; }
      parts.push(await fetchText(inc.href, depth + 1));
    }
    text = parts.join("\n");
  }
  return text;
}

// Global uBO XHR redirects to ad networks (||doubleclick.net^$xhr,redirect=noop.txt,
// ||pagead2.googlesyndication.com^$xhr,redirect=noop.js) exist to fool anti-adblock
// detectors — and a detector's bait is always a REAL ad resource (adsbygoogle.js, gpt.js,
// /pagead/id, /gampad/…). The redirect keeps working for exactly those paths; every other
// request to the ad network stays BLOCKED (EasyList/our rules), as an ad blocker's should.
// Site-specific redirects (with initiatorDomains) are left alone.
const BAIT_NETS = new Set(["doubleclick.net", "googlesyndication.com", "pagead2.googlesyndication.com"]);
const BAIT_PATHS = "^https?://[^/]+/(pagead/|tag/js/|gampad/|gpt/|ddm/|instream/|adsid/)";
export function narrowBaitRedirects(rules) {
  let next = rules.reduce((m, r) => Math.max(m, r.id), 0) + 1;
  const out = [];
  for (const r of rules) {
    const c = r.condition || {};
    if (r.action.type === "redirect" && !c.initiatorDomains && !c.urlFilter && !c.regexFilter && (c.requestDomains || []).some((d) => BAIT_NETS.has(d))) {
      const bait = c.requestDomains.filter((d) => BAIT_NETS.has(d)), rest = c.requestDomains.filter((d) => !BAIT_NETS.has(d));
      if (rest.length) out.push({ ...r, condition: { ...c, requestDomains: rest } });
      out.push({ ...r, id: rest.length ? next++ : r.id, condition: { ...c, requestDomains: bait, regexFilter: BAIT_PATHS } });
      continue;
    }
    out.push(r);
  }
  return out;
}

const RAW_TEXT = new Map(); // id → text exactly as downloaded (for the notices' SHA-256)
async function listText(entry) {
  // Built-in Focus items: a few selectors of our own (MIT), no download.
  if (entry.selectors) return entry.selectors.map((x) => "##" + x).join("\n");
  if (localDir) {
    const p = join(localDir, entry.id + ".txt");
    return existsSync(p) ? readFileSync(p, "utf-8") : null; // тестове: без мрежа
  }
  const texts = [];
  for (const u of entry.urls) texts.push(await fetchText(u));
  RAW_TEXT.set(entry.id, texts.join("\n"));
  return preprocess(texts.join("\n"));
}

const [el, ep] = await Promise.all([getText("easylist"), getText("easyprivacy")]);
// URLhaus: без ABUSECH_AUTH_KEY в средата (или при грешка) билдът не тегли нищо ново — остава записаното
// rules/urlhaus.json и бележката за него, вместо да се чупи целият билд.
let uh = null;
try { uh = await getText("urlhaus"); } catch (e) { console.warn(`urlhaus: ${e.message} — оставям записаното копие (rules/urlhaus.json)`); }
// Текстовете на листите от каталога — предварително, за да важат $badfilter-ите
// на основните листи (uBO) и за EasyList/EasyPrivacy.
const CATALOG_TEXT = new Map();
const CATALOG_ERR = new Map();
{
  const catalog = JSON.parse(readFileSync(join(ROOT, "tools", "lists.json"), "utf8")).lists;
  await Promise.all(catalog.filter((e) => e.delivery === "bundled" && !e.splitTo_of).map(async (e) => {
    try { CATALOG_TEXT.set(e.id, await listText(e)); } catch (err) { CATALOG_ERR.set(e.id, err.message); }
  }));
  for (const t of [el, ep, ...catalog.filter((e) => e.group === "core").map((e) => CATALOG_TEXT.get(e.id) || "")])
    for (const b of badfiltersOf(t)) BADFILTER.add(b);
  console.log(`badfilter: ${BADFILTER.size} реда от основните листи`);
}

let BASE_COSMETIC = null; // EasyList + EasyPrivacy cosmetics, set in the cosmetic block above
const counts = {};

for (const [key, text] of [["easylist", el], ["easyprivacy", ep]]) {
  const { rules, skipped } = convertList(text, key);
  writeFileSync(join(OUT, "rules", key + ".json"), JSON.stringify(rules));
  counts[key] = rules.length;
  console.log(`${key}: ${rules.length} DNR правила (пропуснати ${skipped} несъвместими реда)`);
}

// URLhaus hostfile: "127.0.0.1 domain" редове.
if (uh === null) {
  const kept = readFileSync(join(ROOT, "rules", "urlhaus.json"), "utf8");
  if (OUT !== ROOT) writeFileSync(join(OUT, "rules", "urlhaus.json"), kept);
  counts.urlhaus = JSON.parse(kept).reduce((n, r) => n + (r.condition.requestDomains || []).length, 0);
  console.log(`urlhaus: ${counts.urlhaus} malware домейна (записаното копие, без ново сваляне)`);
} else {
  const domains = [...new Set(
    uh.split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"))
      .map((l) => l.split(/\s+/).pop().toLowerCase())
      .filter((d) => validDomain(d) && !isProtected(d))
  )].sort();
  const rules = [];
  for (let i = 0; i < domains.length; i += DOMAINS_PER_RULE) {
    rules.push({
      id: rules.length + 1,
      priority: 1,
      action: { type: "block" },
      condition: { requestDomains: domains.slice(i, i + DOMAINS_PER_RULE) },
    });
  }
  writeFileSync(join(OUT, "rules", "urlhaus.json"), JSON.stringify(rules));
  counts.urlhaus = domains.length;
  console.log(`urlhaus: ${domains.length} malware домейна в ${rules.length} правила`);
}

// Козметика (EasyList; EasyPrivacy е с пренебрежима козметика, добавяме и нея).
{
  const a = convertCosmetic(el);
  const b = convertCosmetic(ep);
  for (const s of b.generic) a.generic.add(s);
  for (const [d, set] of b.specific) {
    if (!a.specific.has(d)) a.specific.set(d, new Set());
    for (const s of set) a.specific.get(d).add(s);
  }

  BASE_COSMETIC = { generic: a.generic, specific: a.specific };
  const gen = [...a.generic].sort();
  writeFileSync(join(OUT, "cosmetic_generic.css"), genericCss(gen));

  const specObj = {};
  for (const d of [...a.specific.keys()].sort()) specObj[d] = [...a.specific.get(d)].sort();
  const unhideObj = {};
  for (const d of [...a.unhide.keys()].sort()) unhideObj[d] = [...a.unhide.get(d)].sort();
  const ghide = new Set([...collectGenericHide(el), ...collectGenericHide(ep)]);
  const genericHide = [...ghide].sort();
  writeFileSync(join(OUT, "rules", "cosmetic_specific.json"),
    JSON.stringify({ parts: writeCosmeticParts("base", specObj, unhideObj, genericHide) }));
  counts.cosmeticGeneric = gen.length;
  counts.cosmeticSpecific = Object.values(specObj).reduce((n, v) => n + v.length, 0);
  counts.genericHide = genericHide.length;
  console.log(`козметика: ${gen.length} генерични, ${counts.cosmeticSpecific} домейн-специфични, unhide за ${Object.keys(unhideObj).length} домейна, generichide за ${genericHide.length} домейна`);
}

// --- Допълнителни листи (tools/lists.json) -----------------------------------
// bundled → статичен DNR рулсет rules/list_<id>.json + козметика: rules/cosmetic_<id>.json (генеричен CSS като
// индексируем вложен блок + броят части) и rules/cosmetic/<id>/<NN>.json (домейн-специфични, #@#, generichide);
// remote → нищо не се пакетира: браузърът на потребителя сваля листа от автора,
// когато той го включи (лист без лиценз за разпространение). rules/lists.json е
// каталогът за UI и service worker-а; manifest.json се синхронизира с рулсетовете.
const CATALOG = JSON.parse(readFileSync(join(ROOT, "tools", "lists.json"), "utf8")).lists;
const LIST_PATTERN_CAP = 12000;

// AdGuard Base / Social (6.2.3) overlap EasyList, uBO and our own rules. A rule that is already in an
// enabled-by-default ruleset (same action + condition, only the id differs) is dropped from them, so the
// Chrome rule budget buys NEW rules. Only entries with `dedupe: true` are filtered; every default list
// registers its rules here, in catalog order.
const ruleKey = (r) => JSON.stringify({ priority: r.priority, action: r.action, condition: r.condition });
const DEDUPE_NET = new Set();
for (const f of ["ad_rules", "youtube_rules", "removeparam", "surrogates", "headers", "privacy", "gpc", "easylist", "easyprivacy"]) {
  const p = [join(OUT, "rules", f + ".json"), join(ROOT, "rules", f + ".json")].find((x) => existsSync(x));
  if (p) for (const r of JSON.parse(readFileSync(p, "utf8"))) DEDUPE_NET.add(ruleKey(r));
}
// Network rules of a `netCap` list: the first `netCap` go to the default-on ruleset (block/redirect on a
// host, third-party first — the ones that block a known ad/social server), the rest to its `splitTo`
// ruleset, off by default. Exceptions never ride alone: an allow rule stays with the blocks it may except,
// and a block whose pattern some allow rule repeats goes to the rest together with that rule.
function splitByCap(rules, cap) {
  const allowPats = new Set(rules.filter((r) => r.action.type === "allow" || r.action.type === "allowAllRequests").map((r) => r.condition.urlFilter).filter(Boolean));
  const tier = (r) => {
    const c = r.condition;
    if (r.action.type !== "block" && r.action.type !== "redirect") return 9;
    if (c.urlFilter && allowPats.has(c.urlFilter)) return 9;
    if (c.requestDomains && !c.initiatorDomains) return 0;
    if (c.initiatorDomains || c.excludedInitiatorDomains) return 3;
    if (c.urlFilter && c.urlFilter.startsWith("||")) return c.domainType === "thirdParty" ? 1 : 2;
    return 4;
  };
  const order = rules.map((r, i) => [tier(r), i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const first = new Set(order.filter((o) => o[0] < 9).slice(0, cap).map((o) => o[1]));
  const keep = [], rest = [];
  rules.forEach((r, i) => (first.has(i) ? keep : rest).push(r));
  const renumber = (a) => a.map((r, i) => ({ ...r, id: i + 1 }));
  return { keep: renumber(keep), rest: renumber(rest) };
}
// Selectors an AdGuard list carries that are too broad for us (one bare attribute on a whole site).
// content.js runs a procedural operator inside `:has(...)` (`div:has(> h4:has-text(Ad))`) — AdGuard writes many rows that way.
// What it cannot run (a combinator after the :has(), a sibling `:has(+ …)`, an action inside) would only throw in
// querySelectorAll, so exactly those are left out and counted. The judge is content.js's own parser, not a copy of its rules.
const PROC_IN_HAS = /:has\((?:[^()]|\([^()]*\))*:(?:has-text|matches-css|matches-attr|matches-path|matches-media|matches-prop|watch-attr|min-text-length|upward|xpath|remove-attr|remove-class|remove|style)\(/;
const parseProcedural = (() => {
  const src = readFileSync(join(ROOT, "content.js"), "utf8");
  const a = src.indexOf("// <proc-engine>"), b = src.indexOf("// </proc-engine>");
  if (a < 0 || b < a) { console.error("ERROR: content.js has no <proc-engine> block"); process.exit(1); }
  // the engine only needs a document to ask "does the browser accept this selector"; here: the obvious rejects
  const doc = { createElement: () => ({ querySelector(q) { if (/:has-text\(|\($|^\s*$/.test(q)) throw new SyntaxError(q); return null; } }) };
  const ctx = { document: doc, location: { pathname: "/", search: "" }, window: {}, XPathResult: {}, result: null };
  runInNewContext(`${src.slice(a, b)}\nresult = parseProcedural;`, ctx, { filename: "content.js" });
  return ctx.result;
})();
const unrunnable = (s) => PROC_IN_HAS.test(s) && !parseProcedural(s);
const AG_COSMETIC_DENY = new Set(["reddit.com\u0000div[data-before-content]"]);

const listCatalog = [];
const manifestRulesets = [];
const SCRIPTLET_LISTS = new Set(["ubo", "ag-base", "ag-social"]); // uBO syntax (`##+js`): the AdGuard `ublock` builds are already in it
const SCRIPTLET_PARTS = [];
for (const entry of CATALOG) {
  const meta = {
    id: entry.id, group: entry.group, default: entry.default, delivery: entry.delivery,
    langs: entry.langs || [], title: entry.title, license: entry.license, homepage: entry.homepage,
  };
  if (entry.delivery === "remote") {
    meta.url = entry.urls[0];
    meta.slot = entry.slot; // fixed dynamic-rule slot: never reuse one for another list
    listCatalog.push(meta);
    continue;
  }
  if (CATALOG_ERR.has(entry.id)) { console.warn(`${entry.id}: пропуснат — ${CATALOG_ERR.get(entry.id)}`); continue; }
  let text = CATALOG_TEXT.get(entry.id);
  if (text == null) continue;
  const ownBad = entry.group === "core" ? [] : badfiltersOf(text).filter((b) => !BADFILTER.has(b));
  for (const b of ownBad) BADFILTER.add(b);
  if (entry.format === "hosts") text = hostsToAbp(text);
  PATTERN_CAP["list_" + entry.id] = LIST_PATTERN_CAP;
  const conv = convertList(text, "list_" + entry.id, entry.group === "core");
  let rules = narrowBaitRedirects(conv.rules);
  const skipped = conv.skipped;
  let deduped = 0, moreRules = null;
  if (entry.dedupe) {
    const before = rules.length;
    rules = rules.filter((r) => !DEDUPE_NET.has(ruleKey(r))).map((r, i) => ({ ...r, id: i + 1 }));
    deduped = before - rules.length;
    if (entry.netCap && rules.length > entry.netCap) ({ keep: rules, rest: moreRules } = splitByCap(rules, entry.netCap));
  }
  if (entry.default === "on" || entry.dedupe) for (const r of rules) DEDUPE_NET.add(ruleKey(r));
  for (const b of ownBad) BADFILTER.delete(b);
  // A list with no network rules (built-in selectors) gets no ruleset at all.
  meta.ruleset = rules.length > 0;
  if (meta.ruleset) writeFileSync(join(OUT, "rules", `list_${entry.id}.json`), JSON.stringify(rules));
  const cos = convertCosmetic(text);
  let nestedProc = 0;
  if (entry.dedupe && BASE_COSMETIC) {
    // already hidden by EasyList/EasyPrivacy (always on) — and the too-broad ones (AG_COSMETIC_DENY)
    for (const s of [...cos.generic]) if (BASE_COSMETIC.generic.has(s)) cos.generic.delete(s);
    for (const [d, set] of cos.specific) {
      for (const s of [...set]) {
        if (unrunnable(s)) { nestedProc++; set.delete(s); }
        else if (AG_COSMETIC_DENY.has(d + "\u0000" + s) || (BASE_COSMETIC.specific.get(d) || new Set()).has(s)) set.delete(s);
      }
      if (!set.size) cos.specific.delete(d);
    }
  }
  const spec = {}, unh = {};
  for (const d of [...cos.specific.keys()].sort()) spec[d] = [...cos.specific.get(d)].sort();
  for (const d of [...cos.unhide.keys()].sort()) unh[d] = [...cos.unhide.get(d)].sort();
  const gen = [...cos.generic].sort();
  writeFileSync(join(OUT, "rules", `cosmetic_${entry.id}.json`), JSON.stringify({
    css: gen.length ? genericCss(gen, 500, `${entry.title} (${entry.license})`) : "",
    parts: writeCosmeticParts(entry.id, spec, unh, [...collectGenericHide(text)].sort()),
  }));
  // uBO scriptlets (`host##+js(...)`) → scriptlets/list_ubo.txt: DATA for
  // build_scriptlets.mjs, which validates every name/argument like list.txt and
  // bakes them into scriptlets/main_ubo.js (registered only on those hosts).
  // Global directives and `#@#+js` exceptions are left out: a global one would
  // have to run on every site, and an exception must cancel its host's entry.
  if (SCRIPTLET_LISTS.has(entry.id)) {
    const js = [], exc = new Set();
    for (let line of text.split("\n")) {
      line = line.trim();
      const e = line.indexOf("#@#+js(");
      if (e > 0) { for (const h of line.slice(0, e).split(",")) exc.add(h.trim().toLowerCase() + "\u0000" + line.slice(e + 3)); continue; }
      const i = line.indexOf("##+js(");
      if (i <= 0 || line.startsWith("!")) continue;
      // www.youtube.com is ours (youtube_main.js): a `youtube.com` row from AdGuard would reach it through the host chain
      // and hook ytInitialPlayerResponse a second time (tests/browser/youtube.browser.mjs failed with it).
      const hosts = line.slice(0, i).split(",").map((h) => h.trim().toLowerCase())
        .filter((h) => h && !exc.has(h + "\u0000" + line.slice(i + 2)) && !(entry.id !== "ubo" && (h === "youtube.com" || h === "www.youtube.com")));
      if (hosts.length) js.push(hosts.join(",") + line.slice(i));
    }
    const kept = js.filter((l) => { const i = l.indexOf("##+js("); return !l.slice(0, i).split(",").some((h) => exc.has(h + "\u0000" + l.slice(i + 2))); });
    // An exception on a SUBDOMAIN (job.mt.de#@#+js(x)) must also cancel the
    // parent's directive (mt.de##+js(x)) there — the engine walks the whole
    // host chain. Those exceptions travel with the data as `#@#+js` lines.
    const onHost = new Set();
    for (const l of kept) { const i = l.indexOf("##+js("); for (const h of l.slice(0, i).split(",")) onHost.add(h + "\u0000" + l.slice(i + 2)); }
    const excLines = [];
    for (const k of exc) {
      const [h, d] = k.split("\u0000");
      const parts = h.split(".");
      for (let p = 1; p < parts.length - 1; p++) if (onHost.has(parts.slice(p).join(".") + "\u0000" + d)) { excLines.push(h + "#@#" + d); break; }
    }
    // …and an exception on a PARENT (mt.de#@#+js(x)) cancels the same directive written for one of its subdomains
    // (www.mt.de##+js(x)): uBO's exceptions cover subdomains, and since 6.2.0 the engine reads www.<site> keys.
    const hostsOf = new Map();
    for (const k of onHost) { const [h, d] = k.split("\u0000"); if (!hostsOf.has(d)) hostsOf.set(d, []); hostsOf.get(d).push(h); }
    for (const k of exc) {
      const [h, d] = k.split("\u0000");
      for (const sub of hostsOf.get(d) || []) if (sub.endsWith("." + h)) excLines.push(sub + "#@#" + d);
    }
    SCRIPTLET_PARTS.push({ id: entry.id, lines: [...new Set(kept)].concat(excLines.sort()), n: kept.length });
    console.log(`${entry.id} scriptlets: ${kept.length} директиви → scriptlets/list_ubo.txt`);
  }
  if (moreRules && moreRules.length) {
    const mid = entry.splitTo;
    writeFileSync(join(OUT, "rules", `list_${mid}.json`), JSON.stringify(moreRules));
    writeFileSync(join(OUT, "rules", `cosmetic_${mid}.json`), JSON.stringify({ css: "", parts: writeCosmeticParts(mid, {}, {}, []) }));
    manifestRulesets.push({ id: "list_" + mid, enabled: false, path: `rules/list_${mid}.json` });
    counts["list_" + mid] = moreRules.length;
    console.log(`${mid}: ${moreRules.length} DNR правила (остатъкът на ${entry.id} над ${entry.netCap}), изключен по подразбиране`);
  }
  if (deduped) console.log(`${entry.id}: ${deduped} дубликата на вече включени правила махнати; ${nestedProc} козметични с процедурен оператор във :has(), който content.js не изпълнява, пропуснати`);
  meta.network = rules.length;
  meta.cosmetic = gen.length + Object.values(spec).reduce((n, v) => n + v.length, 0);
  listCatalog.push(meta);
  if (moreRules && moreRules.length) {
    const sp = CATALOG.find((x) => x.id === entry.splitTo);
    listCatalog.push({ id: sp.id, group: sp.group, default: sp.default, delivery: "bundled", langs: [], title: sp.title, license: sp.license, homepage: sp.homepage, ruleset: true, network: moreRules.length, cosmetic: 0 });
  }
  if (meta.ruleset) manifestRulesets.push({ id: "list_" + entry.id, enabled: false, path: `rules/list_${entry.id}.json` });
  counts["list_" + entry.id] = rules.length;
  console.log(`${entry.id}: ${rules.length} DNR правила, ${meta.cosmetic} козметични (пропуснати ${skipped})`);
}
if (SCRIPTLET_PARTS.length) {
  writeFileSync(join(OUT, "scriptlets", "list_ubo.txt"),
    "! GENERATED by tools/build_filters.mjs from the uBlock Origin filters, AdGuard Base and AdGuard Social Media (all GPL-3.0) — DATA, not code.\n" +
    [...new Set(SCRIPTLET_PARTS.flatMap((p) => p.lines))].join("\n") + "\n");
}
writeFileSync(join(OUT, "rules", "lists.json"), JSON.stringify(listCatalog, null, 1) + "\n");
// parts of a source that is no longer built (a list taken out of the catalog) must not ship
{
  const dir = join(OUT, "rules", "cosmetic");
  if (existsSync(dir)) for (const d of readdirSync(dir)) if (!PARTS_WRITTEN.has(d)) rmSync(join(dir, d), { recursive: true, force: true });
}

// THIRD_PARTY_NOTICES.txt (ships in the package): attribution + licence of every
// list whose rules we redistribute, what we changed, where the unmodified source
// came from (URL + date + SHA-256) and the licence texts in licenses/ — CC BY-SA,
// GPL/AGPL, MPL, Apache and MIT all ask for some of this.
function licenceFiles(e) {
  const l = e.license || "", f = [];
  if (/\bAGPL-3\.0/.test(l)) f.push("licenses/AGPL-3.0-only.txt");
  else if (/\bGPL-3\.0/.test(l)) f.push("licenses/GPL-3.0-only.txt");
  if (/CC BY-SA 3\.0/.test(l)) f.push("licenses/CC-BY-SA-3.0.txt");
  if (/CC BY-SA 4\.0/.test(l)) f.push("licenses/CC-BY-SA-4.0.txt");
  if (/CC BY 4\.0/.test(l)) f.push("licenses/CC-BY-4.0.txt");
  if (/CC0/.test(l)) f.push("licenses/CC0-1.0.txt");
  if (/Unlicense/.test(l)) f.push("licenses/Unlicense.txt");
  if (/MPL-2\.0/.test(l)) f.push("licenses/MPL-2.0.txt");
  if (/Apache-2\.0/.test(l)) f.push("licenses/Apache-2.0.txt");
  if (e.id === "reg-mk") f.push("licenses/MIT-Macedonian-adBlock-Filters.txt");
  if (e.id === "reg-ro") f.push("licenses/MIT-ROad-Block.txt");
  if (e.id === "plowe") f.push("licenses/PeterLowe-terms.txt"); // няма лиценз — записано разрешението на автора
  return f;
}
// Точният текст на всяка вградена листа (байтовете, от които е SHA-256-ът в бележките) — на сайта,
// под името на хеша си: GPL-3.0/AGPL-3.0 §6(d) и MPL-2.0 §3.2 искат изходния вид да е достъпен там,
// откъдето се разпространява компилираното, докато се разпространява. Деплоят копира server/sources/
// без --delete, така че текстовете на по-стари версии остават достъпни; в репото — само текущите.
const SOURCES_URL = "https://adblock.carbonstealth.eu/sources/";
if (OUT === ROOT) {
  const sha = (t) => (t ? createHash("sha256").update(t).digest("hex") : "n/a");
  const day = new Date().toISOString().slice(0, 10);
  const bundled = CATALOG.filter((e) => e.delivery === "bundled" && !e.selectors && !e.splitTo_of);
  const srcDir = join(ROOT, "server", "sources");
  mkdirSync(srcDir, { recursive: true });
  const archived = new Set();
  const archive = (text) => {
    const name = sha(text) + ".txt.gz";
    // gzip без име и време на файла: един и същ текст дава същите байтове при всеки билд
    if (!existsSync(join(srcDir, name))) writeFileSync(join(srcDir, name), gzipSync(text, { level: 9 }));
    archived.add(name);
    return SOURCES_URL + name;
  };
  const block = (title, license, files, homepage, urls, text, copyright, republish = true) => [
    title,
    "  Licence: " + license + (files.length ? " — full text: " + files.join(", ") : ""),
    ...(copyright ? ["  Copyright: " + copyright] : []),
    "  Authors / homepage: " + homepage,
    ...urls.map((u) => "  Source: " + u),
    "  Retrieved " + day + " · SHA-256 of the text as downloaded (with its !#include files" +
      (urls.length > 1 ? "; the files above joined in this order, one newline between them" : "") + "): " + sha(text),
    ...(text && republish ? ["  Exact copy of that text (gzip): " + archive(text)] : []),
    ...(text && !republish ? ["  Not republished by us: its own terms govern this data (see the licence file)."] : []),
    "",
  ];
  // URLhaus: само данни (без изходен код за предоставяне), а условията на abuse.ch вече ограничават
  // повторното публикуване — не го архивираме на сайта. Без ново сваляне: предишният запис, както е.
  const oldNotices = existsSync(join(ROOT, "THIRD_PARTY_NOTICES.txt")) ? readFileSync(join(ROOT, "THIRD_PARTY_NOTICES.txt"), "utf8") : "";
  const oldUrlhaus = (oldNotices.match(/\nURLhaus \(abuse\.ch\)\n[\s\S]*?\n\n/) || [""])[0].trim().split("\n");
  // заглавието, лицензът, авторите, източникът и „Retrieved“ — бележката под тях се пише наново всеки път
  const keptUrlhaus = oldUrlhaus.slice(0, oldUrlhaus.findIndex((l) => l.startsWith("  Retrieved ")) + 1);
  // The WhoTracks.me block is written by tools/build_search_trackers.mjs (its own data, its own month) — kept as is.
  const oldWho = (oldNotices.match(/\nWhoTracks\.me \(Ghostery\)[^\n]*\n(?: {2}[^\n]*\n)*\n/) || [""])[0].trim();
  const urlhausNote = [
    "  Not refreshed in this build (no Auth-Key at build time): this is the copy shipped",
    "  since the date above. We do not republish it.",
    "",
  ];
  const lines = [
    "Supreme AdBlock — third-party filter lists",
    "",
    "The extension's code is proprietary (see LICENSE); the filter-list conversion tools",
    "(lib/abp2dnr.js, tools/build_filters.mjs, tools/generic_css.mjs) are MIT. Its rules are derived from the lists",
    "below, each under its own licence. rules/list_<id>.json, rules/cosmetic_<id>.json and rules/cosmetic/<id>/ are converted from the lists below and are licensed under the licence of the list they come from (rules/cosmetic/base/ and rules/cosmetic_specific.json: EasyList and EasyPrivacy).",
    `Converted on ${day} for version ${JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")).version}. What we changed: the rules were converted to`,
    "Chrome's declarativeNetRequest format and to CSS; duplicates, rules the browser",
    "cannot express, rules our safety policy refuses (for example ones touching sign-in",
    "or payment fields) and rules over a per-list size cap were left out. Nothing was",
    "added to a list's own rules. The unmodified source of each list, exactly as it was",
    "compiled into this version, is published at the \"Exact copy\" address under it",
    "(gzip, named by its SHA-256) for as long as this version is distributed; the",
    "list's own URL is given too. On request we also send a copy: info@carbonstealth.eu.",
    "The conversion tools are public:",
    "https://github.com/stefkostefko92-ux/Few-few/tree/main/adblock/tools",
    "",
    ...block("EasyList", "GPL-3.0 or CC BY-SA 3.0", ["licenses/GPL-3.0-only.txt", "licenses/CC-BY-SA-3.0.txt"], "The EasyList authors — https://easylist.to/", [SOURCES.easylist], el),
    ...block("EasyPrivacy", "GPL-3.0 or CC BY-SA 3.0", ["licenses/GPL-3.0-only.txt", "licenses/CC-BY-SA-3.0.txt"], "The EasyList authors — https://easylist.to/", [SOURCES.easyprivacy], ep),
    ...(uh === null && keptUrlhaus.length > 1
      ? [...keptUrlhaus, ...urlhausNote]
      : block("URLhaus (abuse.ch)", "abuse.ch Terms of Use, with an Auth-Key (not CC0)", ["licenses/abuse.ch-URLhaus-terms.txt"], "https://urlhaus.abuse.ch/", [URLHAUS_EXPORT], uh, null, false)),
    ...bundled.flatMap((e) => block(e.title, e.license, licenceFiles(e), e.authors || e.homepage, e.urls || [], RAW_TEXT.get(e.id), e.copyright)),
    ...(oldWho ? [...oldWho.split("\n"), ""] : []),
    "Not bundled — your browser downloads these from their authors only when you turn",
    "them on, and converts them on your device:",
    "",
    ...CATALOG.filter((e) => e.delivery === "remote").flatMap((e) => [e.title, "  Licence: " + e.license, "  Authors / homepage: " + e.homepage, "  Source: " + e.urls[0], ""]),
  ];
  writeFileSync(join(ROOT, "THIRD_PARTY_NOTICES.txt"), lines.join("\n"));
  for (const f of readdirSync(srcDir)) if (f.endsWith(".txt.gz") && !archived.has(f)) unlinkSync(join(srcDir, f));
}

// manifest.json: рулсетовете на листите са НАШ изход — синхронизираме ги (само в
// репото; тестовете с --out не пипат manifest-а). Ръчните рулсети остават първи.
if (OUT === ROOT) {
  const mp = join(ROOT, "manifest.json");
  const man = JSON.parse(readFileSync(mp, "utf8"));
  const rr = man.declarative_net_request.rule_resources.filter((r) => !r.id.startsWith("list_"));
  man.declarative_net_request.rule_resources = rr.concat(manifestRulesets);
  writeFileSync(mp, JSON.stringify(man, null, 2) + "\n");
}

// Броим и ръчно поддържаните рулсети, за да е пълна статистиката в UI.
for (const f of ["ad_rules", "youtube_rules", "removeparam", "surrogates", "headers", "privacy"]) {
  const p = join(ROOT, "rules", f + ".json");
  if (existsSync(p)) counts[f] = JSON.parse(readFileSync(p, "utf-8")).length;
}
const popupHosts = [...POPUP_HOSTS].sort();
writeFileSync(join(OUT, "rules", "popup_hosts.json"), JSON.stringify(popupHosts) + "\n");
counts.popupHosts = popupHosts.length; // before counts.json is written (health card reads it)
console.log(`popup hosts (baked window.open guard): ${popupHosts.length}`);
counts.generated = new Date().toISOString().slice(0, 10);
writeFileSync(join(OUT, "rules", "counts.json"), JSON.stringify(counts, null, 2) + "\n");
if (process.argv.includes("--report")) {
  console.log("skip reasons (top 30):", JSON.stringify(Object.entries(SKIP_REASONS).sort((a, b) => b[1] - a[1]).slice(0, 30)));
}
console.log("counts.json:", JSON.stringify(counts));
