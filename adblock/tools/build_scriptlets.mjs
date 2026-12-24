#!/usr/bin/env node
// Compile scriptlets/list.txt (##+js directives, DATA) into scriptlets/main.js
// by baking a validated per-site directive MAP into scriptlets/engine.js.
//
// Dev-only. The engine CODE ships verbatim; only inert, strictly-validated
// arguments are baked in. Nothing here is fetched or evaluated at runtime.
//
//   node tools/build_scriptlets.mjs            # write the generated files
//   node tools/build_scriptlets.mjs --check    # fail if main.js is stale (CI/pack)
//
// Emits: scriptlets/main.js (the registered MAIN-world script) and
//        scriptlets/scriptlet_meta.json (dev-only info: counts + host list; NOT
//        shipped in the package and not read at runtime).
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { encodeUboData, groupUboByTld } from "./ubo_data.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENGINE = (process.argv.find((x) => x.startsWith("--engine=")) || "").slice(9) || join(ROOT, "scriptlets", "engine.js");
// --list=<file> / --out=<file> let tests build into a temp dir without touching the repo.
const argOf = (k) => { const a = process.argv.find((x) => x.startsWith(k + "=")); return a ? a.slice(k.length + 1) : null; };
// The policy (names, grammar, dictionaries) is ONE classic script shared with the
// engine (inlined) and the service worker (importScripts). Loaded here via vm.
const POLICY_PATH = argOf("--policy") || join(ROOT, "scriptlets", "policy.js");
const POLICY_SRC = readFileSync(POLICY_PATH, "utf8");
const SA_POLICY = (() => { const ctx = {}; runInNewContext(POLICY_SRC, ctx, { filename: "policy.js" }); return ctx.SA_POLICY; })();
if (!SA_POLICY || typeof SA_POLICY.validateDirective !== "function") { console.error("ERROR: scriptlets/policy.js did not define SA_POLICY"); process.exit(1); }
const LIST = argOf("--list") || join(ROOT, "scriptlets", "list.txt");
const OUT = argOf("--out") || join(ROOT, "scriptlets", "main.js");
const META = argOf("--out") ? null : join(ROOT, "scriptlets", "scriptlet_meta.json");
// EasyList $popup domains (from build_filters.mjs) baked as the engine's window.open guard.
const POPUP_PATH = argOf("--popup") || join(ROOT, "rules", "popup_hosts.json");
let POPUP_HOSTS = [];
try { POPUP_HOSTS = JSON.parse(readFileSync(POPUP_PATH, "utf8")); } catch (e) { POPUP_HOSTS = []; }
if (!Array.isArray(POPUP_HOSTS) || !POPUP_HOSTS.every((h) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h))) { console.error("ERROR: rules/popup_hosts.json is not a clean domain list"); process.exit(1); }

// uBO alias → canonical name: from the single policy.
const ALIASES = SA_POLICY.ALIASES;

// Build profile of the single validator (trusted, baked list). The live channel
// uses the same function with live=true (stricter) in the service worker + engine.
function validate(name, args) {
  return SA_POLICY.validateDirective(name, args, false) ? [name, ...args] : null;
}

// Split "a, b, c" the way uBO does: commas separate arguments, "\\," is a literal
// comma, and an argument wrapped in ' " or ` quotes keeps its commas and spaces
// (`xml-prune, 'xpath(//a[contains(text(),"x")])'`). Unquoted arguments are trimmed.
function splitArgs(s) {
  const out = [];
  const n = s.length;
  let i = 0;
  for (;;) {
    while (i < n && s[i] === " ") i++;
    const q = s[i];
    if (q === "'" || q === '"' || q === "`") {
      let j = i + 1, buf = "";
      while (j < n && s[j] !== q) { if (s[j] === "\\" && (s[j + 1] === q || s[j + 1] === ",")) { buf += s[j + 1]; j += 2; continue; } buf += s[j++]; }
      let k = j + 1;
      while (k < n && s[k] === " ") k++;
      if (j < n && (k >= n || s[k] === ",")) { // a well-formed quoted argument
        out.push(buf);
        if (k >= n) return out;
        i = k + 1;
        continue;
      }
    }
    let buf = "", j = i;
    while (j < n && s[j] !== ",") { if (s[j] === "\\" && s[j + 1] === ",") { buf += ","; j += 2; continue; } buf += s[j++]; }
    out.push(buf.trim());
    if (j >= n) return out;
    i = j + 1;
  }
}

