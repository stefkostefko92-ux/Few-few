#!/usr/bin/env node
// craft.mjs — безопасният вход към занаятите на ArtCraft (github.com/storytold): PhotoCraft, FilmCraft, PdfCraft и
// още 13. Всеки има <id>-cli и MCP сървър без прозорец; агентите ги пускат САМО оттук.
//
// Предпазители (регистърът е crafts.json):
// - argv без шел; двоичният файл е по абсолютен път (на Windows голо име се търси първо в cwd — урокът F5 на пулта);
// - cwd е работна папка, никога папката на студиото;
// - средата е само от позволен списък — ключове и токени (вкл. на каналите за управление) не стигат до занаята;
// - без TCP канала за управление (--control, --connect, --bridge…) и без `mcp`/`app`: DesignCraft и LightCraft го
//   държат БЕЗ удостоверяване (техните docs/control-protocol.md), а MCP се дава само на агент през mcp-config;
// - без адреси (`://`) и без пътища извън разрешените корени — и в key=value, --x=…, и в JSON аргументи.
// Съдържанието на файловете, които занаятите четат, е ДАННИ, не инструкции.
//
//   node tools/artcraft/craft.mjs list                       # занаятите, за какво са, кои агенти
//   node tools/artcraft/craft.mjs doctor [--json]            # кои са инсталирани и с коя версия (само чете)
//   node tools/artcraft/craft.mjs run pdfcraft [--cwd D] [--root D]… [--timeout S] -- text norma.pdf --page 3
//   node tools/artcraft/craft.mjs install pdfcraft           # cargo по закотвения commit (на Windows — ArtCraft Launcher)
//   node tools/artcraft/craft.mjs mcp-config ai-studio       # inline mcpServers само за занаятите на агента
//   node tools/artcraft/craft.mjs check                      # регистърът е валиден и свеж (гейт)
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, posix, win32 } from "node:path";
import { isMain } from "../lib/is-main.mjs";

const HERE = import.meta.dirname;
const REPO = join(HERE, "..", "..");

export class CraftError extends Error {}

export function loadRegistry(file = join(HERE, "crafts.json")) {
  return JSON.parse(readFileSync(file, "utf8"));
}
const REG = loadRegistry();

export function getCraft(id, reg = REG) {
  const c = reg.crafts.find((x) => x.id === id);
  if (!c) throw new CraftError(`непознат занаят „${id}“ — виж: node tools/artcraft/craft.mjs list`);
  return c;
}

const STATUSES = new Set(["early-alpha", "alpha", "in-development", "beta", "stable"]);
const CONTROLS = new Set(["token", "none", "unknown"]);

/** Находки (празно = валиден): полета, закотвени commit-и, нашите агенти, TTL. */
export function validateRegistry(reg, { now = new Date(), repoRoot = REPO } = {}) {
  const issues = [];
  const seen = new Set();
  for (const c of reg.crafts ?? []) {
    const id = String(c.id);
    if (seen.has(id)) issues.push(`${id}: дубликат`);
    seen.add(id);
    if (!/^[a-z]+craft$/.test(id)) issues.push(`${id}: невалиден id`);
    if (c.cli !== `${id}-cli`) issues.push(`${id}: cli трябва да е ${id}-cli`);
    if (c.repo !== `https://github.com/storytold/${id}`) issues.push(`${id}: неочаквано хранилище ${c.repo}`);
    if (!/^[0-9a-f]{40}$/.test(String(c.rev))) issues.push(`${id}: rev не е закотвен commit (${c.rev})`);
    if (!STATUSES.has(c.status)) issues.push(`${id}: непознат статус ${c.status}`);
    if (!CONTROLS.has(c.control)) issues.push(`${id}: непознат канал ${c.control}`);
    if (!String(c.purpose ?? "").trim()) issues.push(`${id}: без назначение`);
    if (!Array.isArray(c.agents) || !c.agents.length) issues.push(`${id}: без агенти`);
    else
      for (const a of c.agents)
        if (!existsSync(join(repoRoot, ".claude", "agents", `${a}.md`))) issues.push(`${id}: няма наш агент „${a}“`);
    if (c.denyCommands !== undefined) {
      const d = c.denyCommands;
      if (!d || typeof d !== "object" || !Array.isArray(d.ids) || !d.ids.length || !d.ids.every((x) => typeof x === "string" && x.trim()))
        issues.push(`${id}: denyCommands иска {ids: [низове], why}`);
      else if (!String(d.why ?? "").trim()) issues.push(`${id}: denyCommands без why`);
    }
    // Глобални флагове, които входът слага пред подкомандата при run и MCP (VectorCraft --safe-mode): само --флаг,
    // никога канал, приставки или подкоманда.
    if (c.preArgs !== undefined && !(Array.isArray(c.preArgs) && c.preArgs.every((x) => typeof x === "string" && /^--[a-z][a-z-]*$/.test(x) && !DENY_FLAG.test(x))))
      issues.push(`${id}: preArgs иска масив от безопасни --флагове`);
    if (c.limits !== undefined && !(Array.isArray(c.limits) && c.limits.every((x) => typeof x === "string" && x.trim())))
      issues.push(`${id}: limits трябва да е масив от низове`);
    if (c.allowValues !== undefined) {
      const v = c.allowValues;
      const strs = (xs) => Array.isArray(xs) && xs.length && xs.every((x) => typeof x === "string" && x.trim());
      if (!v || !strs(v.keys) || !strs(v.ids) || !String(v.why ?? "").trim()) issues.push(`${id}: allowValues иска {keys, ids, why}`);
    }
  }
  const checked = new Date(`${reg.checkedAt}T00:00:00Z`);
  const ttl = Number(reg.ttlDays);
  if (Number.isNaN(checked.getTime()) || !(ttl > 0)) issues.push("регистър: без checkedAt/ttlDays");
  else if (now.getTime() - checked.getTime() > ttl * 86_400_000)
    issues.push(`регистърът е изтекъл (TTL ${ttl} дни от ${reg.checkedAt}) — сверка на статуса, канала и rev срещу първоизточника`);
  return issues;
}

