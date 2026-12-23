#!/usr/bin/env node
// Ежедневните филтри: новите рекламни домейни от EasyList, EasyPrivacy и uBlock Origin, които вграденият пакет още
// няма → filters.json на сървъра (само ДАННИ: списък домейни). Тича на НАШИЯ сървър два пъти дневно
// (deploy/adblock-filters/), от потребител без права; подписва и публикува друга стъпка — тук ключ няма.
//
// Измерено на 21.12.2026: за четири дни след билда EasyList е добавил 1517 домейна (~380 на ден), а filters.json
// стоеше празен от 10.10.2026 — листингът обещава обновяване два пъти на ден.
//
//   node tools/live_filters.mjs --state <папка> [--current <публикуваният>] [--lists <папка с .txt>]
//        [--accept-file <файл: има ли го, човек е приел многото нови>]   → <папка>/filters.json
//   node tools/live_filters.mjs --check <filters.json> [--sig <файл>] [--current <публикуваният>]
//   node tools/live_filters.mjs --health <папка>      изход 1, ако листите не са се сваляли от 3 дни
//
// Листа, която не се свали, е отрязана или носи подозрително много нови домейни, не спира файла: домейните остават
// последните, а ръчните полета (аварийните стопове за YouTube) пак минават; после --health вдига тревогата.
//
// Какво влиза: САМО „||домейн^“ без нито едно условие (както го блокира и пакетът — без main_frame). Ред с опции
// ($third-party, $domain=…, път) не влиза: каналът няма къде да носи условието, а без него би счупил сайта на самия
// домейн. Не влиза и домейн, за който днес някоя листа има изключение (@@), защитен домейн (SA_POLICY) и споделен
// хостинг (github.io, cloudfront.net …).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash, verify } from "node:crypto";
import { runInNewContext } from "node:vm";
import { domainToASCII, fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const LISTS = [
  { id: "easylist", title: "EasyList", license: "GPL-3.0 / CC BY-SA 3.0", min: 20000, url: "https://easylist.to/easylist/easylist.txt" },
  { id: "easyprivacy", title: "EasyPrivacy", license: "GPL-3.0 / CC BY-SA 3.0", min: 15000, url: "https://easylist.to/easylist/easyprivacy.txt" },
  { id: "ubo-filters", title: "uBlock Origin filters", license: "GPL-3.0", min: 5, url: "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters.txt" },
  { id: "ubo-privacy", title: "uBlock Origin filters – Privacy", license: "GPL-3.0", min: 20, url: "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/privacy.txt" },
  { id: "ubo-badware", title: "uBlock Origin filters – Badware risks", license: "GPL-3.0", min: 500, url: "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/badware.txt" },
];
// Пакет с листи, по-стари от 14 дни, не минава tools/package.sh: 21 дни покриват и прегледа на магазина.
export const KEEP_DAYS = 21;
// Разширенията до 6.5.1 четат целия файл от паметта във ВСЯКА рамка: 6000 домейна ≈ 150 KB. Най-новите първи.
export const MAX_DOMAINS = 6000;
// Повече нови наведнъж от това не е ден работа на авторите, а повредена или подменена листа.
export const MAX_NEW = 4000;
// Споделен хостинг: един лош сайт там не е причина да спрем всички.
const SHARED = new Set(["github.io", "gitlab.io", "blogspot.com", "wordpress.com", "tumblr.com", "weebly.com", "wixsite.com", "pages.dev",
  "workers.dev", "r2.dev", "netlify.app", "vercel.app", "herokuapp.com", "web.app", "firebaseapp.com", "appspot.com", "cloudfront.net",
  "amazonaws.com", "azureedge.net", "azurewebsites.net", "windows.net", "akamaihd.net", "akamaized.net", "fastly.net", "b-cdn.net",
  "cloudflare.com", "jsdelivr.net", "unpkg.com", "cdnjs.com", "bootstrapcdn.com", "shopify.com", "myshopify.com", "squarespace.com",
  "digitaloceanspaces.com", "ondigitalocean.app", "onrender.com", "fly.dev", "surge.sh", "translate.goog"]);
const SUFFIX_RE = /^(com?|net|org|gov|edu|ac|or|ne|go)\.[a-z]{2}$/;
const DOMAIN_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/; // същият като в sanitizeConfig
const DAY = 24 * 60 * 60 * 1000;

// Същият конвертор и същата политика като в разширението и в билда (lib/abp2dnr.js, scriptlets/policy.js).
export function loadEngine(root) {
  const p = {};
  runInNewContext(readFileSync(join(root, "scriptlets", "policy.js"), "utf8"), p, { filename: "policy.js" });
  const c = { SA_POLICY: p.SA_POLICY, domainToASCII, URL, console };
  runInNewContext(readFileSync(join(root, "lib", "abp2dnr.js"), "utf8"), c, { filename: "abp2dnr.js" });
  if (!p.SA_POLICY?.protectedHost || !c.ABP2DNR?.convertList) throw new Error("policy.js / abp2dnr.js не се заредиха");
  return { policy: p.SA_POLICY, conv: c.ABP2DNR };
}

const bare = (r) => Object.keys(r.condition).every((k) => k === "requestDomains") && !!r.condition.requestDomains;
const parents = function* (d) { for (let h = d; h.includes("."); h = h.slice(h.indexOf(".") + 1)) yield h; };
const within = (set, d) => { for (const h of parents(d)) if (set.has(h)) return true; return false; };

// Текстовете на листите → домейни за блокиране без условия и домейни, за които има изключение.
export function readLists(texts, conv) {
  const bad = new Set(texts.flatMap((t) => conv.badfiltersOf(t)));
  const block = new Map(), allowed = new Set(), sizes = [];
  for (const text of texts) {
    let n = 0;
    for (const r of conv.convertList(conv.preprocess(text), "live", { badfilter: bad }).rules) {
      if (r.action.type === "block" && bare(r)) { for (const d of r.condition.requestDomains) block.set(d, true); n += r.condition.requestDomains.length; }
      else if (r.action.type !== "block") {
        for (const d of r.condition.requestDomains || []) allowed.add(d);
        const m = /^\|\|([a-z0-9.-]+\.[a-z0-9-]{2,})(?:[\^/:|*?]|$)/.exec(r.condition.urlFilter || "");
        if (m) allowed.add(m[1]);
      }
    }
    sizes.push(n);
  }
  return { block: new Set(block.keys()), allowed, sizes };
}

// Какво вече блокира пакетът: рулсетите, включени в manifest-а, и листите, които SW включва по подразбиране
// (rules/lists.json, `default: "on"` — в manifest-а те са изключени).
export function packaged(root) {
  const json = (...p) => JSON.parse(readFileSync(join(root, ...p), "utf8"));
  const on = new Set(json("rules", "lists.json").filter((l) => l.ruleset && l.default === "on").map((l) => "list_" + l.id));
  const paths = json("manifest.json").declarative_net_request.rule_resources.filter((x) => x.enabled || on.delete(x.id)).map((x) => x.path);
  if (on.size) throw new Error("листи без рулсет в manifest-а: " + [...on].join(", "));
  const out = new Set();
  for (const path of paths) {
    for (const r of json(path)) if (r.action.type === "block" && bare(r)) for (const d of r.condition.requestDomains) out.add(d);
  }
  if (out.size < 20000) throw new Error(`пакетът има само ${out.size} домейна — не е целият`);
  return out;
}

// state.seen: домейн → деня, в който се е появил; state.covered: домейн → деня, в който пакетът (на сървъра) вече го носи.
// Домейнът остава, докато листите го имат и пакетът го няма, и още KEEP_DAYS дни след това: хората с по-старата версия
// още го нямат. Над тавана падат най-старите — рекламните домейни се въртят, новите тежат повече.
export function plan({ block, allowed, inPackage, policy, state, now, accept = false }) {
  const today = new Date(now).toISOString().slice(0, 10);
  const was = (state && state.seen) || {}, wasCovered = (state && state.covered) || {};
  const allowedUp = new Set(); // домейните с изключение + всичките им родители
  for (const a of allowed) for (const h of parents(a)) allowedUp.add(h);
  // изключение за домейна, за негов поддомейн или за родителя му: условието му не може да дойде с нас
  const ok = (d) => DOMAIN_RE.test(d) && !policy.protectedHost(d) && !SHARED.has(d) && !SUFFIX_RE.test(d) && !allowedUp.has(d) && !within(allowed, d);
  const seen = {}, covered = {};
  let fresh = 0;
  for (const d of block) {
    if (!ok(d)) continue;
    const has = within(inPackage, d);
    if (Object.hasOwn(was, d)) {
      if (has) {
        const since = wasCovered[d] || today;
        if (now - Date.parse(since) >= KEEP_DAYS * DAY) continue;
        covered[d] = since;
      }
      seen[d] = was[d];
    } else if (!has) { seen[d] = today; fresh++; }
  }
  // първото пускане носи всичко след билда на пакета; после — само новото от последния път
  const tooMany = Object.keys(was).length > 0 && !accept && fresh > MAX_NEW;
  const all = new Set(Object.keys(seen));
  const domains = [...all].filter((d) => !within(all, d.slice(d.indexOf(".") + 1))) // поддомейн на домейн от списъка е излишен
    .sort((a, b) => (seen[a] < seen[b] ? 1 : seen[a] > seen[b] ? -1 : a < b ? -1 : 1)).slice(0, MAX_DOMAINS).sort();
  return { seen, covered, domains, fresh, tooMany };
}

const dayVersion = (t) => Number(new Date(t).toISOString().slice(0, 10).replace(/-/g, "")) * 100;

// Ръчните полета (YouTube, козметика, аварийните стопове, ръчно добавени домейни) идват от server/filters.json в
// репото; тук се добавят домейните. version: ГГГГММДДNN — разширението отказва по-малка от последната видяна, затова
// винаги расте; остава под границата му 9999999999.
export function compose({ base, domains, sources, state, now, floor = 0 }) {
  const blockDomains = [...new Set([...(base.blockDomains || []), ...domains])].sort();
  const body = {
    ...base,
    attribution: "blockDomains: domains from EasyList and EasyPrivacy (© The EasyList authors, https://easylist.to/, GPL-3.0 / CC BY-SA 3.0) and the uBlock Origin filters (https://github.com/uBlockOrigin/uAssets, GPL-3.0), selected and merged by Carbon Stealth; this list is available under GPL-3.0 (https://www.gnu.org/licenses/gpl-3.0.html).",
    sources, blockDomains,
  };
  delete body.version; delete body.updated;
  // хешовете на източниците се менят при всяко сваляне: „ново“ е само друго съдържание за разширението
  const hash = createHash("sha256").update(JSON.stringify({ ...body, sources: 0 })).digest("hex");
  const last = Number(state && state.version) || 0;
  if (state && state.hash === hash && last > 0) return { changed: false, hash, version: last };
  const day = dayVersion(now);
  const version = Math.max(day, last + 1, floor + 1, Number(base.version) || 0);
  if (!Number.isSafeInteger(version) || version > 9999999999) throw new Error("version извън границата на разширението: " + version);
  return { changed: true, hash, version, config: { version, updated: new Date(now).toISOString().slice(0, 10), ...body } };
}

async function download(l) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(l.url, { signal: AbortSignal.timeout(60000), headers: { "user-agent": "supreme-adblock-filters" } });
      if (res.ok) return await res.text();
      if (res.status < 500 || i === 2) throw Object.assign(new Error(`${l.id}: HTTP ${res.status}`), { final: true });
    } catch (e) { if (e.final || i === 2) throw e; }
    await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
  }
}
const writeAtomic = (file, text) => { writeFileSync(file + ".tmp", text, { mode: 0o644 }); renameSync(file + ".tmp", file); };
const readJson = (file) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } };

