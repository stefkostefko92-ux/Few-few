#!/usr/bin/env node
// artifact-dir.mjs — артефактът на флота като ПАПКА от малки файлове, а не като три монолита.
//
// ЗАЩО (11.12.2026). `build-artifact.mjs` прави `galaxy-artifact.html` (1,17 MB), `galaxy.html` (≈4 MB) и
// `portraits.json` (0,9 MB). Публикуващият трябва да ПРОЧЕТЕ всичко, което публикува, а ≈6 MB текст не се
// чете — правилото „поука ⇒ артефактът се публикува“ (Stop куката artifact-sync) стана неизпълнимо.
// Тук всяка страница е тънка обвивка (разметка + връзки), кодът е във файлове, които се качват само при
// смяна, а данните са ПО АГЕНТ: поука на един агент = неговият файл + индексът (десетки KB).
// Artifact пази непраснатите файлове при качване в режим patch, затова се качва само разликата.
//
//   node tools/docs/artifact-dir.mjs <папка> [--ref <ref> | --worktree] [--live <list_files.json>] [--batch-kb 150]
//   node tools/docs/artifact-dir.mjs --mark-published <sha> <папка>     # СЛЕД успешно публикуване
//
// Разликата се смята спрямо ЖИВИЯ артефакт (`--live`: JSON-а от list_files, `{files:[{path,sha256}]}`).
// Резерв: манифестът в `.git/agents-artifact.json` — само локален за този clone (нов облачен контейнер го
// няма, а и друг clone може да е публикувал междувременно), затова живият списък е първият избор.
//
// Изходът (папката):
//   index.html               страницата „Агентите“ (app.html) — без обвивка, публикуването я слага
//   app-N.css / app-N.js     стилът и кодът ѝ
//   galaxy.html              таблото-галактика (agents-dashboard/index.html) — цял документ
//   galaxy-N.css/.js         стилът и кодът му (генерираните блокове, главният, интерактивният слой); FALLBACK е
//                            празен, данните идват от data/
//   galaxy.js, mascot3d.js, waiting.js   както са в таблото; galaxy.jpg — фонът (беше base64)
//   docs.js                  ИНДЕКС на CLAUDE.md файловете (път, заглавие, редове) с адрес в GitHub —
//                            пълните текстове (1,25 MB) не влизат
//   data/index.json          ЕДИН индекс: meta + реда на агентите + `app` (екипи, маскоти, описания на уменията)
//   data/library.json        всички умения с имената на справките — раздел „Умения“, тегли се при отваряне
//   data/agents/<id>.json    ЕДИН файл на агент за двете страници (изрязан до обединението на ползваното);
//                            личността за чата НЕ е файл — app.html я сглобява от профила (personaText)
//   (лек артефакт, 11.12.2026: без data/app/ и data/persona/ — първото качване ≈ половината)
//   mascots/<id>-icon3d.webp, mascots/<id>-portrait3d.webp   само растер (никога SVG)

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findSecretsIn } from "./artifact-secrets.mjs";
import {
  ARTIFACT_URL, dashReader, repoReader, memoryTip, statePath, stripDocumentWrapper, galaxyDocument,
  assertPublishable, fastForwardLocalMemory,
} from "./build-artifact.mjs";
import { buildAppData, TOOL_INFO } from "./agents-app.mjs";
import { findFallbackBlock } from "../lib/dashboard-fallback.mjs";
import { isMain } from "../lib/is-main.mjs";

const ROOT = process.env.CLAUDE_PROJECT_DIR || join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DASH = join(ROOT, "agents-dashboard");
export const REPO_BLOB = "https://github.com/stefkostefko92-ux/Few-few/blob/main/";
export const BATCH_KB = 150;
export const MANIFEST = ".manifest.json";
const ID_RE = /^[a-z0-9-]+$/;