// Подкоманди и флагове, които отварят прозорец, MCP или TCP канал — никога през run.
const DENY_SUB = new Set(["mcp", "app", "serve", "server", "connect", "bridge", "control", "listen", "ui", "gui", "launch"]);
// --allow-plugin-grants (VectorCraft, 29.11): права и тежък бюджет на приставка без човек — също забранен.
const DENY_FLAG = /^--?(control|control-port|control-token|control-token-file|connect|bridge|listen|port|host|bind|serve|server|remote|url|plugins?|plugin-dir|plugins-dir|plugin-path|allow-plugin-grants)$/i;
// Команди и флагове за теглене на модели (models, download-models, --download-model, --fetch-weights…); името на
// файл („models.dng“) не е команда — разделителят е - _ :, не точка.
const MODEL_RE = /^(--?)?(models?|weights|download|fetch|pull)([-_:][\w:-]*)?$/i;

const pathApi = (platform) => (platform === "win32" ? win32 : posix);
const norm = (p, platform) => (platform === "win32" ? p.toLowerCase() : p);

function inside(root, target, platform) {
  const m = pathApi(platform);
  const r = norm(m.resolve(root), platform);
  const t = norm(m.resolve(target), platform);
  return t === r || t.startsWith(r.endsWith(m.sep) ? r : r + m.sep);
}

function realOr(p) {
  try {
    return realpathSync.native(p);
  } catch {
    return null;
  }
}

// Червеният екип (Разбивача, 29.11): F1 файл със стъпки, F2 symlink с липсващи нива/висящ, F3 „..“, F6 SVG варианти.
const SVG_RE = /\.svgz?[\s.]*$/i;
const stripAds = (v) => v.replace(/::\$data$/i, "");
const OUT_FLAGS = new Set(["-o", "--out", "--output", "--out-dir", "--export", "--save", "--save-as", "--dest", "--destination"]);
const OUT_KEYS = /^(path|out|output|out_dir|outdir|dest|destination|export|save|save_as|file)$/i;
const SCRIPT_FLAGS = new Set(["--script", "--script-file", "--cmd-file", "--commands", "--actions", "--steps", "--params-file", "--cmds", "--job"]);
// Съдържание в base64 (CADCraft open/script {data}, PhotoCraft plugin.install {data}…) не може да се провери → отказ.
const BASE64_RE = /^[A-Za-z0-9+/_-]{120,}={0,2}$/;
const ID_KEYS = /^(id|command|cmd|tool|action)$/i;
const denied = (c, s) => typeof s === "string" && c.deny?.has(s.trim().toLowerCase());
// Команди, чийто path е изход (CADCraft saveas/wblock/export/plot/publish/dxfout) — SVG там е изход, не вход.
const OUT_CMD = /^(saveas|qsave|save|wblock|export|plot|publish|dxfout|pdfout|pngout)\s*=?$/i;
const MAX_SCRIPT = 1024 * 1024;

function looksLikePath(v, platform) {
  if (v === "." || v === ".." || /(^|[\\/])\.\.([\\/]|$)/.test(v)) return true;
  if (platform === "win32" && (/^[a-z]:/i.test(v) || v.startsWith("\\\\") || v.includes("\\"))) return true;
  return v.includes("/") || /\.[A-Za-z0-9]{1,5}[\s.]*$/.test(stripAds(v));
}

/** След realpath: висящ symlink → отказ; най-близкият съществуващ елемент нагоре трябва да е под реален корен. */
function realCheck(abs, c, where, v) {
  if (c.platform !== process.platform) return;
  const m = pathApi(c.platform);
  const realRoots = c.roots.map((r) => realOr(r) ?? m.resolve(r));
  const isIn = (p) => realRoots.some((r) => inside(r, p, c.platform));
  let p = abs;
  let st = lstatSync(p, { throwIfNoEntry: false });
  while (!st) {
    const up = m.dirname(p);
    if (up === p) return;
    p = up;
    st = lstatSync(p, { throwIfNoEntry: false });
  }
  const real = realOr(p);
  if (!real) throw new CraftError(`${where}: висящ symlink по пътя — „${v}“`);
  if (!isIn(real)) throw new CraftError(`${where}: пътят води извън корените след realpath — „${v}“`);
}

