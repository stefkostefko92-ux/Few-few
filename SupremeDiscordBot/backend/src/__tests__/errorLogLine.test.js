// backend/src/__tests__/errorLogLine.test.js
// 3.18.1, второ ревю (Кодаджията K4, Разбивача R6 — PoC с канарче): редът за грешка в index.js
// печаташе целия обект на грешката. При счупен JSON body-parser слага суровото тяло в `err.body`
// (lib/read.js: createError(400, …, { body: str, type: "entity.parse.failed" })), а Node го показва —
// тялото на заявката отиваше в лога на контейнера, и то за 4xx. Отговорите за прегледа казват, че
// логовете на заявките пазят само IP, време, метод, път и статус. Писан ПРЕДИ кода.
import { describe, it, expect } from "vitest";
import { inspect } from "node:util";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { errorLogArgs } from "../lib/redactUrl.js";

const CANARY = ["CANARY", "errbody", "3181"].join("-");
const printed = (args) => args.map((a) => (typeof a === "string" ? a : inspect(a, { depth: 5 }))).join(" ");
const req = { method: "POST", originalUrl: `/api/tickets/42?t=${CANARY}` };

function parseError() {
  const err = new SyntaxError(`Unexpected token in JSON at position 30`);
  return Object.assign(err, { status: 400, statusCode: 400, expose: true, type: "entity.parse.failed", body: `{"password":"${CANARY}",` });
}

describe("errorLogArgs — редът за грешка без тяло, query и стойности", () => {
  it("счупен JSON (400): няма тялото, няма query; има метод, път, статус и id", () => {
    const out = printed(errorLogArgs(parseError(), req, "abc123"));
    expect(out).not.toContain(CANARY);
    expect(out).toContain("[err abc123] POST /api/tickets/42 400");
    expect(out).toContain("entity.parse.failed");
  });

  it("4xx: без stack и без message (може да носи вход от клиента)", () => {
    const err = Object.assign(new Error(`bad value ${CANARY}`), { status: 422, code: "E_BAD" });
    const out = printed(errorLogArgs(err, req, "id1"));
    expect(out).not.toContain(CANARY);
    expect(out).toContain("E_BAD");
  });

  it("5xx: стекът остава за отстраняване, но собствените полета на грешката (body, meta) — не", () => {
    const err = Object.assign(new Error("db down"), { code: "P1001", body: CANARY, meta: { target: CANARY } });
    const out = printed(errorLogArgs(err, req, "id2"));
    expect(out).toContain("db down");
    expect(out).toContain("P1001");
    expect(out).not.toContain(CANARY);
    expect(out).toContain(" 500");
  });

  it("не хвърля при грешка, която не е Error", () => {
    expect(() => errorLogArgs("string error", req, "id3")).not.toThrow();
    expect(() => errorLogArgs(null, { method: "GET", url: "/x" }, "id4")).not.toThrow();
  });
});

describe("index.js ползва errorLogArgs, а не целия обект", () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "index.js"), "utf8");
  it("console.error(...errorLogArgs(err, req, id)) и никъде `, err);` в обработчика на грешки", () => {
    expect(src).toMatch(/console\.error\(\.\.\.errorLogArgs\(err, req, id\)\)/);
    expect(src).not.toMatch(/console\.error\(`\[err \$\{id\}\][^\n]*, err\);/);
  });
});