// ── Галактиката ──────────────────────────────────────────────────────────────────────────────────────
// Редът, който тегли данните. Заменя се ЦЕЛИЯТ ред: при грешка оригиналът пада в `.catch(() => boot())`
// с вградения FALLBACK — а тук FALLBACK е празен, т.е. тихо празно публично табло. Вместо това —
// видимо съобщение. Сменен ли е редът в таблото, билдът спира (fail closed), не гадае.
export const AGENTS_LOAD = 'fetch("./agents.json").then(r => { if (!r.ok) throw 0; return r.json(); }).then(d => { DATA = d; boot(); }).catch(() => boot());';
export const AGENTS_LOAD_DIR = `// Артефактът е папка (tools/docs/artifact-dir.mjs): данните са по агент, качват се само сменените.
function fetchAgents() {
  const get = (p) => fetch(p).then((r) => { if (!r.ok) throw new Error(p + ": " + r.status); return r.json(); });
  // Файлът на агента е общ със страницата „Агентите“: нейното поле \`app\` не влиза в таблото (същото като agents.json).
  return get("./data/index.json").then((ix) => Promise.all((ix.agents || []).filter((id) => /^[a-z0-9-]+$/.test(id))
    .map((id) => get("./data/agents/" + id + ".json"))).then((agents) => ({ meta: ix.meta || {}, agents: agents.map(({ app, ...a }) => a) })));
}
function agentsLoadFailed() {
  const n = document.createElement("div");
  n.setAttribute("role", "alert");
  n.style.cssText = "position:fixed;z-index:10000;left:50%;top:16px;transform:translateX(-50%);max-width:90vw;padding:10px 16px;border-radius:12px;background:#3a1020;color:#fff;font:600 14px/1.4 system-ui,sans-serif";
  n.textContent = "Данните на агентите не се заредиха. Презареди страницата.";
  document.body.appendChild(n);
}
// boot() след DOMContentLoaded: кодът е в няколко файла (виж galaxyPage) и всички трябва да са изпълнени.
const domReady = new Promise((r) => (document.readyState === "loading" ? addEventListener("DOMContentLoaded", r, { once: true }) : r()));
Promise.all([fetchAgents(), domReady]).then(([d]) => { DATA = d; boot(); }, agentsLoadFailed);`;
const GALAXY_RE = /const GALAXY_SRC = "data:image\/jpeg;base64,([A-Za-z0-9+/=]+)";/;
// Генерираните блокове (teams.mjs, mascot-theme.mjs) — литерали, сменят се отделно от кода; отиват в свой
// файл ПРЕДИ главния (top-level `const` в класически скрипт се вижда от следващите).
const GEN_BLOCKS = [
  /\/\* TEAMS:BEGIN[^\n]*\n[\s\S]*?\/\* TEAMS:END \*\/\n/,
  /\/\* MASCOT-INLINE:START[^\n]*\n[\s\S]*?\/\* MASCOT-INLINE:END \*\/\n/,
];
// Интерактивният слой е самостоятелен IIFE на най-горно ниво — отделен файл, за да е главният под лимита на партида.
export const SPLIT_BEFORE = "/* ============================ Интерактивен слой";

/**
 * ЕДИН файл на агент за двете страници (data/agents/<id>.json) — записът от agents.json, изрязан до
 * обединението на това, което страниците ДОКАЗАНО четат (grep 11.12.2026):
 *   галактиката (index.html, galaxy.js, waiting.js, mascot3d.js): `evolution` — последният елемент и
 *     `.slice(-6)`; `activity` — `.slice(-8)`; `knowledge` — `lessons ?? sources`; `recentLessons` — всички;
 *   „Агентите“ (cardOf в app.html = buildAppData): `evolution` по номер на версия — последните 8 и най-новите
 *     „Научи:“ до 12 поуки; `knowledge.priorArt`; плюс `app` — полетата, които не се извеждат от записа.
 * От `evolution` остават само нужните елементи, в реда на масива — „последните N“ и за двете са същите.
 */
export const GALAXY_KEEP = { evolution: 6, activity: 8 };
const APP_EVO = 8, APP_LESSONS = 12;
/** Полетата на картата от дефиницията/екипите/уменията — единствените, които отиват в `app` на файла. */
const APP_ONLY = new Set(["when", "team", "skills", "model", "effort", "tools"]);
const verNum = (v) => String(v || "0").split(".").map(Number).reduce((a, n, i) => a + n / 1000 ** i, 0);