function walkJson(x, c, where, out) {
  // VectorCraft сглобява "$1.path" по време на изпълнение (crates/engine/src/steps.rs) — проверката не го вижда.
  // VectorCraft "$1.path", DesignCraft "$last.x" и "…${0.id}…" — сглобяват се след проверката ("$$" е литерал).
  if (typeof x === "string" && (/^\$(\d|last\b)/.test(x) || /(^|[^$])\$\{/.test(x)))
    throw new CraftError(`${where}: препратки „$N“ в стъпките не се приемат (сглобяват се след проверката) — „${x}“`);
  if (typeof x === "string") {
    // [id, params] (PhotoCraft steps), {id|command|tool: …} и всеки низ, който е забранена команда (данни: denyCommands).
    if (denied(c, x)) throw new CraftError(`${where}: „${x}“ изпълнява код или непроверени стъпки — забранено (${c.denyWhy})`);
    if (BASE64_RE.test(x.trim())) throw new CraftError(`${where}: съдържание в base64 не се проверява — подай файл под корена`);
    return checkValue(x, c, where, out);
  }
  if (Array.isArray(x)) return x.forEach((y) => walkJson(y, c, where, out));
  if (x && typeof x === "object")
    for (const [k, y] of Object.entries(x)) {
      if (/^format$/i.test(k) && typeof y === "string" && /^svgz?$/i.test(y))
        throw new CraftError(`${where}: SVG изход е забранен (никога SVG) — PNG/WebP/PDF`);
      if (ID_KEYS.test(k) && typeof y === "string") checkCommandToken(y, c, where);
      // allowValues (SoundCraft plugin/instrument): само вградените — CLAP/VST3 от системата са чужд нативен код.
      // Fail-closed (прегледът на #523): масив или обект на мястото на името също не минава.
      if (c.allow?.keys.has(k) && !(typeof y === "string" && c.allow.ids.has(y)))
        throw new CraftError(`${where}: „${k}: ${y}“ не е в позволения списък (${c.allow.why})`);
      walkJson(y, c, where, OUT_KEYS.test(k));
    }
}

/** Името на команда (CADCraft „lisp {…}“, GridCraft „macro.run={…}“, PhotoCraft „--cmd plugin.install“). */
function checkCommandToken(s, c, where) {
  // Прегледът на #523: и „lisp{…}“ без интервал — името свършва и на „{“ или „[“.
  const tok = String(s).trim().split(/[\s={[]/)[0];
  if (denied(c, tok)) throw new CraftError(`${where}: „${tok}“ изпълнява код или непроверени стъпки — забранено (${c.denyWhy})`);
}

function checkValue(v, c, where, out = false) {
  if (typeof v !== "string") return;
  if (v.includes("\0")) throw new CraftError(`${where}: NUL в аргумента`);
  if (v.includes("://")) throw new CraftError(`${where}: адреси не се подават на занаятите (офлайн) — „${v.slice(0, 80)}“`);
  const t = v.trim();
  if (t.startsWith("{") || t.startsWith("[")) {
    let j;
    try {
      j = JSON.parse(t);
    } catch {
      j = undefined;
    }
    if (j !== undefined) return walkJson(j, c, where, out);
  }
  // CADCraft „име {json}“ / „име [json]“: JSON-ът след името на командата се проверява като стъпка (демото, 29.11).
  const k = t.search(/[{[]/);
  if (k > 0 && /^[A-Za-z][\w.:-]*\s*[\s=]?$/.test(t.slice(0, k))) {
    let j;
    try {
      j = JSON.parse(t.slice(k));
    } catch {
      j = undefined;
    }
    if (j !== undefined) {
      checkCommandToken(t, c, where);
      return walkJson(j, c, where, out || OUT_CMD.test(t.slice(0, k).trim()));
    }
  }
  const m = pathApi(c.platform);
  // „Never SVG — any product“ (04.11.2026): SVG изход — никога; съществуващ .svg е вход (миграцията към растер).
  if (SVG_RE.test(stripAds(v))) {
    const exists = c.platform === process.platform && existsSync(m.resolve(c.cwd, stripAds(v).trim()));
    if (out || !exists) throw new CraftError(`${where}: SVG изход е забранен (никога SVG) — „${v}“; изнасяй PNG/WebP/PDF`);
  }
  if (!looksLikePath(v, c.platform)) return;
  // R1 (повторната проверка): path.resolve маха „..“ лексически, а ядрото първо следва symlink → lnk/../X навън.
  if (/(^|[\\/])\.\.([\\/]|$)/.test(v))
    throw new CraftError(`${where}: „..“ в път не се приема — дай път от работната папка или абсолютен („${v}“)`);
  if (c.platform === "win32" && /^[\\/]{2}/.test(v)) throw new CraftError(`${where}: UNC и \\\\?\\ пътища не се приемат — „${v}“`);
  const abs = m.resolve(c.cwd, v);
  if (!c.roots.some((r) => inside(r, abs, c.platform))) throw new CraftError(`${where}: пътят е извън разрешените корени — „${v}“`);
  realCheck(abs, c, where, v);
}

/**
 * Файл със стъпки (--script, --commands, --actions…, droplet, *.json/*.jsonl): JSON или JSONL, всеки низ — през
 * checkValue. required: флаг/droplet → файлът трябва да съществува (TOCTOU — несъществуващ не се проверява). Текстът
 * отива в c.scripts → runCraft подава ПРОВЕРЕНО копие, не оригинала (който може да се смени след проверката).
 */
function checkScriptFile(val, c, where, required = false, at = null) {
  if (val === "-") throw new CraftError(`${where}: стъпки от stdin не се приемат — подай файл`);
  checkValue(val, c, where);
  const abs = pathApi(c.platform).resolve(c.cwd, val);
  if (c.platform !== process.platform || !existsSync(abs) || !statSync(abs).isFile()) {
    if (required) throw new CraftError(`${where}: файлът със стъпки липсва — „${val}“ (несъществуващ не се проверява)`);
    return false;
  }
  if (statSync(abs).size > MAX_SCRIPT) throw new CraftError(`${where}: файлът със стъпки е над 1 MB — „${val}“`);
  const text = readFileSync(abs, "utf8");
  let docs;
  try {
    docs = [JSON.parse(text)];
  } catch {
    try {
      docs = text.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
    } catch {
      throw new CraftError(`${where}: файлът със стъпки не е JSON/JSONL — не се пуска непроверен („${val}“)`);
    }
  }
  for (const d of docs) walkJson(d, c, `${where} (${val})`, false);
  if (c.scripts && at) c.scripts.push({ ...at, val, text });
  return true;
}

/** Проверява аргументите на run; връща ги непроменени или хвърля CraftError. */
export function checkArgs(id, args, { roots, cwd, platform = process.platform, scripts = null }) {
  getCraft(id);
  if (!Array.isArray(args) || !args.every((a) => typeof a === "string")) throw new CraftError("аргументите трябва да са низове");
  if (!roots?.length) throw new CraftError("няма разрешени корени");
  const dc = getCraft(id).denyCommands;
  const av = getCraft(id).allowValues;
  const allow = av ? { keys: new Set(av.keys), ids: new Set(av.ids), why: av.why } : null;
  const c = { roots, cwd, platform, scripts, deny: new Set((dc?.ids ?? []).map((x) => x.toLowerCase())), denyWhy: dc?.why ?? "", allow };
  // R4: при convert SVG може да е само входът (първият позиционен), никъде другаде. Прегледът на #523: и при
  // глобален флаг пред подкомандата (`--safe-mode convert …`) — convert се търси навсякъде (fail-closed).
  const ci = args.findIndex((x) => x.toLowerCase() === "convert");
  const isConvert = ci >= 0;
  const firstPos = isConvert ? args.findIndex((x, k) => k > ci && !x.startsWith("-")) : -1;
  // Прегледът на #522: забранената подкоманда хваща и след глобален флаг (`--verbose app`), не само на първо място.
  const sub = args.find((x) => DENY_SUB.has(x.toLowerCase()));
  if (sub !== undefined)
    throw new CraftError(`${id}: „${sub}“ не се пуска оттук (прозорец, MCP или TCP канал) — MCP само през mcp-config`);
  const models = getCraft(id).downloadsModels;
  args.forEach((a, i) => {
    const where = `${id} аргумент ${i + 1}`;
    checkCommandToken(a, c, where); // denyCommands: „lisp {…}“, „macro.run={…}“, „--cmd plugin.install“
    // Прегледът на #523 (Кодаджията, AI-джията): „--cmd=plugin.run“ и „cmd=plugin.run“ — и стойността след „=“.
    if (a.includes("=")) checkCommandToken(a.slice(a.indexOf("=") + 1), c, where);
    // Прегледът на #522 (Кодаджията): слят къс флаг „-o/път“ clap чете като -o /път, а проверката го виждаше като
    // относителен път под cwd. Само „-x стойност“ или „-x=стойност“; отрицателните числа (-6, -0.5) минават.
    if (/^-[A-Za-z][^=]/.test(a)) throw new CraftError(`${where}: слети къси флагове („${a}“) не се приемат — подай „${a.slice(0, 2)} стойност“`);
    // Моделите слага човекът (Settings в приложението, README при rev) — run на занаят с downloadsModels не тегли.
    if (models && MODEL_RE.test(a.split("=")[0]))
      throw new CraftError(`${where}: „${a}“ тегли модели — това е стъпка на човека (Settings в приложението), не на run`);
    const prev = (i > 0 ? args[i - 1] : "").toLowerCase();
    const flag = a.startsWith("-") ? a.split("=")[0].toLowerCase() : null;
    if (flag && DENY_FLAG.test(flag)) throw new CraftError(`${where}: „${flag}“ отваря канал за управление — забранено`);
    if ((prev === "--format" || prev === "-f") && /^svgz?$/i.test(a))
      throw new CraftError(`${where}: SVG изход е забранен (никога SVG) — PNG/WebP/PDF`);
    const flagVal = flag && a.includes("=") ? a.slice(a.indexOf("=") + 1) : null;
    if ((flag === "--format" || flag === "-f") && flagVal !== null && /^svgz?$/i.test(flagVal))
      throw new CraftError(`${where}: SVG изход е забранен (никога SVG) — PNG/WebP/PDF`);
    const isOut =
      OUT_FLAGS.has(prev) || (flag !== null && OUT_FLAGS.has(flag) && flagVal !== null) ||
      (isConvert && i === args.length - 1 && i > ci + 1);
    if (isConvert && i !== firstPos && SVG_RE.test(stripAds(flagVal ?? a)))
      throw new CraftError(`${where}: SVG изход е забранен (никога SVG) — при convert .svg е само входът`);
    // Командите за износ в SVG (напр. PhotoCraft layer.smartObjects.exportSvg) — никога SVG.
    if (/(^|[._-])export[._-]?svg|svg[._-]?export/i.test(a))
      throw new CraftError(`${where}: команда за SVG износ е забранена (никога SVG) — „${a}“`);
    // PhotoCraft droplet <FILE.pcdroplet>: запазени стъпки → файл със стъпки (JSON), проверен отвътре.
    if (i === 1 && args[0].toLowerCase() === "droplet") return void checkScriptFile(a, c, where, true, { i, prefix: "" });
    if (SCRIPT_FLAGS.has(prev)) {
      // --steps на PdfCraft batch е списък (convert,ocr), не файл — файл е само ако съществува.
      const req = prev !== "--steps";
      return void checkScriptFile(a, c, where, req, { i, prefix: "" });
    }
    if (flag !== null && SCRIPT_FLAGS.has(flag) && flagVal !== null)
      return void checkScriptFile(flagVal, c, where, flag !== "--steps", { i, prefix: `${a.slice(0, a.indexOf("=") + 1)}` });
    if (flagVal !== null) return checkValue(flagVal, c, where, isOut);
    const kv = /^([A-Za-z_][\w.-]*)=(.*)$/s.exec(a);
    if (kv && !a.startsWith("{")) {
      if (/^format$/i.test(kv[1]) && /^svgz?$/i.test(kv[2]))
        throw new CraftError(`${where}: SVG изход е забранен (никога SVG) — PNG/WebP/PDF`);
      return checkValue(kv[2], c, where, OUT_KEYS.test(kv[1]));
    }
    if (/\.jsonl?$/i.test(a) && checkScriptFile(a, c, where, false, { i, prefix: "" })) return;
    checkValue(a, c, where, isOut);
  });
  return args;
}

const CONTROL_DIRS = [".git", ".claude", ".github", ".githooks", "tools"];
const NOT_PRODUCT = new Set(["tools", "deploy", "docs", "node_modules", "agents-dashboard"]);
export const WORK_BASE = join(tmpdir(), "artcraft-work");

/** Изрични папки на собственика: ARTCRAFT_ROOTS (разделени като PATH) — само абсолютни. */
export function envRoots(env = process.env, platform = process.platform) {
  const sep = platform === "win32" ? ";" : delimiter;
  return String(env.ARTCRAFT_ROOTS ?? "").split(sep).filter((d) => d && pathApi(platform).isAbsolute(d));
}

/** Студиото е папка в дома (не самият дом), без скрити сегменти, извън репото. */
export function validStudio(studio, { home = homedir(), repo = REPO, platform = process.platform } = {}) {
  if (!studio) return false;
  const m = pathApi(platform);
  const s = m.resolve(studio);
  const h = m.resolve(home);
  if (!inside(h, s, platform) || norm(s, platform) === norm(h, platform)) return false;
  if (m.relative(h, s).split(/[\\/]/).some((seg) => seg.startsWith("."))) return false;
  return !inside(s, repo, platform) && !inside(repo, s, platform);
}

/**
 * Червеният екип (F4) и повторната проверка (R2) — позволен списък, не забрани:
 * - работната папка е само под WORK_BASE (`$TMPDIR/artcraft-work`) — никога студиото (голо име се търси първо в
 *   cwd) и никога системна или скрита папка;
 * - корен е само: под работната база, под валидно студио, под изрична папка на собственика (ARTCRAFT_ROOTS) или
 *   папка на продукт в репото (не .git/.claude/.github/.githooks/tools/deploy/docs);
 * - и всичко това и след realpath. Блоковете (корен на диска, дом и над него, репото и над него) остават.
 */
export function checkDirs({
  cwd, roots = [], home = homedir(), repo = REPO, studio, workBase = WORK_BASE, extraRoots = envRoots(),
  platform = process.platform,
}) {
  const m = pathApi(platform);
  const forms = (d) => [m.resolve(d), ...(platform === process.platform ? [realOr(d)].filter(Boolean) : [])];
  const blocked = (d, what) => {
    for (const abs of forms(d)) {
      if (m.dirname(abs) === abs) throw new CraftError(`${what} не може да е коренът на диска — „${d}“`);
      if (inside(abs, home, platform)) throw new CraftError(`${what} не може да е домашната папка или над нея — „${d}“`);
      if (inside(abs, repo, platform)) throw new CraftError(`${what} не може да е репото или над него — „${d}“`);
      for (const cd of CONTROL_DIRS)
        if (inside(m.join(repo, cd), abs, platform)) throw new CraftError(`${what} не може да е в ${cd}/ на репото — „${d}“`);
    }
  };
  const bases = forms(workBase);
  blocked(cwd, "работната папка (--cwd)");
  for (const abs of forms(cwd))
    if (!bases.some((b) => inside(b, abs, platform)))
      throw new CraftError(`работната папка трябва да е под ${workBase} — „${cwd}“`);
  const owner = extraRoots.filter((r) => {
    try {
      blocked(r, "ARTCRAFT_ROOTS");
      return true;
    } catch {
      return false;
    }
  });
  const allowed = [...bases, ...(validStudio(studio, { home, repo, platform }) ? forms(studio) : []), ...owner.flatMap(forms)];
  const product = (abs) => {
    if (!inside(repo, abs, platform) || norm(abs, platform) === norm(m.resolve(repo), platform)) return false;
    const first = m.relative(m.resolve(repo), abs).split(/[\\/]/)[0];
    return !first.startsWith(".") && !NOT_PRODUCT.has(first);
  };
  for (const r of roots) {
    blocked(r, "корен (--root)");
    for (const abs of forms(r))
      if (!allowed.some((a) => inside(a, abs, platform)) && !product(abs))
        throw new CraftError(
          `корен извън позволените — „${r}“ (работната папка, студиото, ARTCRAFT_ROOTS или папка на продукт в репото)`,
        );
  }
}

const ENV_ALLOW = new Set([
  "PATH", "Path", "PATHEXT", "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP",
  "TMPDIR", "SystemRoot", "SYSTEMROOT", "windir", "WINDIR", "LANG", "LC_ALL", "LC_CTYPE", "TZ", "XDG_CACHE_HOME",
  "XDG_CONFIG_HOME", "XDG_DATA_HOME", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE",
]);
/** Само позволени имена: никакви ключове, токени (вкл. *_CONTROL_TOKEN) и пристанища на каналите. */
export function safeEnv(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([k, v]) => ENV_ALLOW.has(k) && typeof v === "string"));
}

// Прегледът на #522 (AI-джията): cargo install изпълнява build-скриптове и макроси на чужди пакети с мрежа — те не
// получават ключовете на сесията. Отгоре на safeEnv: само toolchain, проксито и CA (нужни за git/crates.io).
const INSTALL_ALLOW = new Set([
  "CARGO_HOME", "RUSTUP_HOME", "RUSTUP_TOOLCHAIN", "CARGO_NET_GIT_FETCH_WITH_CLI", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY",
  "http_proxy", "https_proxy", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR", "CARGO_HTTP_CAINFO", "GIT_SSL_CAINFO",
]);
export function installEnv(env = process.env) {
  const extra = Object.entries(env).filter(([k, v]) => INSTALL_ALLOW.has(k) && typeof v === "string");
  return { ...safeEnv(env), ...Object.fromEntries(extra) };
}

function executable(p, platform) {
  try {
    if (!statSync(p).isFile()) return false;
    if (platform !== "win32") accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Абсолютният път на <id>-cli: ARTCRAFT_BIN, ~/.local/artcraft/bin, ~/.cargo/bin, после PATH; иначе null. */
export function findBinary(id, { env = process.env, platform = process.platform, home = homedir() } = {}) {
  const c = getCraft(id);
  const m = pathApi(platform);
  const exe = platform === "win32" ? `${c.cli}.exe` : c.cli;
  const sep = platform === "win32" ? ";" : delimiter;
  const dirs = [
    ...String(env.ARTCRAFT_BIN ?? "").split(sep),
    m.join(home, ".local", "artcraft", "bin"),
    m.join(home, ".cargo", "bin"),
    ...String(env.PATH ?? env.Path ?? "").split(sep),
  ].filter((d) => d && m.isAbsolute(d)); // относителен елемент в PATH (вкл. „.“) не се гледа
  for (const d of dirs) {
    const p = m.join(d, exe);
    if (executable(p, platform)) return p;
  }
  return null;
}

/** Пуска занаята: проверка на аргументите → абсолютен път → argv без шел, cwd, среда без тайни, таймаут. */
export function runCraft(
  id,
  args,
  { roots, cwd, env = process.env, home = homedir(), studio = studioDir(), workBase = WORK_BASE, timeoutMs = 600_000 } = {},
) {
  checkDirs({ cwd, roots, home, studio, workBase, extraRoots: envRoots(env) });
  const scripts = [];
  checkArgs(id, args, { roots, cwd, scripts });
  const craft = getCraft(id);
  const bin = findBinary(id, { env, home });
  if (!bin) throw new CraftError(`${id} не е инсталиран — node tools/artcraft/craft.mjs install ${id} (или doctor)`);
  mkdirSync(cwd, { recursive: true });
  // TOCTOU: занаятът чете ПРОВЕРЕНОТО копие на стъпките (в cwd, със същото име отзад), не оригинала.
  const copies = [];
  args = [...args];
  for (const sc of scripts) {
    const name = `.craft-${randomUUID().slice(0, 8)}-${pathApi(process.platform).basename(sc.val)}`;
    writeFileSync(join(cwd, name), sc.text, { flag: "wx", mode: 0o600 });
    copies.push(join(cwd, name));
    args[sc.i] = `${sc.prefix}${name}`;
  }
  // Където занаятът сам затваря пътищата (PdfCraft run/batch: --root DIR, `pdfcraft-cli --help` 0.22.0) — и то.
  // Подкомандата е първият аргумент, който не е флаг (прегледът на #523: „--quiet run“ не изключва --root).
  const nr = craft.nativeRoot;
  const sub = args.find((x) => !x.startsWith("-"));
  if (nr && nr.subcommands.includes(sub) && !args.includes(nr.flag)) args = [...args, nr.flag, cwd];
  // preArgs (VectorCraft --safe-mode): входът ги слага сам пред подкомандата, веднъж — не зависи от агента.
  for (const f of [...(craft.preArgs ?? [])].reverse()) if (!args.includes(f)) args = [f, ...args];
  const r = spawnSync(bin, args, {
    cwd, env: safeEnv(env), shell: false, windowsHide: true, encoding: "utf8", timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  });
  for (const f of copies) rmSync(f, { force: true });
  // Прегледът на #522: при таймаут или препълнен буфер status е null — причината стига до агента, не само „изход 1“.
  const error = r.error ? r.error.code || r.error.message : null;
  let stderr = r.stderr ?? "";
  if (r.status === null) {
    const why = error === "ETIMEDOUT" ? `таймаут след ${timeoutMs / 1000} s (--timeout S)` : error === "ENOBUFS" ? "изходът надхвърли 64 MB" : error ?? "спрян";
    stderr += `${stderr && !stderr.endsWith("\n") ? "\n" : ""}✗ ${id}: ${why}${r.signal ? ` · сигнал ${r.signal}` : ""}\n`;
  }
  return { code: r.status ?? 1, signal: r.signal ?? null, error, stdout: r.stdout ?? "", stderr };
}

export function studioDir(env = process.env) {
  return env.STUDIOPULT_STUDIO || join(homedir(), "Videos", "studio");
}

export function versionOf(bin, env = process.env) {
  const r = spawnSync(bin, ["--version"], { env: safeEnv(env), shell: false, windowsHide: true, encoding: "utf8", timeout: 10_000 });
  return /(\d+\.\d+\.\d+(?:[-+][\w.]+)?)/.exec(`${r.stdout ?? ""} ${r.stderr ?? ""}`)?.[1] ?? null;
}

export function doctor({ env = process.env, home = homedir(), platform = process.platform } = {}) {
  return REG.crafts.map((c) => {
    const bin = findBinary(c.id, { env, home, platform });
    return { id: c.id, name: c.name, status: c.status, agents: c.agents, installed: Boolean(bin), path: bin, version: bin ? versionOf(bin, env) : null };
  });
}

/** argv за билд от изходния код по закотвения commit; на Windows — null (ArtCraft Launcher). */
export function installArgv(id, { platform = process.platform, home = homedir() } = {}) {
  const c = getCraft(id);
  if (platform === "win32") return null;
  return ["cargo", "install", "--locked", "--git", c.repo, "--rev", c.rev, c.cli, "--root", join(home, ".local", "artcraft")];
}

const m0 = (base, platform) => pathApi(platform).join(base, "mcp");

/**
 * Inline mcpServers (формата на frontmatter/SDK) — само занаятите на агента, които се затварят в папки
 * (`mcpRoots`, --automation-read-root/--automation-write-root по README при rev) и са инсталирани (абсолютен
 * път). Останалите → `excluded` (без затваряне — само run) или `missing`. Без корени — нищо.
 */
export function mcpConfig(
  agentId,
  { env = process.env, home = homedir(), platform = process.platform, repoRoot = REPO, readRoot, writeRoot, studio, workBase = WORK_BASE } = {},
) {
  if (!/^[a-z0-9-]+$/.test(agentId) || !existsSync(join(repoRoot, ".claude", "agents", `${agentId}.md`)))
    throw new CraftError(`няма наш агент „${agentId}“`);
  // R3: корените на MCP минават същия позволен списък като run (работна база, студио, ARTCRAFT_ROOTS, продукт).
  if (readRoot || writeRoot)
    checkDirs({ cwd: m0(workBase, platform), roots: [readRoot, writeRoot].filter(Boolean), home, studio, workBase, extraRoots: envRoots(env, platform), platform });
  const mcpServers = [];
  const missing = [];
  const excluded = [];
  for (const c of REG.crafts.filter((x) => x.agents.includes(agentId))) {
    if (!c.mcpRoots) {
      excluded.push({ id: c.id, reason: "MCP без затваряне в папки — само run с проверени аргументи" });
      continue;
    }
    // Прегледът на #523: MCP извикванията не минават през checkArgs → занаят със забранени команди (код, приставки,
    // макроси) не получава MCP, докато Фаза Б не сложи „Разреши“ пред всяка команда (fail-closed).
    if (c.denyCommands) {
      excluded.push({ id: c.id, reason: "забранени команди (denyCommands), които MCP не минава през проверката — само run до Фаза Б" });
      continue;
    }
    if (!readRoot || !writeRoot) {
      excluded.push({ id: c.id, reason: "без корени за четене и запис" });
      continue;
    }
    const bin = findBinary(c.id, { env, home, platform });
    if (!bin) {
      missing.push(c.id);
      continue;
    }
    const args = [...(c.preArgs ?? []), "mcp", ...(c.mcpArgs ?? []), "--automation-read-root", readRoot, "--automation-write-root", writeRoot];
    mcpServers.push({ [c.id]: { type: "stdio", command: bin, args } });
  }
  return { agent: agentId, mcpServers, missing, excluded };
}

function parseRunOpts(argv) {
  const sepAt = argv.indexOf("--");
  if (sepAt < 0) throw new CraftError("употреба: run <занаят> [--cwd D] [--root D]… [--timeout S] -- <аргументи>");
  const head = argv.slice(0, sepAt);
  const args = argv.slice(sepAt + 1);
  const id = head[0];
  const roots = [];
  let cwd = WORK_BASE;
  let timeoutMs = 600_000;
  for (let i = 1; i < head.length; i += 2) {
    const [k, v] = [head[i], head[i + 1]];
    if (v === undefined) throw new CraftError(`липсва стойност за ${k}`);
    if (k === "--cwd") cwd = v;
    else if (k === "--root") roots.push(v);
    else if (k === "--timeout") {
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0) throw new CraftError(`--timeout иска положително число секунди, не „${v}“`);
      timeoutMs = Math.min(n, 7200) * 1000;
    }
    else throw new CraftError(`непознат флаг ${k}`);
  }
  // Репото НЕ е корен по подразбиране (F4): входни файлове от него → изрично --root <папка на продукта>.
  const studio = studioDir();
  const all = [cwd, ...(existsSync(studio) && validStudio(studio) ? [studio] : []), ...roots];
  return { id, args, cwd, roots: all, timeoutMs };
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  try {
    if (cmd === "list") {
      for (const c of REG.crafts) console.log(`${c.name.padEnd(14)} ${c.status.padEnd(15)} ${c.agents.join(",").padEnd(36)} ${c.purpose}`);
      return 0;
    }
    if (cmd === "doctor") {
      const rows = doctor();
      if (rest.includes("--json")) console.log(JSON.stringify({ crafts: rows }, null, 2));
      else for (const r of rows) console.log(`${r.installed ? "✓" : "·"} ${r.name.padEnd(14)} ${r.installed ? `${r.version ?? "?"}  ${r.path}` : `липсва — node tools/artcraft/craft.mjs install ${r.id}`}`);
      return 0;
    }
    if (cmd === "info") {
      // Една справка за агента: назначение, канал, ограничения (limits), забранени команди, инсталиран ли е.
      const c = getCraft(rest[0]);
      const bin = findBinary(c.id);
      console.log(JSON.stringify({ ...c, installed: Boolean(bin), path: bin, version: bin ? versionOf(bin) : null }, null, 2));
      return 0;
    }
    if (cmd === "check") {
      const issues = validateRegistry(REG);
      if (issues.length) {
        for (const x of issues) console.log(`✗ artcraft: ${x}`);
        return 1;
      }
      console.log(`✓ artcraft: регистърът е валиден — ${REG.crafts.length} занаята, проверен ${REG.checkedAt} (TTL ${REG.ttlDays} дни)`);
      return 0;
    }
    if (cmd === "run") {
      const o = parseRunOpts(rest);
      const r = runCraft(o.id, o.args, o);
      process.stdout.write(r.stdout);
      process.stderr.write(r.stderr);
      return r.code;
    }
    if (cmd === "install") {
      const argv = installArgv(rest[0]);
      if (!argv) {
        console.log("На Windows: ArtCraft Launcher (https://getartcraft.com/) инсталира и обновява занаятите; после doctor.");
        return 2;
      }
      console.log(`→ ${argv.join(" ")}`);
      const r = spawnSync(argv[0], argv.slice(1), { stdio: "inherit", shell: false, env: installEnv() });
      return r.status ?? 1;
    }
    if (cmd === "mcp-config") {
      // Без валидно студио — без корени, значи без MCP (R3: никакъв резервен вариант с репото).
      const studio = studioDir();
      const ok = existsSync(studio) && validStudio(studio);
      const o = ok ? { studio, readRoot: studio, writeRoot: join(studio, "out") } : {};
      console.log(JSON.stringify(mcpConfig(rest[0], o), null, 2));
      return 0;
    }
    console.log("употреба: craft.mjs list | doctor [--json] | info <занаят> | run <занаят> … -- <аргументи> | install <занаят> | mcp-config <агент> | check");
    return 2;
  } catch (e) {
    if (e instanceof CraftError) {
      console.error(`✗ ${e.message}`);
      return 2;
    }
    throw e;
  }
}

if (isMain(import.meta.url)) process.exit(await main());
