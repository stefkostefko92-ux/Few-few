// gitignore-scope.test.mjs — .gitignore шаблон НЕ бива да крие СОРС, който кодът внася.
//
// Реален дефект (2026-08-04): `panev/.gitignore` съдържаше НЕАНКЕРИРАН `data/`. Замисълът е базата
// (`panev/data/panev.db` — до него стоят `*.db` правилата), но неанкериран шаблон в git съвпада с
// ВСЯКА папка на име `data` на ВСЯКА дълбочина — значи скри и `panev/site/data/`, където живеят
// i18n източниците, които `site/build.mjs` внася (`./data/i18n/{it,en,bg}.mjs`). Файловете така и
// не влязоха в репото: `npm run build:site` пада в чист клон, значи и в CI, и в ДЕПЛОЙ АРХИВА.
// Никой не разбра, защото panev беше единственият продукт без workflow.
//
// Поправка: `/data/` (анкер към корена на продукта) — пази замисъла, спира случайното криене.
// Тук гейтваме КЛАСА, не единичния случай.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SKIP = new Set(["node_modules", "tools", "deploy", "docs", "research", "client", "agents-dashboard", ".git"]);

const productDirs = () => readdirSync(ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith(".") && !SKIP.has(d.name))
  .map((d) => d.name)
  .filter((n) => existsSync(join(ROOT, n, "package.json")) || existsSync(join(ROOT, n, "CLAUDE.md")));

/** Истината за „игнориран ли е" идва от самия git, не от препрочитане на шаблоните. */
const isIgnored = (rel, root = ROOT) =>
  spawnSync("git", ["check-ignore", "-q", rel], { cwd: root }).status === 0;

/** Кои от пътищата git игнорира — една заявка за целия списък (процес на файл е бавно). Проследен
 *  файл не е игнориран, каквито и шаблони да съвпадат (така работи `git check-ignore` без --no-index). */
function ignoredOf(rels, root = ROOT) {
  if (!rels.length) return new Set();
  const r = spawnSync("git", ["check-ignore", "--stdin"], { cwd: root, input: rels.join("\n") + "\n", encoding: "utf8" });
  return new Set((r.stdout ?? "").split("\n").filter(Boolean));
}

const SRC = /\.(mjs|js|ts|tsx|jsx)$/;
const SKIP_DIR = new Set(["node_modules", ".next", "dist", "build", ".git", "coverage"]);

/** JSONC (tsconfig) → JSON: маха ред и блок коментари и висящи запетаи, но САМО извън низовете —
 *  глобовете в `include` носят „/*“ (прегледът на #537: регекс без оглед на низовете чупеше парсването). */
function stripJsonc(text) {
  let out = "", i = 0, inStr = false;
  while (i < text.length) {
    const c = text[i], n = text[i + 1];
    if (inStr) {
      out += c;
      if (c === "\\") { out += n ?? ""; i += 2; continue; }
      if (c === '"') inStr = false;
      i++;
    } else if (c === '"') { inStr = true; out += c; i++; }
    else if (c === "/" && n === "/") { while (i < text.length && text[i] !== "\n") i++; }
    else if (c === "/" && n === "*") { const e = text.indexOf("*/", i + 2); i = e < 0 ? text.length : e + 2; }
    else { out += c; i++; }
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

/**
 * Компилиран изход на tsc: целта е под `outDir` на най-близкия tsconfig.json в продукта и има сорс под
 * `rootDir`, който съществува и git НЕ игнорира (`dist/auth/totp.js` ← `src/auth/totp.ts`) — тоест
 * проследен или ще бъде при `git add`. Тест, пуснат след билда, внася точно това — не е скрит сорс.
 * Без outDir+rootDir, без сорс, със скрит сорс или с нечетим tsconfig → не е пропуск (пада).
 */
function compiledFromTrackedSource(target, root, product) {
  for (let d = dirname(target); d === product || d.startsWith(product + "/"); d = dirname(d)) {
    const tsconfig = join(root, d, "tsconfig.json");
    if (!existsSync(tsconfig)) continue;
    let opts;
    try {
      opts = JSON.parse(stripJsonc(readFileSync(tsconfig, "utf8"))).compilerOptions ?? {};
    } catch { return false; }
    if (typeof opts.outDir !== "string" || typeof opts.rootDir !== "string") return false;
    const out = join(d, opts.outDir);
    if (!target.startsWith(out + "/")) return false;
    const inOut = target.slice(out.length + 1);
    const stem = join(d, opts.rootDir, inOut.replace(/\.(m|c)?js$/, ""));
    const ext = inOut.match(/\.(m|c)?js$/)?.[1] ?? "";
    const candidates = [`${stem}.${ext}ts`, ...(ext ? [] : [`${stem}.tsx`]), `${stem}.${ext}js`];
    return candidates.some((c) => existsSync(join(root, c)) && !isIgnored(c, root));
  }
  return false;
}

/**
 * Сорс, който внася файл, скрит от .gitignore. Внасящият, който git САМ игнорира, не се съди: това е
 * изход на билд (бъндъл, който внася собствените си парчета — korpora/public/editor/), прави се
 * заедно с тях и никой не го очаква в git. Без това тестът падаше на всяка машина, събрала редактора,
 * а в чист клон (CI) минаваше — гейт, който отговаря различно на двете места.
 */
function offenders(root, products) {
  const found = [];
  for (const p of products) {
    const files = [];
    (function walk(d) {
      let ents; try { ents = readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) walk(join(d, e.name)); }
        else if (SRC.test(e.name)) files.push(join(d, e.name));
      }
    })(join(root, p));
    const rel = (f) => f.replace(root + "/", "");
    const generated = ignoredOf(files.map(rel), root);
    const sources = files.filter((f) => !generated.has(rel(f)));
    for (const f of sources.slice(0, 400)) {          // таван: държим теста бърз
      let src; try { src = readFileSync(f, "utf8"); } catch { continue; }
      for (const m of src.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
        const target = rel(join(dirname(f), m[1]));
        // Съди ПАПКАТА на целта: липсващ файл е друг проблем (може да е .ts→.js), скрит е този.
        const dir = dirname(target);
        if ((isIgnored(dir, root) || isIgnored(target, root)) && !compiledFromTrackedSource(target, root, p))
          found.push(`${rel(f)} внася „${m[1]}" → „${target}", но git го ИГНОРИРА`);
      }
    }
  }
  return [...new Set(found)];
}