/** Елементите на `evolution`, нужни на някоя от страниците (в реда на масива). */
export function evolutionKeep(evo = []) {
  const keep = new Set();
  for (let i = Math.max(0, evo.length - GALAXY_KEEP.evolution); i < evo.length; i++) keep.add(i);
  const sorted = evo.map((_, i) => i).sort((x, y) => verNum(evo[x].version) - verNum(evo[y].version));
  for (const i of sorted.slice(-APP_EVO)) keep.add(i);
  const seen = new Set(); // freshLessons: най-новите „Научи:“ до 12 различни (по първите 60 знака)
  for (const i of [...sorted].reverse()) {
    if (seen.size >= APP_LESSONS) break;
    const d = String(evo[i].detail || "");
    if (!/^Научи:/.test(d)) continue;
    keep.add(i);
    const key = d.replace(/^Научи:\s*/, "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (key) seen.add(key);
  }
  return evo.filter((_, i) => keep.has(i));
}

/** Изрязаният запис без `app` (полетата, които и двете страници четат от agents.json). */
export function trimAgent(a) {
  if ("app" in a) throw new Error(`${a.id}: agents.json има поле „app“ — сблъсък с общия файл на артефакта`);
  const out = { ...a, evolution: evolutionKeep(a.evolution || []) };
  if (Array.isArray(a.activity)) out.activity = a.activity.slice(-GALAXY_KEEP.activity);
  if (a.knowledge && typeof a.knowledge === "object") {
    const k = {};
    for (const f of ["lessons", "sources"]) if (a.knowledge[f] !== undefined) k[f] = a.knowledge[f];
    if (Array.isArray(a.knowledge.priorArt) && a.knowledge.priorArt.length) k.priorArt = a.knowledge.priorArt;
    out.knowledge = k;
  }
  return out;
}

const json = (v) => `${JSON.stringify(v)}\n`;
const checkId = (id) => { if (!ID_RE.test(String(id))) throw new Error(`неочаквано id на агент: ${id}`); return id; };
/** JSON с подредени ключове — за сравнение на карти (редът на ключовете не е поведение). */
const canon = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));

/** cardOf и personaText от app.html (блокът CARD) — същият код, който тече в браузъра. */
export function appCode(appHtml) {
  const b = appHtml.indexOf("/* CARD:BEGIN"), e = appHtml.indexOf("/* CARD:END */");
  if (b === -1 || e === -1 || e < b) throw new Error("app.html няма блока CARD (cardOf/personaText) — страницата е сменена");
  return new Function(`"use strict";\n${appHtml.slice(b, e)}\nreturn { cardOf, personaText };`)();
}

/**
 * data/index.json (meta + реда на агентите + `app`: екипи, маскоти, описания на уменията, инструментите) и
 * data/agents/<id>.json. Fail closed: картата, която app.html сглобява от файла, трябва да е ТОЧНО картата от
 * buildAppData — иначе „Агентите“ би показала друго от вградения вид.
 */
export function dataFiles(roster, appData, mascots, toolInfo, cardOf) {
  const cards = new Map(appData.agents.map(({ persona, ...c }) => [c.id, c]));
  const skills = {};
  for (const c of cards.values()) for (const s of c.skills) {
    if (s.id in skills && skills[s.id] !== s.desc) throw new Error(`умението ${s.id} има две описания`);
    skills[s.id] = s.desc;
  }
  const ixApp = { updated: appData.updated, teams: appData.teams, mascots, skills, skillCount: appData.library.length, toolInfo };
  const files = [{ path: "data/index.json", data: json({ meta: roster.meta || {}, agents: roster.agents.map((a) => checkId(a.id)), app: ixApp }) }];
  // Библиотеката е отделен файл: мени се само с уменията, не с всяка поука, и се тегли чак при отваряне.
  files.push({ path: APP_LIBRARY, data: json({ skills: appData.library }) });
  for (const a of roster.agents) {
    const card = cards.get(a.id);
    if (!card) throw new Error(`${a.id}: няма карта от buildAppData`);
    const u = trimAgent(a), derived = cardOf(u, ixApp), app = {};
    for (const [k, v] of Object.entries(card)) {
      if (k === "skills") { if (v.length) app.skills = v.map(({ id, owner, preload }) => ({ id, owner, preload })); continue; }
      if (canon(v) !== canon(derived[k])) app[k] = v;
    }
    // Само полетата, които НЕ се извеждат от agents.json (дефиницията, екипите, уменията). Друго поле тук значи,
    // че cardOf в app.html вече смята различно от buildAppData — спри, не го пренасяй тихо (и по-тежко).
    const extra = Object.keys(app).filter((k) => !APP_ONLY.has(k));
    if (extra.length) throw new Error(`${a.id}: картата от общия файл ≠ buildAppData (${extra.join(", ")}) — провери cardOf в app.html`);
    if (Object.keys(app).length) u.app = app;
    const back = cardOf(u, ixApp);
    if (canon(back) !== canon(card)) {
      const diff = Object.keys(card).filter((k) => canon(back[k]) !== canon(card[k]));
      throw new Error(`${a.id}: картата от общия файл ≠ buildAppData (${diff.join(", ") || "ключове"}) — провери cardOf в app.html`);
    }
    files.push({ path: `data/agents/${a.id}.json`, data: json(u) });
  }
  return files;
}