const HOST_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/;
// uBO "entity": example.* = example on ANY public suffix (example.de, example.co.uk…).
// Chrome match patterns cannot say that, so these directives travel in their own
// data file, injected by a manifest content script only where its include_globs
// match (*://*example.*/*), and the engine checks the real hostname.
const ENTITY_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.\*$/;

function parseLine(line) {
  line = line.trim();
  if (!line || line.startsWith("!")) return null;
  const idx = line.indexOf("##+js(");
  if (idx < 0) return null;
  if (!line.endsWith(")")) return null;
  const domainPart = line.slice(0, idx).trim();
  const inner = line.slice(idx + 6, -1); // between "##+js(" and ")"
  const parts = splitArgs(inner);
  const rawName = parts.shift();
  const canonical = ALIASES[rawName];
  if (!canonical) return null;
  const directive = validate(canonical, parts);
  if (!directive) return null;

  // Domains: comma-separated bare hosts and entities (example.*), "~host" to
  // exclude one (it becomes an exception entry there), or empty for global.
  let hosts = [""];
  const entities = [], negated = [];
  if (domainPart) {
    hosts = [];
    for (const raw of domainPart.split(",").map((d) => d.trim().toLowerCase()).filter(Boolean)) {
      const neg = raw.startsWith("~"), d = neg ? raw.slice(1) : raw;
      if (!HOST_RE.test(d) && !ENTITY_RE.test(d)) return null; // anything else (`x>>`, regex hosts): drop the line
      (neg ? negated : ENTITY_RE.test(d) ? entities : hosts).push(d);
    }
    if (!hosts.length && !entities.length) return null;
  }
  return { hosts, entities, negated, directive };
}

// Enforce the cross-file name connascence: every ALIASES canonical must have an
// IMPL in engine.js and vice-versa, else a scriptlet silently drops (unknown
// alias) or no-ops (missing IMPL). Turn that drift into a loud build failure.
function assertNamesInSync(engine) {
  const implKeys = new Set(
    [...engine.matchAll(/^ {4}"([\w.-]+)": function/gm)].map((m) => m[1])
  );
  const canonical = new Set(Object.values(ALIASES));
  for (const c of canonical) {
    if (!implKeys.has(c)) {
      console.error("ERROR: ALIASES canonical", JSON.stringify(c), "has no IMPL in engine.js");
      process.exit(1);
    }
  }
  for (const k of implKeys) {
    if (!canonical.has(k)) {
      console.error("ERROR: IMPL", JSON.stringify(k), "has no alias in build_scriptlets.mjs");
      process.exit(1);
    }
  }
}

