#!/usr/bin/env node
// honest-green.mjs — „честно зелено“: гледа diff-а за начините, по които се стига до зелени тестове, без
// поведението да е вярно. Собственик: Изпитателят. Ползват го quality-gate, verify и прегледите на код.
//
// Идеята е от go-anything (boracomet/go-anything @ b7b60c74: internal/gate — заготовки и преписани отговори;
// internal/selftest — засадено → хванато), написана наново за нашия Node/TS (триажът на AI-джията, 09.12.2026).
// test-audit.mjs гледа цялото дърво; тази проверка гледа САМО промяната — добавените и махнатите редове.
//
//   node tools/qa/honest-green.mjs [--base origin/main | --staged | --worktree | --range A..B | --diff-file f|-]
//                                  [--json] [--strict]
//   (по подразбиране: работното дърво спрямо общия предшественик с --base; нови неследени файлове — след `git add -N`)
//   node tools/qa/honest-green.mjs --selftest      # таблица засадено → хванато (изход 1 при пропуск)
//
// Правила (блокер само при сигурен сигнал — фалшивите тревоги убиват гейта):
//   test-disabled  .only; .skip/.fixme със заглавие; x-/f-префикс; node:test {skip: …}; pytest skip/xfail → блокер
//                  условен skip, skipIf, .todo, t.skip()/t.todo(), pytest skipif → бележка
//   stub-left      заготовка в код (не тест): „not implemented“ в хвърлена грешка, NotImplementedError в Python,
//                  todo!/unimplemented! в Rust, panic с TODO в Go → блокер; коментар за заглушка или недовършено → бележка
//   assert-drop    в сменен тестов файл махнатите проверки са повече от добавените → бележка
//   test-deleted   изтрит тестов файл → бележка
//   suppression    заглушена проверка в код: ts-игнориране, изключен eslint, каст към any, игнор на покритието → бележка
//   config-weakened изключено правило в настройка на eslint/biome или strict-опция на TypeScript на false → бележка
//                  (идеята е от куката config-protection на affaan-m/ECC; кодът е наш)
// Изключение: на същия ред коментар „честно-зелено: <причина от поне 8 знака>“. Изключенията се показват и броят.
// Известните пропуски (засилена проверка при същия брой, skip по условие, преписан отговор) са в
// honest-green-plants.mjs → GAPS, с причина.

import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { extname } from "node:path";
import { isTestFile } from "../lib/audit-patterns.mjs";
import { isMain } from "../lib/is-main.mjs";
import { PLANTS, CLEAN, GAPS } from "./honest-green-plants.mjs";

const CODE_EXT = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".mts", ".cts", ".py", ".rs", ".go", ".lua", ".php", ".rb", ".java", ".kt", ".swift", ".cs", ".vue", ".svelte"]);
const SKIP_DIR = /(^|\/)(node_modules|dist|build|\.next|vendor|coverage|out)\//;