/**
 * Вградените `<style>` и обикновени `<script>` → `<prefix>-N.css/js` на същото място и в същия ред.
 * Класическите скриптове по `src` се изпълняват в реда си и делят глобалния обхват — поведението е като
 * при вградените. `src=…`, importmap и `application/json` остават. ЕДИН проход по документа: съдържанието
 * на скрипт се поглъща цяло, затова `<style>` в низ вътре в скрипт не се пипа (бъг на първата версия).
 */
export function splitInline(html, prefix) {
  const assets = [];
  let n = 0;
  html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>|<style\b([^>]*)>([\s\S]*?)<\/style>/g, (all, attrs, js, cssAttrs, css) => {
    if (css !== undefined) {
      if (cssAttrs.trim() !== "") return all;
      const path = `${prefix}-${++n}.css`;
      assets.push({ path, data: `${css.trim()}\n` });
      return `<link rel="stylesheet" href="./${path}">`;
    }
    if (attrs.trim() !== "") return all;
    const path = `${prefix}-${++n}.js`;
    assets.push({ path, data: `${js.trim()}\n` });
    return `<script src="./${path}"></script>`;
  });
  return { html, assets };
}

/** Таблото-галактика: цял документ без вграден код и данни. */
export function galaxyPage(indexHtml) {
  let html = stripDocumentWrapper(indexHtml);
  const b = findFallbackBlock(html);
  if (!b) throw new Error("няма `const FALLBACK = {…}` в таблото — сменено е");
  // Празен и НЕПРОМЕНЛИВ (без meta.updated): иначе кодът би се сменял с всяка поука. meta идва от data/index.json.
  html = html.slice(0, b.begin) + JSON.stringify({ meta: {}, agents: [] }) + html.slice(b.end + 1);
  if (html.split(AGENTS_LOAD).length !== 2) throw new Error("редът, който тегли agents.json, е сменен — обнови AGENTS_LOAD в artifact-dir.mjs");
  html = html.replace(AGENTS_LOAD, () => AGENTS_LOAD_DIR);
  let jpg = null;
  const g = GALAXY_RE.exec(html);
  if (g) { jpg = Buffer.from(g[1], "base64"); html = html.replace(GALAXY_RE, 'const GALAXY_SRC = "./galaxy.jpg";'); }
  const start = html.lastIndexOf("<script>", html.indexOf("const FALLBACK"));
  const end = html.indexOf("</script>", start);
  let main = html.slice(start + "<script>".length, end), gen = "";
  for (const re of GEN_BLOCKS) { const m = re.exec(main); if (m) { gen += m[0]; main = main.replace(re, ""); } }
  const cut = main.indexOf(SPLIT_BEFORE);
  if (cut > 0 && main.indexOf(SPLIT_BEFORE, cut + 1) === -1) main = `${main.slice(0, cut)}</script>\n<script>\n${main.slice(cut)}`;
  html = `${html.slice(0, start)}${gen ? `<script>\n${gen}</script>\n` : ""}<script>${main}${html.slice(end)}`;
  const { html: inner, assets } = splitInline(html, "galaxy");
  return { html: galaxyDocument(inner), assets, jpg };
}