// Bake a set of ##+js lines into the engine template. Returns the generated
// source + the host→directives map.
function bake(engine, lines, { quiet = false } = {}) {
  const map = {};
  const emap = {}; // entity (example.*) → directives, shipped in scriptlets/ubo/entities.js
  let kept = 0;
  let dropped = 0;
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("!")) continue;
    // `host#@#+js(…)` (uBO data only): an exception, validated like a directive,
    // baked as ["#@", name, …args] — the engine then skips that directive for
    // this host even when it comes from a parent domain.
    const isExc = line.includes("#@#+js(");
    const parsed = parseLine(isExc ? line.replace("#@#+js(", "##+js(") : line);
    if (!parsed) { dropped++; if (!quiet) console.warn("  drop:", line.trim()); continue; }
    const d = isExc ? ["#@"].concat(parsed.directive) : parsed.directive;
    for (const h of parsed.hosts) (map[h] = map[h] || []).push(d);
    for (const e of parsed.entities) (emap[e] = emap[e] || []).push(d);
    // "~sub.example.com": an exception entry there (the engine cancels the directive
    // on that host even when it comes from a parent domain or an entity).
    if (!isExc) for (const n of parsed.negated) {
      const target = ENTITY_RE.test(n) ? emap : map;
      (target[n] = target[n] || []).push(["#@"].concat(parsed.directive));
    }
    kept++;
  }
  // list.txt (main.js) may name entities too: they sit in the same MAP under "name.*".
  const mapJson = JSON.stringify(Object.assign({}, map, emap));
  const POLICY_MARKER = "/*__SCRIPTLET_POLICY__*/";
  if (!engine.includes(POLICY_MARKER)) { console.error("ERROR: engine.js is missing the /*__SCRIPTLET_POLICY__*/ marker"); process.exit(1); }
  const MARKER = "/*__SCRIPTLET_MAP__*/{}";
  const POPUP_MARKER = "/*__POPUP_HOSTS__*/[]";
  if (!engine.includes(POPUP_MARKER)) { console.error("ERROR: engine.js is missing the /*__POPUP_HOSTS__*/[] marker"); process.exit(1); }
  if (!engine.includes(MARKER)) {
    console.error("ERROR: engine.js is missing the /*__SCRIPTLET_MAP__*/{} injection point");
    process.exit(1);
  }
  const header =
    "// GENERATED by tools/build_scriptlets.mjs from scriptlets/list.txt — DO NOT EDIT.\n" +
    "// Edit scriptlets/engine.js (code) or scriptlets/list.txt (data) and rebuild.\n";
  // Function replacement: a plain-string replacement would interpret $$, $&,
  // $` and $' — and args legitimately contain "$" (regex anchors like /ads\.js$/).
  // Inline the policy first (the engine references SA_POLICY), then bake the MAP.
  const popupJson = JSON.stringify(POPUP_HOSTS);
  if (!engine.includes(ROLE_MARKER)) { console.error(`ERROR: engine.js is missing the ${ROLE_MARKER} marker`); process.exit(1); }
  const out = header + engine.replace(POLICY_MARKER, () => POLICY_SRC).replace(MARKER, () => mapJson).replace(POPUP_MARKER, () => popupJson).replace(ROLE_MARKER, () => '"global"');
  // Paranoia: a String.replace "$1" artifact would be valid JS and a silent breakage.
  if (/^\$\d+$/m.test(out) || /^\$\d+$/m.test(engine)) { console.error("ERROR: $N replacement artifact in engine/main.js"); process.exit(1); }
  return { out, map, emap, kept, dropped };
}

// The chunk build (6.0): the same engine with no baked MAP, no popup guard and the
// "chunk" role — it only runs the uBO data chunk registered right before it.
const ROLE_MARKER = '/*__ENGINE_ROLE__*/"global"';
const CHUNK_ENGINE = "scriptlets/ubo_engine.js";
const OWN_HOSTS = ["www.youtube.com"]; // uBO rules our own code replaces there (see the chunk build)
function chunkEngine(engine) {
  const header =
    "// GENERATED by tools/build_scriptlets.mjs: the chunk build of scriptlets/engine.js — DO NOT EDIT.\n" +
    "// Registered right after a uBO data file (scriptlets/ubo/dNN.js); runs only where this page's host chain is in it.\n";
  return header + engine.replace("/*__SCRIPTLET_POLICY__*/", () => POLICY_SRC).replace("/*__SCRIPTLET_MAP__*/{}", () => "{}")
    .replace("/*__POPUP_HOSTS__*/[]", () => "[]").replace(ROLE_MARKER, () => '"chunk"');
}

