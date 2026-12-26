// backend/src/__tests__/agencyRemoved.test.js
// 3.18.0 — Agency се маха изцяло, местата стават отделен White-label грант (спец:
// docs/AGENCY_REMOVAL_SPEC.md, раздел З1, страната на backend + схемата). Гейт срещу ВРЪЩАНЕ
// на агенционния код.
//
// Чете файловете от диска и мачва върху СЪДЪРЖАНИЕТО: коментарите се махат първо (по-ранна
// бележка „agencyId е махнат“ не е код и не бива нито да чупи гейта, нито да го заблуждава).
// Позволени са само легаси пазачът и еднократната стъпка преди миграцията; историята
// (старите миграции, CHANGELOG) не се пипа.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const rel = (p) => relative(BACKEND, p).split("\\").join("/");

// Файловете, на които е позволено да знаят за агенцията (спец, Д и А).
const LEGACY_ALLOWED = ["src/lib/legacyAgency.js", "scripts/agency-sunset.mjs"];

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name === "migrations" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(js|mjs|cjs)$/.test(name)) out.push(p);
  }
  return out;
}

// Маха /* … */ и // … (цял ред или след интервал), за да мачваме само код.
const stripJsComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/.*$/gm, "");

// Връща „файл:ред“ за всеки ред код (без коментари), който мачва регекса.
function scan(files, re) {
  const hits = [];
  for (const abs of files) {
    stripJsComments(readFileSync(abs, "utf-8")).split("\n").forEach((line, i) => {
      if (re.test(line)) hits.push(`${rel(abs)}:${i + 1}  ${line.trim()}`);
    });
  }
  return hits;
}

const srcFiles = () => walk(join(BACKEND, "src"));
const srcAndScripts = () => [...walk(join(BACKEND, "src")), ...walk(join(BACKEND, "scripts"))]
  .filter((abs) => !LEGACY_ALLOWED.includes(rel(abs)));

const readText = (p) => readFileSync(join(BACKEND, p), "utf-8");

describe("З1: кодът няма агенционни планове и достъп до модела", () => {
  it("З1: гейтът наистина сканира кода (защита срещу празно зелено)", () => {
    expect(srcFiles().length).toBeGreaterThan(50);
    expect(srcAndScripts().length).toBeGreaterThan(50);
  });

  it("З1: в backend/src няма планове agency5 и agency10", () => {
    expect(scan(srcFiles(), /agency(?:5|10)(?!\d)/)).toEqual([]);
  });

  it("З1: нищо не вика prisma.agency", () => {
    expect(scan(srcAndScripts(), /\bprisma\.agency\b/)).toEqual([]);
  });

  it("З1: нищо не вика tx.agency", () => {
    expect(scan(srcAndScripts(), /\btx\.agency\b/)).toEqual([]);
  });

  it("З1: agencyId не се споменава извън легаси пазача и стъпката преди миграцията", () => {
    expect(scan(srcAndScripts(), /\bagencyId\b/)).toEqual([]);
  });
});

describe("Е1: API-то на агенциите го няма", () => {
  it("Е1: routes/agency.js не съществува", () => {
    expect(existsSync(join(BACKEND, "src/routes/agency.js"))).toBe(false);
  });

  it("Е1: index.js не монтира /api/agency", () => {
    expect(stripJsComments(readText("src/index.js"))).not.toMatch(/\/api\/agency/);
  });
});

describe("З1: схемата на Prisma", () => {
  const schema = () => readText("prisma/schema.prisma").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/.*$/gm, "");

  it("З1: schema.prisma няма model Agency", () => {
    expect(schema()).not.toMatch(/^model\s+Agency\b/m);
  });

  it("З1: schema.prisma няма agencyId", () => {
    expect(schema()).not.toMatch(/\bagencyId\b/);
  });

  it("Б1: model Server носи nullable grantPlan, grantUntil, grantReason и grantRef", () => {
    const block = /^model\s+Server\s*\{([\s\S]*?)^\}/m.exec(schema());
    expect(block, "model Server липсва в schema.prisma").not.toBeNull();
    const field = (name) => new RegExp(`^\\s*${name}\\s+(\\S+)`, "m").exec(block[1])?.[1];
    expect({
      grantPlan: field("grantPlan"),
      grantUntil: field("grantUntil"),
      grantReason: field("grantReason"),
      grantRef: field("grantRef"),
    }).toEqual({ grantPlan: "String?", grantUntil: "DateTime?", grantReason: "String?", grantRef: "String?" });
  });
});

describe("Е2: конфигурацията", () => {
  it("Е2: .env.example няма DISCORD_SKU_AGENCY", () => {
    expect(readText(".env.example")).not.toMatch(/DISCORD_SKU_AGENCY/);
  });
});

describe("А: деплой — стъпката преди миграцията", () => {
  // Без редовете-коментари: бележка „преди migrate deploy“ не е команда.
  const entrypoint = () => readText("docker-entrypoint.sh").replace(/^\s*#.*$/gm, "");

  it("А: docker-entrypoint.sh пуска agency-sunset преди prisma migrate deploy", () => {
    const sh = entrypoint();
    const sunset = sh.search(/^\s*node\s+\S*agency-sunset\.mjs\b/m);
    const migrate = sh.search(/^\s*npx\s+prisma\s+migrate\s+deploy\b/m);
    expect(sunset, "няма команда `node …/agency-sunset.mjs`").toBeGreaterThan(-1);
    expect(migrate, "няма команда `npx prisma migrate deploy`").toBeGreaterThan(-1);
    expect(sunset).toBeLessThan(migrate);
  });

  it("А7: грешката на agency-sunset не се заглушава (без || true) и set -e е включен", () => {
    const sh = entrypoint();
    const line = sh.split("\n").find((l) => /^\s*node\s+\S*agency-sunset\.mjs\b/.test(l));
    expect(line, "няма команда `node …/agency-sunset.mjs`").toBeDefined();
    expect(line).not.toMatch(/\|\|/);
    expect(sh).toMatch(/^\s*set\s+-e\b/m);
  });
});