/** Индексът на CLAUDE.md файловете на мястото на docs.js: таблото рисува всеки като кратка бележка с адрес. */
export function docsIndex(docsJs, repoBlob = REPO_BLOB) {
  const m = /window\.__DOCS__\s*=\s*(\{[\s\S]*\})\s*;\s*var docs\s*=\s*window\.__DOCS__\s*;?\s*$/.exec(String(docsJs).trim());
  if (!m) throw new Error("docs.js не е във формата на collect-claude-md.mjs");
  const src = JSON.parse(m[1]);
  const files = (src.files || []).filter((f) => /^[\w./-]+$/.test(f.path || "")).map((f) => ({
    path: f.path,
    title: f.title || f.path,
    lines: f.lines || 0,
    bytes: f.bytes || 0,
    content: [
      `# ${f.title || f.path}`,
      `**${f.lines || 0} реда · ${Math.max(1, Math.round((f.bytes || 0) / 1024))} KB** — пълният текст не се публикува в артефакта, за да остане лек.`,
      `Чети го в репото: \`${repoBlob}${f.path}\``,
    ].join("\n"),
  }));
  const index = { generated: src.generated || "", index: true, files };
  return `// АВТО-ГЕНЕРИРАН от tools/docs/artifact-dir.mjs — индекс на CLAUDE.md файловете (без пълния текст).\nwindow.__DOCS__ = ${JSON.stringify(index, null, 1)};\nvar docs = window.__DOCS__;\n`;
}

// ── Страницата „Агентите“ ─────────────────────────────────────────────────────────────────────────────
const APP_DATA_RE = /<script type="application\/json" id="app-data">[\s\S]*?<\/script>/;
export const APP_INDEX = "data/index.json";
export const APP_LIBRARY = "data/library.json";

/** app.html → тънка обвивка: `app-data` носи само адреса на индекса; стилът и кодът — във файлове. */
export function appPage(appHtml) {
  let html = stripDocumentWrapper(appHtml);
  if (!APP_DATA_RE.test(html)) throw new Error("app.html няма място за данни (app-data) — страницата е сменена");
  html = html.replace(APP_DATA_RE, () => `<script type="application/json" id="app-data">${JSON.stringify({ from: APP_INDEX })}</script>`);
  return splitInline(html, "app");
}

// ── Целият билд ───────────────────────────────────────────────────────────────────────────────────────
/**
 * Списък файлове {path, data, text}. `dash` чете таблото (връх на паметта или папка), `repo` — репото
 * (дефиниции, екипи, умения), `appHtml` — шаблонът на „Агентите“ (КОД — от работното дърво, като buildApp).
 */
export function buildDir({ dash, repo, appHtml }) {
  const roster = JSON.parse(dash.read("agents.json"));
  const ids = roster.agents.map((a) => checkId(a.id));
  const have = new Set(dash.list("mascots"));
  const files = [];
  const text = (path, data) => files.push({ path, data, text: true });
  const bin = (path, data) => files.push({ path, data, text: false });

  // Страницата „Агентите“
  const app = appPage(appHtml);
  text("index.html", app.html);
  for (const a of app.assets) text(a.path, a.data);
  const mascots = { icons: {}, portraits: {} };
  const missing = [];
  for (const id of ids) for (const [kind, map] of [["icon3d", mascots.icons], ["portrait3d", mascots.portraits]]) {
    const f = `${id}-${kind}.webp`;
    if (!have.has(f)) { missing.push(f); continue; }
    map[id] = `mascots/${f}`;
    bin(`mascots/${f}`, dash.readBuf(`mascots/${f}`));
  }

  // Галактиката
  const g = galaxyPage(dash.read("index.html"));
  text("galaxy.html", g.html);
  for (const a of g.assets) text(a.path, a.data);
  if (g.jpg) bin("galaxy.jpg", g.jpg);
  const code = [g.html, ...g.assets.map((a) => a.data)].join("\n");
  for (const f of ["galaxy.js", "mascot3d.js", "waiting.js"]) if (code.includes(`./${f}`)) text(f, dash.read(f));
  if (code.includes("./docs.js")) text("docs.js", docsIndex(dash.read("docs.js")));
  for (const f of dataFiles(roster, buildAppData(repo), mascots, TOOL_INFO, appCode(appHtml).cardOf)) text(f.path, f.data);

  assertDir(files);
  return { files, missing };
}