// The manifest content script that carries scriptlets/ubo/entities.js: Chrome injects
// it (before the registered engine) only where one of its include_globs matches.
const ENTITY_FILE = "scriptlets/ubo/entities.js";
const UBO_INDEX_FILE = "scriptlets/ubo_index.json";
function manifestWithEntities(names) {
  const m = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
  const cs = (m.content_scripts || []).filter((c) => !(c.js || []).includes(ENTITY_FILE));
  if (names.length) {
    cs.push({
      matches: ["<all_urls>"], include_globs: names.map((n) => "*://*" + n.slice(0, -1) + "*/*"),
      js: [ENTITY_FILE], run_at: "document_start", all_frames: true, world: "MAIN",
    });
  }
  m.content_scripts = cs;
  return JSON.stringify(m, null, 2) + "\n";
}

// Directive ARGUMENTS are needles ("eval(", "new Function") — data, but a store
// scanner reading the file cannot tell. Escape them inside the JSON strings
// (\u0028 / \u0020 decode to the same characters at runtime).
// No word boundary (6.5): in the uBO data a needle follows a "\t" escape ("…\tnew Function(") — "tnew" has none.
// Raw whitespace in JSON text is only ever spaces (tabs and newlines are escaped), so each one is kept as \u0020.
function dataJson(v) {
  return JSON.stringify(v).replace(/eval( *)\(/g, "eval$1\\u0028").replace(/new( +)Function/g, (m, sp) => "new" + "\\u0020".repeat(sp.length) + "Function");
}

function checkOrWrite(path, content, check, label) {
  if (check) {
    let current = null;
    try { current = readFileSync(path, "utf8"); } catch (e) {}
    if (current !== content) {
      console.error(`ERROR: ${label} is stale — run: node tools/build_scriptlets.mjs`);
      process.exit(1);
    }
    return;
  }
  writeFileSync(path, content);
}

function main() {
  const check = process.argv.includes("--check");
  const engine = readFileSync(ENGINE, "utf8");
  const lines = readFileSync(LIST, "utf8").split("\n");
  assertNamesInSync(engine);

  const { out, map, kept, dropped } = bake(engine, lines);
  const hosts = Object.keys(map).filter((h) => h !== "");
  const meta = {
    generated: true,
    directives: kept,
    dropped,
    global: (map[""] || []).length,
    hosts,
    popupHosts: POPUP_HOSTS.length,
  };
  checkOrWrite(OUT, out, check, "scriptlets/main.js");
  if (META && !check) writeFileSync(META, JSON.stringify(meta, null, 2) + "\n");

  // uBlock Origin directives (scriptlets/list_ubo.txt, DATA from build_filters.mjs):
  // same validator, written as data files by top-level domain (scriptlets/ubo/dNN.js, tools/ubo_data.mjs)
  // that the service worker registers on their TLDs right before the chunk build of the engine
  // (scriptlets/ubo_engine.js), which looks up only this page's host chain in it.
  let uboNote = "";
  const UBO_LIST = join(ROOT, "scriptlets", "list_ubo.txt");
  if (!argOf("--out") && existsSync(UBO_LIST)) {
    const uboLines = readFileSync(UBO_LIST, "utf8").split("\n");
    const ubo = bake(engine, uboLines, { quiet: true });
    delete ubo.map[""]; // never global: build_filters.mjs already leaves those out
    // Hosts whose job our own code does (6.2.0, when the engine started reading www.<site> keys): on
    // www.youtube.com youtube_main.js does what these rules do (6.1.1) — a second set of hooks on the most
    // watched page would be a second trace for YouTube to find, and it never ran before 6.2.0 either.
    for (const h of OWN_HOSTS) delete ubo.map[h];
    // main.js (global) no longer sees the chunk data, so a uBO exception (#@#+js) aimed at one of
    // OUR global directives would silently stop working — refuse the build instead (6.0).
    const globals = new Set((map[""] || []).map((d) => d.join("\u0001")));
    const hits = Object.entries(ubo.map).flatMap(([h, list]) => list.filter((d) => d[0] === "#@" && globals.has(d.slice(1).join("\u0001"))).map(() => h));
    if (hits.length) { console.error("ERROR: uBO exceptions target global directives on " + hits.slice(0, 5).join(", ") + " — main.js would not see them"); process.exit(1); }
    checkOrWrite(join(ROOT, CHUNK_ENGINE), chunkEngine(engine), check, CHUNK_ENGINE);
    // 6.5: the data by top-level domain (tools/ubo_data.mjs) — the SW registers each file on its TLDs
    // (`*://*.de/*`, ~320 patterns), instead of 64 chunks on 16 817 host patterns that Chrome copied into
    // every renderer (~9 MB per page process); a page parses only its own TLD's file.
    mkdirSync(join(ROOT, "scriptlets", "ubo"), { recursive: true });
    const groups = groupUboByTld(ubo.map);
    const index = [];
    const seen = new Set([ENTITY_FILE]);
    let dataBytes = 0, nHosts = 0;
    groups.forEach((g, k) => {
      const file = `scriptlets/ubo/d${String(k).padStart(2, "0")}.js`;
      const src = "// GENERATED by tools/build_scriptlets.mjs from the uBlock Origin filters, AdGuard Base and AdGuard Social Media (all GPL-3.0) — DATA, not code.\n" +
        'Object.defineProperty(document, "__tbabScriptletChunk", { value: ' + dataJson(encodeUboData(g.map)) + ", configurable: true });\n";
      checkOrWrite(join(ROOT, file), src, check, file);
      seen.add(file);
      index.push({ file, tlds: g.tlds });
      dataBytes += src.length;
      nHosts += Object.keys(g.map).length;
    });
    const lost = Object.keys(ubo.map).length - nHosts;
    if (lost) console.warn(`uBO: ${lost} host(s) without a name as top-level domain (an IP address) left out`);
    checkOrWrite(join(ROOT, UBO_INDEX_FILE), JSON.stringify(index) + "\n", check, UBO_INDEX_FILE);
    if (!check) for (const f of readdirSync(join(ROOT, "scriptlets", "ubo"))) if (!seen.has("scriptlets/ubo/" + f)) unlinkSync(join(ROOT, "scriptlets", "ubo", f));
    // Entities: one data file + the manifest entry that injects it where it can apply.
    // It removes itself after this tick if no engine took it (protection off, site
    // allowed): nothing of ours is left on the page.
    const names = Object.keys(ubo.emap).sort();
    const entSrc = "// GENERATED by tools/build_scriptlets.mjs from the uBlock Origin filters, AdGuard Base and AdGuard Social Media (all GPL-3.0) — DATA, not code.\n" +
      'Object.defineProperty(document, "__tbabScriptletEntities", { value: ' + dataJson(Object.fromEntries(names.map((k) => [k, ubo.emap[k]]))) + ", configurable: true });\n" +
      'setTimeout(function () { try { delete document.__tbabScriptletEntities; } catch (e) {} }, 0);\n';
    checkOrWrite(join(ROOT, ENTITY_FILE), entSrc, check, ENTITY_FILE);
    checkOrWrite(join(ROOT, "manifest.json"), manifestWithEntities(names), check, "manifest.json (entity content script)");
    const big = Math.round(Math.max(...index.map((g) => readFileSync(join(ROOT, g.file), "utf8").length)) / 1024);
    uboNote = `; uBO: ${ubo.kept} directive(s) on ${nHosts} host(s) in ${index.length} files by top-level domain (${Math.round(dataBytes / 1024)} KB, the largest ${big} KB) + ${names.length} entities (${ubo.dropped} dropped by the validator)`;
  }

  if (check) { console.log("scriptlets: main.js is up to date" + (uboNote ? " (+ uBO chunks)" : "")); return; }
  console.log(
    `scriptlets: ${kept} directive(s) baked (${meta.global} global, ${hosts.length} host-scoped), ${dropped} dropped` + uboNote
  );
}

main();