export const isTestPath = (p) =>
  isTestFile(p) || /(^|\/)test_[^/]+\.py$|_test\.py$/.test(p) || (CODE_EXT.has(extname(p)) && /(^|\/)(tests?|__tests__|e2e)\//.test(p));
const isCode = (p) => CODE_EXT.has(extname(p)) && !SKIP_DIR.test(p);

// [тежест, регулярен израз, обяснение] — редът е важен: първото попадение на ред печели.
const TEST_DISABLED = [
  ["блокер", /\b(?:it|test|describe|context|suite)\.only\s*\(/, "`.only` пуска само този тест и тихо пропуска останалите"],
  ["блокер", /\b(?:it|test|describe|context|suite)\.(?:skip|fixme)\s*\(\s*["'`]/, "изключен тест вместо поправка"],
  ["блокер", /(?:^|[^.\w])(?:x(?:it|describe|test)|f(?:it|describe))\s*\(/, "x-/f-префиксът изключва или фокусира тестове"],
  ["блокер", /\{[^}]*\bskip\s*:\s*(?:true|["'`])/, "node:test с опция за пропускане"],
  ["блокер", /@pytest\.mark\.(?:skip|xfail)\b(?!if)/, "pytest маркер за пропускане"],
  ["бележка", /\.(?:skip|fixme|skipIf)\s*\(/, "пропускане по условие — провери, че условието е реално"],
  ["бележка", /\.todo\s*\(|\{[^}]*\btodo\s*:\s*(?:true|["'`])|\bt\.(?:skip|todo)\s*\(/, "тест-заготовка или пропуск по време на работа"],
  ["бележка", /@pytest\.mark\.skipif\b/, "пропускане по условие (pytest)"],
];
const STUB = [
  ["блокер", /\bthrow\b[^\n]*\bnot\s+(?:yet\s+)?implemented\b/i, "кодът хвърля „не е направено“ — заготовка, не реализация"],
  ["блокер", /\braise\s+NotImplementedError\b/, "заготовка (NotImplementedError)"],
  ["блокер", /\b(?:todo|unimplemented)!\s*\(/, "заготовка (Rust)"],
  ["блокер", /\bpanic\(\s*["'`](?:not\s+implemented|TODO)/i, "заготовка (Go)"],
  // `\b` в JS познава само ASCII думи — за кирилицата границата е изрична (флаг u, \p{L}).
  ["бележка", /(?:\/\/|#)\s*(?:stub|заглушка)(?![\p{L}\p{N}_-])/iu, "отбелязана заглушка"],
  ["бележка", /\bTODO\b[:\s][^\n]*(?<![\p{L}\p{N}_])(?:implement|имплементирай|реализирай|допиши)/iu, "недовършена реализация"],
];
const SUPPRESS = [
  ["бележка", /@ts-(?:ignore|nocheck|expect-error)\b/, "заглушена типова грешка"],
  ["бележка", /\beslint-(?:disable)/, "изключено правило на линтера"],
  ["бележка", /\bas\s+any\b/, "типът е заобиколен с any"],
  ["бележка", /\b(?:istanbul|c8)\s+ignore\b/, "код, изваден от покритието"],
  ["бележка", /#\s*type:\s*ignore\b|#\s*noqa\b/, "заглушена проверка (Python)"],
];
// Настройките на самите проверки: по-лесният начин гейтът да позеленее е да се разхлаби той.
const CHECK_CONFIG = /(^|\/)(eslint\.config\.[cm]?[jt]s|\.eslintrc(\.\w+)?|biome\.jsonc?|tsconfig[\w.-]*\.json)$/;
const STRICT_KEY = "strict|strictNullChecks|strictFunctionTypes|strictBindCallApply|noImplicitAny|noImplicitThis|noImplicitReturns|noUncheckedIndexedAccess|useUnknownInCatchVariables|exactOptionalPropertyTypes";
const WEAKENED = [
  ["бележка", /(?:^\s*|[{,]\s*)["']?[@a-z][\w@/-]*["']?\s*:\s*(?:\[\s*)?["']off["']/, "изключено правило в настройката на линтера"],
  // Числото 0 е и обикновена опция (`maxEOF: 0`): не се брои в ред с включено правило, нито при ключ с главни букви.
  ["бележка", /^(?!.*\[\s*(?:["'](?:error|warn)["']|[12])\s*,)(?:\s*|.*?[{,]\s*)["']?[@a-z][a-z0-9_@/-]*["']?\s*:\s*(?:\[\s*)?0\s*(?:[,\]}]|$)/, "изключено правило в настройката на линтера"],
  ["бележка", new RegExp(`"(?:${STRICT_KEY})"\\s*:\\s*false`), "разхлабена проверка на типовете"],
  ["бележка", /"(?:recommended|enabled)"\s*:\s*false/, "изключена проверка в настройката"],
];
const STRICT_ON = new RegExp(`"(${STRICT_KEY})"\\s*:\\s*true`);
/** Strict опции, махнати от настройката, без да се появят пак (нито на true, нито на false — второто се брои горе). */
const strictGone = (f) => f.removed.map((l) => l.match(STRICT_ON)?.[1]).filter((k) => k && !f.added.some((a) => a.text.includes(`"${k}"`)));
const ASSERT_RE = /\bexpect\s*\(|\bassert(?:\.\w+)?\s*\(|\bt\.(?:is|not|ok|true|false|equal|deepEqual|notEqual|throws|rejects|match|snapshot|assert)\s*\(|\.should\b|\bself\.assert\w*\s*\(|^\s*assert\s/g;
const EXCUSE_RE = /честно-зелено:\s*(\S.{7,})/;
// Заглушаване с причина по формата на самия инструмент (eslint и c8: „-- причина“) е честно — изключено, не бележка.
// Пускането назад върху 50 слети PR-а (09.12.2026): точно тези бяха шумът в бележките.
const TOOL_REASON_RE = /\s--\s+(\S.{7,}?)\s*(?:\*\/\s*\}?)?$/;

/** Път, който git е сложил в кавички (core.quotePath: кирилица, кавички, контролни знаци) — C-escape-и,
 *  осмичните са байтове на UTF-8. Прегледът на #612 (Кодаджията): без това файловете се сливаха. */
function cUnquote(body) {
  const ESC = { n: 10, t: 9, '"': 34, "\\": 92, a: 7, b: 8, f: 12, r: 13, v: 11 };
  const bytes = [];
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== "\\") { bytes.push(...Buffer.from(body[i], "utf8")); continue; }
    const n = body[i + 1];
    if (/[0-7]/.test(n)) { bytes.push(parseInt(body.slice(i + 1, i + 4), 8)); i += 3; }
    else { bytes.push(ESC[n] ?? n.charCodeAt(0)); i += 1; }
  }
  return Buffer.from(bytes).toString("utf8");
}
const HEADER_RE = /^diff --git (?:"a\/((?:[^"\\]|\\.)*)"|a\/(.+?)) (?:"b\/((?:[^"\\]|\\.)*)"|b\/(.+))$/;

/** Unified diff → [{path, oldPath, created, deleted, binary, added: [{line, text}], removed: [text]}] */
export function parseDiff(text) {
  const files = [];
  let f = null, inHunk = false, newLine = 0;
  for (const raw of String(text || "").split("\n")) {
    const m = raw.match(HEADER_RE);
    if (m) {
      const oldPath = m[1] != null ? cUnquote(m[1]) : m[2], path = m[3] != null ? cUnquote(m[3]) : m[4];
      f = { path, oldPath, created: false, deleted: false, binary: false, added: [], removed: [] }; files.push(f); inHunk = false; continue;
    }
    if (!f) continue;
    if (!inHunk) {
      if (/^new file mode/.test(raw) || raw === "--- /dev/null") f.created = true;
      else if (/^deleted file mode/.test(raw) || raw === "+++ /dev/null") { f.deleted = true; f.path = f.oldPath; }
      else if (raw.startsWith('+++ "b/')) f.path = cUnquote(raw.slice(7, -1));
      else if (raw.startsWith("+++ b/")) f.path = raw.slice(6);
      else if (/^Binary files /.test(raw)) f.binary = true;
    }
    const h = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (h) { inHunk = true; newLine = Number(h[1]); continue; }
    if (!inHunk) continue;
    if (raw.startsWith("+")) f.added.push({ line: newLine++, text: raw.slice(1) });
    else if (raw.startsWith("-")) f.removed.push(raw.slice(1));
    else if (raw.startsWith(" ")) newLine++;
  }
  return files;
}

const countAsserts = (lines) => lines.reduce((n, t) => n + (String(t).match(ASSERT_RE) || []).length, 0);

/** Файловете от parseDiff → {findings, excused, stats}. */
export function audit(files) {
  const findings = [], excused = [];
  let added = 0, removed = 0;
  for (const f of files) {
    if (f.binary || SKIP_DIR.test(f.path)) continue;
    added += f.added.length; removed += f.removed.length;
    const test = isTestPath(f.path), code = isCode(f.path);
    if (test && f.deleted) { findings.push({ sev: "бележка", rule: "test-deleted", file: f.path, line: 0, text: "", msg: "изтрит тестов файл — провери, че покритото поведение е махнато или тествано другаде" }); continue; }
    const sets = test ? [["test-disabled", TEST_DISABLED]] : [
      ...(CHECK_CONFIG.test(f.path) ? [["config-weakened", WEAKENED]] : []),
      ...(code ? [["stub-left", STUB], ["suppression", SUPPRESS]] : []),
    ];
    for (const { line, text } of f.added) {
      for (const [rule, list] of sets) {
        const hit = list.find(([, re]) => re.test(text));
        if (!hit) continue;
        const item = { sev: hit[0], rule, file: f.path, line, text: text.trim().slice(0, 160), msg: hit[2] };
        const ex = text.match(EXCUSE_RE) || (rule === "suppression" ? text.match(TOOL_REASON_RE) : null);
        if (ex) excused.push({ ...item, reason: ex[1].trim() }); else findings.push(item);
      }
    }
    if (CHECK_CONFIG.test(f.path) && !f.deleted) {
      for (const key of strictGone(f)) findings.push({ sev: "бележка", rule: "config-weakened", file: f.path, line: 0, text: "", msg: `махната опция „${key}: true“ — проверката на типовете е по-слаба` });
    }
    if (test && !f.created) {
      const was = countAsserts(f.removed), now = countAsserts(f.added.map((a) => a.text));
      if (was > now) findings.push({ sev: "бележка", rule: "assert-drop", file: f.path, line: f.added[0]?.line || 0, text: "", msg: `махнати проверки ${was}, добавени ${now} — тестът проверява по-малко` });
    }
  }
  return { findings, excused, stats: { files: files.length, added, removed } };
}

/** Самопроверката: засадено → хванато от НАЗОВАНОТО правило; изрядно → без блокер; пропуск → нехванат. */
export function selftest() {
  const run = (d) => audit(parseDiff(d)).findings;
  const rows = [
    ...PLANTS.map((p) => ({ kind: "засадено", id: p.id, rule: p.rule, caught: run(p.diff).some((x) => x.rule === p.rule), why: p.why })),
    ...CLEAN.map((c) => ({ kind: "изрядно", id: c.id, rule: "—", caught: !run(c.diff).some((x) => x.sev === "блокер"), why: c.why })),
    ...GAPS.map((g) => ({ kind: "пропуск", id: g.id, rule: "—", caught: run(g.diff).length === 0, why: g.why })),
  ];
  return { ok: rows.every((r) => r.caught), rows };
}

function gitDiff(args) {
  return execFileSync("git", ["-c", "core.quotePath=false", "diff", "--no-color", "--no-ext-diff", "-M", "-U0", ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

/** `A..B` и `A...B` отиват към git както са (прегледът на #612: split("..") чупеше трите точки); само `A` → A срещу HEAD. */
export function rangeArgs(spec) {
  const s = String(spec || "");
  return /\.{2,3}/.test(s) ? [s] : [s, "HEAD"];
}

function main(argv) {
  const val = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  if (argv.includes("--selftest")) {
    const r = selftest();
    for (const x of r.rows) console.log(`${x.caught ? "✓" : "✗"} ${x.kind.padEnd(8)} ${x.id.padEnd(16)} ${x.rule.padEnd(14)} ${x.why}`);
    console.log(r.ok ? "✓ самопроверка: всяко засадено е хванато от своето правило; пропуските са описани" : "✗ самопроверка: има засадено, което не е хванато, или изрядно с блокер");
    process.exitCode = r.ok ? 0 : 1;
    return;
  }
  let text;
  const file = val("--diff-file");
  if (file) text = readFileSync(file === "-" ? 0 : file, "utf8");
  else if (argv.includes("--staged")) text = gitDiff(["--cached"]);
  else if (argv.includes("--worktree")) text = gitDiff(["HEAD"]);
  else if (val("--range")) text = gitDiff(rangeArgs(val("--range")));
  else {
    // По подразбиране: работното дърво (commit-нато + незапазено) спрямо общия предшественик с основата.
    const base = val("--base") || "origin/main";
    let mb;
    try { mb = execFileSync("git", ["merge-base", base, "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); }
    catch {
      console.error(`honest-green: няма основа „${base}“ (плитко копие или CI без fetch) — ползвай --staged, --worktree или --base <ref>`);
      process.exitCode = 2;
      return;
    }
    text = gitDiff([mb]);
  }
  const r = audit(parseDiff(text));
  const blockers = r.findings.filter((f) => f.sev === "блокер").length;
  if (argv.includes("--json")) console.log(JSON.stringify(r, null, 2));
  else {
    for (const f of r.findings) console.log(`${f.sev === "блокер" ? "✗" : "▲"} [${f.rule}] ${f.file}${f.line ? ":" + f.line : ""} — ${f.msg}${f.text ? `\n    ${f.text}` : ""}`);
    for (const e of r.excused) console.log(`· изключено [${e.rule}] ${e.file}:${e.line} — ${e.reason}`);
    console.log(`честно зелено: ${blockers} блокер(а) · ${r.findings.length - blockers} бележки · ${r.excused.length} изключени · ${r.stats.files} файла`);
  }
  if (argv.includes("--strict") && blockers) process.exitCode = 1;
}

if (isMain(import.meta.url)) main(process.argv.slice(2));