// Едно пускане. `texts` е функция, която връща текстовете на LISTS (мрежата или папка в теста).
// `current` — публикуваният файл: без state (нов сървър) версията продължава от неговата.
export async function update({ root, stateDir, texts, current = "", now = Date.now(), accept = false }) {
  mkdirSync(stateDir, { recursive: true });
  const stateFile = join(stateDir, "state.json"), outFile = join(stateDir, "filters.json");
  const state = readJson(stateFile);
  const base = JSON.parse(readFileSync(join(root, "server", "filters.json"), "utf8"));
  const { policy, conv } = loadEngine(root);
  const floor = (!state && current && Number((readJson(current) || {}).version)) || 0;
  let next = null, sources = (state && state.sources) || [], error = "";
  try {
    const got = await texts();
    const lists = readLists(got, conv);
    const short = LISTS.filter((l, i) => lists.sizes[i] < l.min);
    if (short.length) throw new Error("отрязана листа: " + short.map((l) => l.id).join(", "));
    next = plan({ ...lists, inPackage: packaged(root), policy, state, now, accept });
    if (next.tooMany) throw new Error(`${next.fresh} нови домейна наведнъж (таван ${MAX_NEW}) — провери листите; ако са верни: touch /run/adblock-filters-accept`);
    sources = LISTS.map((l, i) => ({ title: l.title, url: l.url, license: l.license, sha256: createHash("sha256").update(got[i]).digest("hex") }));
  } catch (e) {
    error = (e && e.message) || String(e);
    next = { seen: (state && state.seen) || {}, covered: (state && state.covered) || {}, domains: (state && state.domains) || [], fresh: 0 };
  }
  const r = compose({ base, domains: next.domains, sources, state, now, floor });
  const bad = r.config ? check(r.config, policy, base, now) : "";
  if (bad) throw new Error("генерираният файл не минава собствената си проверка: " + bad);
  // без промяна файлът стои; изчезнал или повреден → нова версия (съдържанието е същото, версията расте)
  if (r.changed || !readJson(outFile)) {
    const c = r.config || compose({ base, domains: next.domains, sources, state: { ...state, hash: "" }, now }).config;
    writeAtomic(outFile, JSON.stringify(c, null, 1) + "\n");
    r.version = c.version;
  }
  writeAtomic(stateFile, JSON.stringify({ version: r.version, hash: r.hash, ok: error ? (state && state.ok) || 0 : now, error, domains: next.domains, sources, seen: next.seen, covered: next.covered }) + "\n");
  return { version: r.version, changed: r.changed, domains: next.domains.length, fresh: next.fresh, error };
}