/** Пазачите на изхода — fail closed. */
export function assertDir(files) {
  const paths = new Set();
  for (const f of files) {
    if (paths.has(f.path)) throw new Error(`двоен път в билда: ${f.path}`);
    paths.add(f.path);
    if (/\.svg$/i.test(f.path)) throw new Error(`SVG в артефакта (${f.path}) — само растер`);
    if (!f.text && !/\.(webp|png|jpe?g)$/i.test(f.path)) throw new Error(`неочакван двоичен файл: ${f.path}`);
  }
  const page = files.find((f) => f.path === "index.html");
  if (!page) throw new Error("няма index.html");
  assertPublishable(page.data); // главната страница е без обвивка (публикуването я слага) + тайни
  for (const f of files.filter((x) => x.text && /\.html$/.test(x.path))) {
    // Обвивките не носят код и данни: всеки вграден <script> е с `src`, importmap или JSON без `<`.
    for (const m of String(f.data).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      const [, attrs, body] = m;
      if (/\bsrc=/.test(attrs)) continue;
      if (/type="(importmap|application\/json)"/.test(attrs) && !/</.test(body) && body.length < 4096) continue;
      throw new Error(`${f.path}: вграден код/данни в обвивката (${attrs.trim() || "<script>"}, ${body.length} знака)`);
    }
    if (/<style\b/i.test(f.data)) throw new Error(`${f.path}: вграден <style> в обвивката`);
    if (/data:image\/[a-z+]+;base64,/i.test(f.data)) throw new Error(`${f.path}: base64 картинка в обвивката`);
  }
  for (const f of files.filter((x) => x.text && /\.(js|css)$/.test(x.path)))
    if (/data:image\/[a-z+]+;base64,[A-Za-z0-9+/]{2000}/.test(f.data)) throw new Error(`${f.path}: голяма base64 картинка — изнеси я като файл`);
  if (files.some((f) => /<svg\b/i.test(f.data) && /^app-/.test(f.path))) throw new Error("SVG в страницата „Агентите“");
  // Тайни: по ВСЕКИ текстов файл, който излиза (страници, код, данни) — същият списък като secret-scan.
  const leaks = files.filter((f) => f.text).flatMap((f) => findSecretsIn(String(f.data)).map((l) => `${f.path}: ${l.name} · ред ${l.line}, кол. ${l.col}`));
  if (leaks.length) throw new Error(`шаблон за тайна в билда — НЕ публикувай (махни я от източника):\n  ${leaks.join("\n  ")}`);
  return true;
}

// ── Разлика и партиди ─────────────────────────────────────────────────────────────────────────────────
const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const bytesOf = (f) => Buffer.byteLength(f.data);
export const manifestOf = (files) => Object.fromEntries(files.map((f) => [f.path, sha(Buffer.from(f.data))]));