// ПОВЕДЕНЧЕСКИ, не шаблонен. Първата версия гейтваше самия ШАБЛОН (неанкериран `data/`) и това ме
// накара да „поправя" превантивно три несвързани продукта — при което scope-check с право падна:
// монорепо закон №1 е един продукт на промяна. Правило, което за да е зелено иска да пипнеш чужди
// продукти, е сгрешено правило. Затова тук се съди ЕФЕКТЪТ: игнориран ли е файл, който кодът внася.
// Неанкериран `data/` в продукт без вложена `data/` папка е безобиден и не бива да гейтва нищо.
test("нито един продукт не ИГНОРИРА файл, който собственият му код внася", () => {
  const found = offenders(ROOT, productDirs());
  assert.deepEqual(found, [],
    "код внася файл, който .gitignore крие (невидим за CI, за деплой архива и за ревюто):\n  " + found.join("\n  "));
});

// ЗЪБИТЕ на пропускането: в отделно git репо — сорс, който внася скрит файл, пак пада; изход на билд,
// който внася своето парче, не пада. Без зависимост от наредбата на който и да е продукт.
test("изход на билд, който внася своите парчета, не е нарушение — сорс, който внася скрит файл, е", () => {
  const dir = mkdtempSync(join(tmpdir(), "gitignore-scope-"));
  try {
    assert.equal(spawnSync("git", ["init", "-q"], { cwd: dir }).status, 0, "git init");
    mkdirSync(join(dir, "app", "src"), { recursive: true });
    mkdirSync(join(dir, "app", "out", "chunks"), { recursive: true });
    writeFileSync(join(dir, "app", ".gitignore"), "/out/\n");
    writeFileSync(join(dir, "app", "src", "main.js"), 'import "../out/chunks/a.js";\n');
    writeFileSync(join(dir, "app", "out", "entry.js"), 'import "./chunks/a.js";\n');
    writeFileSync(join(dir, "app", "out", "chunks", "a.js"), "export {};\n");
    assert.deepEqual(offenders(dir, ["app"]), [
      'app/src/main.js внася „../out/chunks/a.js" → „app/out/chunks/a.js", но git го ИГНОРИРА',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Тестове, пуснати СЛЕД билда (`npm run build && node --test`), внасят компилирания изход — liftcon/server
// внася `../dist/*.js` (outDir на tsconfig). Това не е скрит сорс: `dist/a.js` идва от ПРОСЛЕДЕНИЯ
// `src/a.ts`. Гейтът беше червен в main само заради това (29.11.2026). Пропускът е тесен: целта трябва да е
// под `outDir` на tsconfig.json в продукта И да има проследен сорс под `rootDir`. Иначе пада, както преди.
test("тест, който внася компилирания изход на tsc (outDir ← проследен rootDir), не е нарушение — dist без сорс е", () => {
  const dir = mkdtempSync(join(tmpdir(), "gitignore-scope-tsc-"));
  try {
    assert.equal(spawnSync("git", ["init", "-q"], { cwd: dir }).status, 0, "git init");
    const app = join(dir, "app");
    mkdirSync(join(app, "src", "auth"), { recursive: true });
    mkdirSync(join(app, "test"), { recursive: true });
    mkdirSync(join(app, "dist", "auth"), { recursive: true });
    writeFileSync(join(app, ".gitignore"), "dist/\nsrc/private.ts\n");
    // JSONC: ред и блок коментари, а глобовете в `include` носят „/*“ и „*/“ ВЪТРЕ в низове — махане на
    // коментари без оглед на низовете ги чупеше (прегледът на #537) и гейтът ставаше фалшиво червен.
    writeFileSync(join(app, "tsconfig.json"), [
      "{",
      "  // коментар — tsconfig е JSONC",
      '  /* блок */ "compilerOptions": { "outDir": "dist", "rootDir": "src" },',
      '  "include": ["src/*"],',
      '  /* изключени */ "exclude": ["src/**/*.spec.ts"]',
      "}",
    ].join("\n") + "\n");
    writeFileSync(join(app, "src", "app.ts"), "export const a = 1;\n");
    writeFileSync(join(app, "src", "auth", "totp.ts"), "export const t = 1;\n");
    writeFileSync(join(app, "src", "private.ts"), "export const p = 1;\n");
    writeFileSync(join(app, "test", "app.test.mjs"), [
      'import "../dist/app.js";',          // ← src/app.ts: пропуска се
      'import "../dist/auth/totp.js";',    // ← src/auth/totp.ts: пропуска се
      'import "../dist/ghost.js";',        // няма src/ghost.ts → пада
      'import "../dist/private.js";',      // сорсът е СКРИТ (src/private.ts игнориран) → пада
    ].join("\n") + "\n");
    assert.deepEqual(offenders(dir, ["app"]).sort(), [
      'app/test/app.test.mjs внася „../dist/ghost.js" → „app/dist/ghost.js", но git го ИГНОРИРА',
      'app/test/app.test.mjs внася „../dist/private.js" → „app/dist/private.js", но git го ИГНОРИРА',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("panev: замисълът е запазен — базата се игнорира, site/data НЕ се игнорира", () => {
  // Двата инварианта на конкретната поправка (regression за реалния дефект).
  assert.ok(isIgnored("panev/data/panev.db"), "базата на panev трябва да остане извън git");
  assert.ok(!isIgnored("panev/site/data/i18n/it.mjs"), "i18n източниците на сайта НЕ бива да са скрити");
});

test("panev вече има собствен path-филтриран workflow (беше единственият продукт без CI)", () => {
  const wf = join(ROOT, ".github", "workflows", "panev.yml");
  assert.ok(existsSync(wf), "panev.yml липсва");
  const s = readFileSync(wf, "utf8");
  assert.match(s, /'panev\/\*\*'/, "тригерът трябва да е филтриран по panev/**");
  assert.match(s, /node --check/, "гейтът проверява поне синтаксиса на сорса");
  // Докато site/data липсваше (стар неанкериран `data/` в .gitignore), build:site нямаше място в гейта.
  // От #255 site/data е в репото и билдът Е гейтът: генераторът минава и страниците съвпадат с
  // репото. Тестът проверява ИЗПЪЛНЕНИЕ, не споменаване — коментарите и echo редовете се махат
  // (детектор, който брои споменаване вместо изпълнение, вече е хващан три пъти в това репо).
  assert.ok(existsSync(join(ROOT, "panev", "site", "data", "products.mjs")), "site/data/products.mjs трябва да е в репото");
  const code = s.split("\n")
    .filter((l) => !/^\s*#/.test(l)) // YAML коментар
    .filter((l) => !/^\s*echo\s/.test(l)) // ехо в лога, не изпълнена команда
    .join("\n");
  assert.match(code, /^\s*npm run build:site\s*$/m, "build:site трябва да е изпълнена стъпка на гейта");
  assert.match(code, /git status --porcelain/, "разминаване на генерираните страници с репото трябва да пада");
  assert.match(code, /exit 1/, "при разминаване стъпката излиза с грешка");

  // ЗЪБИТЕ: build:site, останал само в коментар, не се брои за стъпка.
  const onlyComment = code.replace(/^\s*npm run build:site\s*$/m, "          # npm run build:site");
  const stripped = onlyComment.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  assert.doesNotMatch(stripped, /^\s*npm run build:site\s*$/m, "предпоставка — иначе горната проверка е празна");
});