// Последната врата преди подписа (вика я root с файл, писан от потребителя без права): само познатите ключове, само
// имена на домейни, а ръчните полета — точно каквито са в репото. Връща "" или причината.
const KEYS = ["version", "updated", "attribution", "sources", "blockDomains", "cosmetic", "youtube", "search"];
export function check(cfg, policy, base, now = Date.now()) {
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return "не е обект";
  const extra = Object.keys(cfg).filter((k) => !KEYS.includes(k));
  if (extra.length) return "непознат ключ " + extra.join(", ").slice(0, 80);
  const changed = ["cosmetic", "youtube", "search"].filter((k) => JSON.stringify(cfg[k]) !== JSON.stringify(base[k]));
  if (changed.length) return changed.join(", ") + ": не е каквото е в репото";
  if (!Number.isSafeInteger(cfg.version) || cfg.version < 1 || cfg.version > 9999999999) return "version";
  // Клиентите помнят последната видяна версия: една подписана от далечно бъдеще би им спряла всички следващи завинаги.
  if (cfg.version > dayVersion(now + DAY) + 99) return "version от бъдещето: " + cfg.version;
  if (!Array.isArray(cfg.blockDomains) || cfg.blockDomains.length > MAX_DOMAINS + 1000) return "blockDomains: брой";
  const bad = cfg.blockDomains.find((d) => typeof d !== "string" || !DOMAIN_RE.test(d) || policy.protectedHost(d));
  return bad === undefined ? "" : "blockDomains: " + String(bad).slice(0, 80);
}