/** Живият списък (list_files): `{files:[{path, sha256}]}`, масив или карта път → sha. sha256 в hex или base64. */
export function parseLive(src) {
  const j = typeof src === "string" ? JSON.parse(src) : src;
  const list = Array.isArray(j) ? j : Array.isArray(j?.files) ? j.files : j?.files && typeof j.files === "object"
    ? Object.entries(j.files).map(([path, v]) => ({ path, sha256: typeof v === "string" ? v : v?.sha256 })) : null;
  if (!list) throw new Error("живият списък не е във формата {files:[{path, sha256}]}");
  const out = {};
  for (const f of list) {
    const p = String(f.path || "").replace(/^\.?\//, "");
    if (!p) continue;
    let h = f.sha256 ?? f.sha ?? null;
    if (typeof h === "string" && !/^[0-9a-f]{64}$/i.test(h) && /^[A-Za-z0-9+/]{43}=$/.test(h)) h = Buffer.from(h, "base64").toString("hex");
    out[p] = typeof h === "string" ? h.toLowerCase() : null; // null = непознат хеш → качва се
  }
  return out;
}

/** Нови, сменени и остарели пътища спрямо публикуваното. Без `prev` всичко е ново, а остарелите — непознати. */
export function diffManifest(prev, next) {
  const added = [], changed = [];
  for (const p of Object.keys(next)) {
    if (!prev || !(p in prev)) added.push(p);
    else if (prev[p] !== next[p]) changed.push(p);
  }
  const removed = prev ? Object.keys(prev).filter((p) => !(p in next)).sort() : [];
  return { added, changed, removed };
}

/**
 * Безопасен ред: първо растерът, данните по агент и индексите, после кодът, накрая обвивките — така между
 * партидите старата страница остава цяла (не вижда новите файлове), а новата обвивка идва, когато всичко,
 * което зарежда, вече е горе. Индексите след файловете по агент: нов агент в индекса без файл = счупена карта.
 */
export function rankOf(path) {
  if (!/\.(json|js|css|html)$/.test(path)) return 0;
  if (/^data\/agents\//.test(path)) return 1;
  if (path.startsWith("data/")) return 2;
  if (/\.(js|css)$/.test(path)) return 3;
  if (path === "galaxy.html") return 4;
  if (path === "index.html") return 5;
  return 3;
}

/** Партиди ≤ limitKb текст (растерът не се чете — не се брои в лимита); обвивките винаги в последната. */
export function planBatches(files, paths, limitKb = BATCH_KB) {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const sorted = [...paths].sort((a, b) => rankOf(a) - rankOf(b) || a.localeCompare(b));
  const limit = limitKb * 1024, batches = [];
  let cur = null;
  const open = () => { cur = { paths: [], text: 0, bin: 0, shells: false }; batches.push(cur); };
  for (const p of sorted) {
    const f = byPath.get(p), size = bytesOf(f), shell = rankOf(p) >= 4;
    if (!cur || (shell && !cur.shells && cur.paths.length && cur.text + size > limit) || (f.text && cur.text && cur.text + size > limit)) open();
    cur.paths.push(p);
    if (shell) cur.shells = true;
    if (f.text) cur.text += size; else cur.bin += size;
  }
  return batches.map((b) => ({ ...b, over: b.text > limit }));
}

function readState() {
  try { return JSON.parse(readFileSync(statePath(), "utf8")); } catch { return {}; }
}
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

/** Докладът за публикуване (чист текст; CLI-ят го печата, тестът го чете). */
export function report({ files, prev, prevFrom, limitKb = BATCH_KB }) {
  const next = manifestOf(files);
  const { added, changed, removed } = diffManifest(prev, next);
  const up = [...added, ...changed];
  const byPath = new Map(files.map((f) => [f.path, f]));
  const textUp = up.filter((p) => byPath.get(p).text).reduce((s, p) => s + bytesOf(byPath.get(p)), 0);
  const binUp = up.filter((p) => !byPath.get(p).text).reduce((s, p) => s + bytesOf(byPath.get(p)), 0);
  const batches = planBatches(files, up, limitKb);
  return { next, added, changed, removed, up, textUp, binUp, batches, prevFrom };
}

if (isMain(import.meta.url)) {
  const argv = process.argv.slice(2);
  const VALUE = ["--ref", "--live", "--mark-published", "--batch-kb"];
  const flag = (k) => { const i = argv.indexOf(k); return i === -1 ? null : (argv[i + 1] || ""); };
  const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE.includes(argv[i - 1]));
  const out = positional[0];
  if (!out) {
    console.error("употреба: node tools/docs/artifact-dir.mjs <папка> [--ref <ref> | --worktree] [--live <list_files.json>] [--batch-kb 150]\n" +
      "          node tools/docs/artifact-dir.mjs --mark-published <sha> <папка>");
    process.exit(2);
  }
  const mark = flag("--mark-published");
  if (mark !== null) {
    // Пълният sha: куката сравнява върха с публикуваното като низ (съкратен sha = вечно „непубликувано“).
    const tip = mark ? (spawnSync("git", ["rev-parse", "-q", "--verify", `${mark}^{commit}`], { cwd: ROOT, encoding: "utf8" }).stdout || "").trim() : memoryTip();
    let manifest;
    try { manifest = JSON.parse(readFileSync(join(out, MANIFEST), "utf8")); } catch { console.error(`✗ няма ${join(out, MANIFEST)} — първо билд`); process.exit(1); }
    if (!tip) { console.error("✗ няма връх на паметта за отбелязване"); process.exit(1); }
    writeFileSync(statePath(), `${JSON.stringify({ published: tip, url: ARTIFACT_URL, at: new Date().toISOString(), manifest }, null, 2)}\n`);
    console.log(`✓ артефактът е отбелязан като публикуван от ${tip.slice(0, 8)} (${Object.keys(manifest).length} файла)`);
    if (fastForwardLocalMemory(tip) === "moved") console.log(`✓ локалният agents/memory е преместен напред до ${tip.slice(0, 8)}`);
    process.exit(0);
  }
  const ref = argv.includes("--worktree") ? null : (flag("--ref") ?? memoryTip());
  const limitKb = Number(flag("--batch-kb") || BATCH_KB);
  let built;
  try {
    built = buildDir({ dash: ref ? dashReader(ref) : dashReader(null), repo: repoReader(ref), appHtml: readFileSync(join(DASH, "app.html"), "utf8") });
  } catch (e) { console.error(`\x1b[31m✗ ${e.message}\x1b[0m`); process.exit(1); }
  const { files, missing } = built;
  let prev = null, prevFrom = "нищо (всичко е ново; остарелите пътища са непознати — дай --live)";
  const live = flag("--live");
  if (live) {
    try { prev = parseLive(readFileSync(live, "utf8")); prevFrom = `живия списък ${live} (${Object.keys(prev).length} файла)`; }
    catch (e) { console.error(`\x1b[31m✗ --live: ${e.message}\x1b[0m`); process.exit(1); }
  } else if (readState().manifest) {
    prev = readState().manifest;
    prevFrom = `.git/agents-artifact.json (локално — друг clone може да е публикувал; за сигурност дай --live)`;
  }
  rmSync(out, { recursive: true, force: true });
  for (const f of files) { mkdirSync(dirname(join(out, f.path)), { recursive: true }); writeFileSync(join(out, f.path), f.data); }
  const r = report({ files, prev, prevFrom, limitKb });
  writeFileSync(join(out, MANIFEST), `${JSON.stringify(r.next, null, 2)}\n`);
  const byPath = new Map(files.map((f) => [f.path, f]));
  const totalText = files.filter((f) => f.text).reduce((s, f) => s + bytesOf(f), 0);
  const totalBin = files.filter((f) => !f.text).reduce((s, f) => s + bytesOf(f), 0);
  const plan = { url: ARTIFACT_URL, source: ref || null, out, added: r.added, changed: r.changed, remove: r.removed,
    textKbToRead: +(r.textUp / 1024).toFixed(1), batches: r.batches.map((b) => ({ paths: b.paths, textKb: +(b.text / 1024).toFixed(1), binKb: +(b.bin / 1024).toFixed(1), over: b.over })) };
  writeFileSync(join(out, ".plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
  console.log(`\x1b[32m✓\x1b[0m ${out} · ${files.length} файла (${kb(totalText)} текст, ${kb(totalBin)} растер) · източник ${ref ? `${ref.slice(0, 8)} (agents/memory)` : "работното дърво"}`);
  if (missing.length) console.log(`  ⚠ липсват маскоти (агентът показва емоджи): ${missing.join(", ")}`);
  console.log(`  спрямо: ${r.prevFrom}`);
  console.log(`  за качване: ${r.up.length} файла — нови ${r.added.length}, сменени ${r.changed.length} · ${kb(r.textUp)} текст за прочит · ${kb(r.binUp)} растер`);
  // Дълъг списък (първо публикуване) — по папки; пълният е в .plan.json.
  const line = (sign, p) => console.log(`    ${sign} ${p} (${kb(bytesOf(byPath.get(p)))})`);
  if (r.up.length <= 40) { for (const p of r.added) line("+", p); for (const p of r.changed) line("~", p); }
  else {
    const dirs = new Map();
    for (const p of r.up) { const d = p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "./"; const e = dirs.get(d) || { n: 0, b: 0 }; e.n++; e.b += bytesOf(byPath.get(p)); dirs.set(d, e); }
    for (const [d, e] of dirs) console.log(`    ${d} — ${e.n} файла (${kb(e.b)})${d === "./" ? `: ${r.up.filter((p) => !p.includes("/")).join(", ")}` : ""}`);
  }
  console.log(`  remove (остарели, ${r.removed.length}): ${r.removed.length ? JSON.stringify(r.removed) : "—"}`);
  console.log(`  партиди (≤${limitKb} KB текст; растер, данни, индекси → код → обвивки; remove — с последната):`);
  const brief = (paths) => {
    if (paths.length <= 12) return paths.join(", ");
    const n = new Map();
    for (const p of paths) { const d = p.includes("/") ? `${p.slice(0, p.lastIndexOf("/") + 1)}*` : p; n.set(d, (n.get(d) || 0) + 1); }
    return [...n].map(([d, c]) => (c > 1 ? `${d} ×${c}` : d)).join(", ");
  };
  r.batches.forEach((b, i) => console.log(`    ${i + 1}) ${kb(b.text)} текст${b.bin ? ` + ${kb(b.bin)} растер` : ""}${b.over ? " ⚠ един файл над лимита — чети го на части" : ""}: ${brief(b.paths)}`));
  console.log(`  публикувай на СЪЩИЯ адрес ${ARTIFACT_URL}: publish_files (patch), пътищата спрямо ${out}; план: ${join(out, ".plan.json")}`);
  if (ref) console.log(`  после: node tools/docs/artifact-dir.mjs --mark-published ${ref} ${out}`);
}
