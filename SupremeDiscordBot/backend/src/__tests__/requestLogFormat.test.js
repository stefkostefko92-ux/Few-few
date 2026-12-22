// backend/src/__tests__/requestLogFormat.test.js
// К8.1 (CC6) на docs/AGENCY_REMOVAL_SPEC.md — дневникът на заявките в продукция пази само
// IP, време, метод, път и статус. Без препращача (`:referrer`) и без браузъра (`:user-agent`).
//
// ДЕФЕКТЪТ: `morgan("combined")` пише и двете. Препращачът не се маскираше (`Referer` с `?t=` към
// транскрипт е пълен ключ), а браузърът е допълнителен идентификатор, който политиката не оправдава.
// Пътят минава през `logPath` — без query частта и фрагмента (17.12.2026; преди — `redactSecretParams`).
//
// Тестът ИЗПЪЛНЯВА кода от `src/index.js`: изрязва морган блока (от първото `morgan.token(`/`morgan.format(`
// до края на `app.use(morgan(…))`), пуска го в истинско Express приложение с NODE_ENV=production и
// чете реалния ред, записан в stdout. `index.js` не се зарежда цял (стартира сървър, Redis, Prisma).
//
// ПРЕДПОЛОЖЕНИЕ (виж spec_gaps): форматът остава дефиниран в `index.js`. Ако се изнесе в модул,
// тестът следва да се обнови, като извика същия модул.
import { describe, it, expect, afterEach, vi } from "vitest";
import express from "express";
import morgan from "morgan";
import request from "supertest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { redactSecretParams, logPath } from "../lib/redactUrl.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const raw = readFileSync(join(SRC, "index.js"), "utf8");
// Само цели редове коментар — достатъчно, за да не мачва текст от обяснения.
const source = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** Индекс на затварящата скоба към `open` (позиция на `(`), прескача низове и шаблони. */
function matchParen(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const q = ch;
      for (i++; i < src.length && src[i] !== q; i++) if (src[i] === "\\") i++;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")" && --depth === 0) return i;
  }
  return -1;
}

/** Блокът на morgan в index.js: от първата дефиниция на token/format до края на app.use(morgan(…)). */
function morganBlock() {
  const mount = source.indexOf("app.use(morgan(");
  if (mount < 0) return null;
  const end = matchParen(source, source.indexOf("(", mount)) + 1;
  const defs = [source.indexOf("morgan.token("), source.indexOf("morgan.format(")].filter((i) => i >= 0 && i < mount);
  const start = defs.length ? Math.min(...defs) : mount;
  return source.slice(start, source.indexOf(";", end) + 1);
}

/** Пуска блока на morgan в production и връща записания ред за една заявка. */
async function logLineFor({ path, headers }) {
  const block = morganBlock();
  expect(block, "не намирам app.use(morgan(…)) в index.js — тестът е сляп").toBeTruthy();

  const writes = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => { writes.push(String(chunk)); return true; });

  const app = express();
  // eslint-disable-next-line no-new-func
  new Function("morgan", "redactSecretParams", "logPath", "app", "process", block)(
    morgan, redactSecretParams, logPath, app, { env: { ...process.env, NODE_ENV: "production" } },
  );
  app.get("*", (_req, res) => res.status(404).send("x"));

  const req = request(app).get(path);
  for (const [k, v] of Object.entries(headers || {})) req.set(k, v);
  await req;
  // morgan пише при `finish`; даваме на цикъла един ход, без таймер.
  await new Promise((r) => setImmediate(r));
  const line = writes.find((w) => w.includes("GET"));
  vi.restoreAllMocks();
  return line;
}

afterEach(() => vi.restoreAllMocks());

describe("К8.1 — собственият формат на morgan в продукция", () => {
  const UA = ["CANARY", "useragent", "k8"].join("-");
  const REF = `https://canary-${"referrer"}.example/page?t=${["CANARY", "reftoken", "k8"].join("-")}`;
  const TOKEN = ["CANARY", "urltoken", "k8"].join("-");

  it("блокът на morgan се намира и върви (иначе тестът е сляп)", async () => {
    const line = await logLineFor({ path: "/ping", headers: {} });
    expect(line, "morgan не записа нищо").toBeTruthy();
  });

  it("редът НЕ съдържа браузъра и препращача", async () => {
    const line = await logLineFor({
      path: "/archive/ticket/42",
      headers: { "User-Agent": UA, Referer: REF },
    });
    expect(line).toBeTruthy();
    expect(line, "user-agent в дневника").not.toContain(UA);
    expect(line, "препращач в дневника").not.toContain("canary-referrer.example");
    expect(line).not.toContain("reftoken");
    // Форматът „combined“ завършва с двойка кавички `"referrer" "user-agent"`.
    expect(line).not.toMatch(/"[^"]*"\s+"[^"]*"\s*$/);
  });

  it("редът пази IP, метод, път и статус", async () => {
    const line = await logLineFor({ path: "/api/servers/123/tickets", headers: { "User-Agent": UA } });
    expect(line).toMatch(/127\.0\.0\.1|::1/);
    expect(line).toContain("GET");
    expect(line).toContain("/api/servers/123/tickets");
    expect(line).toMatch(/\s404\b/);
    // времето — във формат с година (clf или iso), без да заковаваме точния вид
    expect(line).toMatch(/20\d\d/);
  });

  // 17.12.2026 (ревюто на Разбивача върху отговорите за Discord): политиката, ROPA и формулярът
  // казват „път“, а редът пишеше и всеки параметър извън шестте маскирани. Сега query частта
  // изобщо не влиза — без списък, който да изостава от новите параметри.
  it("редът пази само пътя: query частта и фрагментът не влизат изобщо", async () => {
    const other = ["CANARY", "userid", "k8"].join("-");
    const line = await logLineFor({ path: `/archive/ticket/42?t=${TOKEN}&page=2&userId=${other}#x`, headers: {} });
    expect(line).toContain("/archive/ticket/42");
    expect(line).not.toContain(TOKEN);
    expect(line).not.toContain(other);
    expect(line).not.toContain("page=2");
    expect(line).not.toMatch(/\/archive\/ticket\/42\?/);
  });

  it("кодът и state на входа през Discord също се маскират", async () => {
    const code = ["CANARY", "oauthcode", "k8"].join("-");
    const line = await logLineFor({ path: `/api/auth/callback?code=${code}&state=${code}`, headers: {} });
    expect(line).not.toContain(code);
  });
});

describe("К8.1 — статичен гейт върху index.js", () => {
  it("в продукция не е „combined“ и форматът не споменава :referrer, :referer, :user-agent", () => {
    const block = morganBlock();
    expect(block).toBeTruthy();
    expect(block, "формат combined връща препращача и браузъра").not.toMatch(/["'`]combined["'`]/);
    expect(block).not.toMatch(/:referr?er\b/i);
    expect(block).not.toMatch(/:user-agent/i);
    expect(block).not.toMatch(/\breq\.headers\b|\breq\.get\(|\breq\.header\(/);
  });

  it("morgan.token(\"url\", …logPath…) остава преди монтирането", () => {
    const token = source.search(/morgan\.token\(\s*["']url["'][^\n]*logPath\(/);
    const mount = source.indexOf("app.use(morgan(");
    expect(token).toBeGreaterThanOrEqual(0);
    expect(token).toBeLessThan(mount);
  });
});