// Подписът се проверява с ключовете, които разширението носи (background.js) — чужд ключ на сървъра би спрял
// обновяванията на всички, без никой да види защо.
export function signedFor(root, bytes, sigText) {
  const m = /const SIG_PUBKEYS_B64 = \[([^\]]*)\]/.exec(readFileSync(join(root, "background.js"), "utf8"));
  const keys = [...(m ? m[1] : "").matchAll(/"([A-Za-z0-9+/=]{44})"/g)].map((x) => Buffer.from(x[1], "base64"));
  const sig = Buffer.from(String(sigText).trim(), "base64");
  return keys.some((raw) => {
    const key = { key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]), format: "der", type: "spki" };
    try { return verify(null, bytes, key, sig); } catch { return false; }
  });
}

async function main() {
  const arg = (n) => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] || "" : ""; };
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const fail = (m) => { console.error("live_filters: " + m); process.exit(1); };

  if (arg("health")) {
    const st = readJson(join(arg("health"), "state.json"));
    const age = Date.now() - ((st && st.ok) || 0);
    if (age > 3 * DAY) fail(`листите не са обновявани ${st && st.ok ? Math.round(age / DAY) + " дни" : "нито веднъж"} — ${(st && st.error) || "няма state.json"}`);
    return;
  }
  if (arg("check")) {
    const bytes = readFileSync(arg("check"));
    let cfg = null;
    try { cfg = JSON.parse(bytes.toString("utf8")); } catch {}
    const bad = check(cfg, loadEngine(root).policy, JSON.parse(readFileSync(join(root, "server", "filters.json"), "utf8")));
    if (bad) fail("файлът не минава проверката: " + bad);
    const cur = arg("current") && readJson(arg("current"));
    if (cur && Number.isSafeInteger(cur.version) && cur.version > cfg.version) fail(`публикуваната версия ${cur.version} е по-нова от ${cfg.version} — разширенията биха отказали по-старата`);
    if (arg("sig") && !signedFor(root, bytes, readFileSync(arg("sig"), "utf8"))) fail("подписът не е от ключ, който разширението познава (SIG_PUBKEYS_B64)");
    return;
  }
  if (!arg("state")) fail("иска --state <папка>, --check <файл> или --health <папка>");
  const local = arg("lists");
  const r = await update({
    root, stateDir: arg("state"), current: arg("current"), accept: !!arg("accept-file") && existsSync(arg("accept-file")),
    texts: () => Promise.all(LISTS.map((l) => (local ? readFileSync(join(local, l.id + ".txt"), "utf8") : download(l)))),
  });
  if (r.error) console.error("live_filters: домейните остават последните — " + r.error);
  console.log(`live_filters: версия ${r.version}${r.changed ? "" : " (без промяна)"}, ${r.domains} домейна, нови ${r.fresh}`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error("live_filters: " + (e && e.message)); process.exit(1); });
}
