#!/usr/bin/env node
// tools/security/ignored-sources.mjs — сорс файл, който `.gitignore` е изключил по невнимание.
//
// Защо (03.12.2026): редът `media/` в rotta/.gitignore беше за папката с качените файлове, но изключи и
// `rotta/src/media/`. Локално файлът си беше на диска — typecheck, тестове и билд минаваха. Архивът от
// main (деплоят и CI) нямаше `src/media/image.ts` и Docker билдът на сървъра падна с TS2307. CI не го
// хвана, защото не тръгваше; а и в чист checkout такъв файл просто липсва — грешката се вижда само там,
// където файлът Е на диска. Затова проверката е ЛОКАЛНА: pre-commit кука и tools/agents/gate.mjs.
//
// Какво се смята за сорс: файл с разширение на код в папка src/, app/, lib/ или prisma/ — без
// генерираното и билда (node_modules, dist, build, generated, .gradle…) и без изрично разрешеното в
// ALLOW (с причина). Снимки, бази (*.db) и други данни не са код — те се игнорират законно.
//
// Употреба:
//   node tools/security/ignored-sources.mjs            # цялото репо
//   node tools/security/ignored-sources.mjs <път...>   # само тези папки (от корена на репото)
// Изход: 0 = чисто; 1 = игнориран сорс; 2 = вътрешна грешка (извън git и т.н. — fail-closed).

import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const RED = "\x1b[31m", GRN = "\x1b[32m", DIM = "\x1b[2m", RST = "\x1b[0m";

const SOURCE_DIRS = new Set(["src", "app", "lib", "prisma"]);
const SKIP_DIRS = new Set([
  "node_modules", "dist", "build", "out", "generated", "coverage", "vendor", "target", "__pycache__",
  ".next", ".nuxt", ".svelte-kit", ".output", ".turbo", ".cache", ".gradle", ".kotlin", ".expo", ".git",
]);
const CODE_EXT = /\.(?:[cm]?[jt]sx?|kts?|java|py|prisma|sql|ejs|html|css|scss|vue|svelte|php|go|rs|lua|sh)$/i;
// Изрично разрешени игнорирани сорс папки — само генерирани, с причина. Нов запис = съзнателно решение.
const ALLOW = [
  ["zabobovdol/android/app/", "Bubblewrap генерира Android проекта от twa-manifest.json (zabobovdol/android/.gitignore)"],
];
const WALK_LIMIT = 100_000;

const fail = (msg) => {
  console.error(`${RED}✘ ignored-sources: ${msg}${RST}`);
  process.exit(2);
};

const git = (cwd, args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });

const allowed = (rel) => ALLOW.some(([prefix]) => rel.startsWith(prefix));
const skipped = (segs) => segs.some((s) => SKIP_DIRS.has(s));

/** Сорс ли е игнорираният файл (път от корена на репото, с „/“). */
function isSource(rel) {
  const segs = rel.split("/");
  const dirs = segs.slice(0, -1);
  return !skipped(dirs) && dirs.some((s) => SOURCE_DIRS.has(s)) && CODE_EXT.test(segs.at(-1)) && !allowed(rel);
}

/** Файловете в игнорирана папка (git я показва като един ред „път/“), без пропуснатите подпапки. */
function walk(top, relDir, out, budget) {
  for (const e of readdirSync(join(top, relDir), { withFileTypes: true })) {
    if (--budget.left < 0) fail(`повече от ${WALK_LIMIT} игнорирани файла за обхождане — стесни с пътища`);
    const rel = `${relDir}${e.name}`;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name) && !allowed(`${rel}/`)) walk(top, `${rel}/`, out, budget);
    } else if (e.isFile()) {
      out.push(rel);
    }
  }
}

function main() {
  const paths = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  let top;
  try {
    top = git(process.cwd(), ["rev-parse", "--show-toplevel"]).trim();
  } catch {
    fail("не е git репо (git rev-parse --show-toplevel)");
  }
  let entries;
  try {
    entries = git(top, ["ls-files", "-z", "-o", "-i", "--exclude-standard", "--directory", "--", ...paths])
      .split("\0")
      .filter(Boolean);
  } catch (e) {
    fail(`git ls-files: ${String(e.stderr || e.message).trim()}`);
  }

  const files = [];
  const budget = { left: WALK_LIMIT };
  for (const entry of entries) {
    if (!entry.endsWith("/")) {
      files.push(entry);
      continue;
    }
    if (skipped(entry.split("/")) || allowed(entry)) continue;
    walk(top, entry, files, budget);
  }

  const found = files.filter(isSource).sort();
  if (!found.length) {
    console.log(`${GRN}✓ ignored-sources: чисто — нито един игнориран сорс файл в src/ app/ lib/ prisma/.${RST}`);
    return;
  }
  // Кое правило го изключва: `git check-ignore -v` → „файл:ред:шаблон<TAB>път“.
  const rules = new Map();
  try {
    for (const line of git(top, ["check-ignore", "-v", "--", ...found]).split("\n").filter(Boolean)) {
      const [rule, path] = line.split("\t");
      rules.set(path, rule);
    }
  } catch {
    /* без причината списъкът пак е верен */
  }
  console.error(
    `${RED}✘ ignored-sources: ${found.length === 1 ? "1 сорс файл е изключен" : `${found.length} сорс файла са изключени`} от .gitignore — локалният билд ${found.length === 1 ? "го" : "ги"} вижда, а архивът от git (деплой, CI) — не:${RST}`,
  );
  for (const f of found) console.error(`  ${f}${rules.has(f) ? `  ${DIM}← ${rules.get(f)}${RST}` : ""}`);
  console.error(
    `${DIM}  Поправка: закотви правилото към папката, за която е (напр. „/media/“ вместо „media/“), после git add.\n` +
      `  Само ако папката наистина е генерирана — запис в ALLOW в tools/security/ignored-sources.mjs с причина.${RST}`,
  );
  process.exit(1);
}

main();
