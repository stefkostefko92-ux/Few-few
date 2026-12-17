// backend/src/__tests__/undeclaredNames.test.js
// 3.18.2 — гейт за ИМЕ БЕЗ ИМПОРТ (същият като в бота). `color: INFO` във formSession.js
// на бота (1f8bdbd22d махна INFO от импорта, остави едната употреба): ESM модулът се зарежда, грешката
// гърми чак при извикване, а проектът няма ESLint (no-undef би я хванал). Всеки DM формуляр падаше.
//
// Тук: всеки модул в src/ се парсва (acorn — идва с @sentry/node) и всяко име в позиция на препратка
// трябва да е декларирано НЯКЪДЕ в модула (импорт, функция, клас, променлива, параметър) или да е
// глобално за Node. Без обхвати — нарочно: целта е липсващият импорт, а не засенчването.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { undeclaredNames } from "./helpers/undeclaredNames.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const acorn = createRequire(import.meta.url)("acorn");

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === "__tests__" || name === "node_modules") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.m?js$/.test(name)) out.push(p);
  }
  return out;
}

const parse = (src) => acorn.parse(src, { ecmaVersion: "latest", sourceType: "module", allowHashBang: true });

describe("няма име без импорт или декларация (backend/src)", () => {
  it("помощникът хваща точно липсващия импорт (INFO) и пуска декларираните и глобалните", () => {
    const src = `import { SUCCESS } from "./colors.js";\nexport function f(x) { const { a } = x; return [SUCCESS, a, INFO, process.env, setTimeout]; }\nexport { other } from "./o.js";`;
    expect(undeclaredNames(parse(src), src).map((h) => h.name)).toEqual(["INFO"]);
  });

  // Ревю 3.18.2 (Кодаджията, мутация): Node има ГЛОБАЛЕН уеб `crypto` без createHmac/createHash —
  // махнат `import crypto from "node:crypto"` (напр. services/webhooks.js) минаваше зелен.
  it("махнат импорт на `crypto` се хваща (глобалният уеб crypto не е node:crypto)", () => {
    const src = `export function sign(k, b) { return crypto.createHmac("sha256", k).update(b).digest("hex"); }`;
    expect(undeclaredNames(parse(src), src).map((h) => h.name)).toEqual(["crypto"]);
    const ok = `export const id = () => globalThis.crypto.randomUUID();`;
    expect(undeclaredNames(parse(ok), ok)).toEqual([]);
  });

  it("без лъжливи находки за `export * as ns from` и `with { type: \"json\" }`", () => {
    const src = `export * as ns from "./x.js";\nimport d from "./a.json" with { type: "json" };\nexport const v = d;`;
    expect(undeclaredNames(parse(src), src)).toEqual([]);
  });

  it("всеки модул в src/", () => {
    const hits = [];
    for (const f of files(SRC)) {
      const src = readFileSync(f, "utf8");
      for (const h of undeclaredNames(parse(src), src)) hits.push(`${relative(SRC, f)}:${h.line} ${h.name}`);
    }
    expect(hits).toEqual([]);
  });
});
