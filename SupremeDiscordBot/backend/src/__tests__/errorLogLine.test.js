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

  it("5xx: кадрите на стека остават за отстраняване, но собствените полета на грешката (body, meta) — не", () => {
    const err = Object.assign(new Error("db down"), { code: "P1001", body: CANARY, meta: { target: CANARY } });
    const out = printed(errorLogArgs(err, req, "id2"));
    // трето ревю (K3/R1): съобщението не влиза и при 5xx — само кадрите; Sentry пази съобщенията извън Prisma
    expect(out).toMatch(/\bat .*errorLogLine\.test\.js/);
    expect(out).not.toContain("db down");
    expect(out).toContain("P1001");
    expect(out).not.toContain(CANARY);
    expect(out).toContain(" 500");
  });

  it("не хвърля при грешка, която не е Error", () => {
    expect(() => errorLogArgs("string error", req, "id3")).not.toThrow();
    expect(() => errorLogArgs(null, { method: "GET", url: "/x" }, "id4")).not.toThrow();
  });
});

// 3.18.1, трето ревю. K1 (Кодаджията, PoC със Stripe грешка): статусът в лога и статусът на отговора
// се смятаха различно — грешка само със `statusCode: 400` връщаше 500 на клиента, а в лога беше „400“ и
// без стек. K3/R1 (Разбивача, PoC с канарче): при 5xx първият ред на стека е самото съобщение, а Prisma
// (PrismaClientValidationError, P2009/P2012) рендира в съобщението аргументите на заявката — стойности
// от query и тялото. Писан ПРЕДИ кода.
describe("errorLogArgs — статусът е този от отговора; при 5xx само кадрите на стека", () => {
  // Форма на рендираното съобщение на Prisma 5 (errorFormat "minimal"): аргументите са в текста.
  function prismaValidationError() {
    const message = [
      "",
      "Invalid `prisma.ticket.findMany()` invocation:",
      "",
      `{ where: { serverId: "1", status: "BOGUS", OR: [ { id: { contains: "${CANARY}" } } ] } }`,
      "",
      `Invalid value for argument \`status\`. Expected TicketStatus. Provided "${CANARY}".`,
    ].join("\n");
    const err = new Error(message);
    err.name = "PrismaClientValidationError";
    err.stack = `${err.name}: ${message}\n    at wn (/app/node_modules/@prisma/client/runtime/library.js:29:1363)\n    at async /app/src/routes/tickets.js:110:21`;
    return err;
  }

  it("K1: подаденият статус печели — statusCode 400 при отговор 500 се пише като 500 и със стек", () => {
    const err = Object.assign(new Error("stripe said no"), { statusCode: 400 });
    const [line, info] = errorLogArgs(err, req, "k1", 500);
    expect(line).toBe("[err k1] POST /api/tickets/42 500");
    expect(info.stack).toMatch(/^\s+at /m);
  });

  it("K1: без подаден статус — само `err.status` (както обработчикът), не `statusCode`", () => {
    const [line] = errorLogArgs(Object.assign(new Error("x"), { statusCode: 400 }), req, "k1b");
    expect(line).toBe("[err k1b] POST /api/tickets/42 500");
  });

  it("K3/R1: Prisma грешка при 5xx — нито стойност от заявката, нито съобщението; кадрите и името остават", () => {
    const out = printed(errorLogArgs(prismaValidationError(), req, "r1", 500));
    expect(out).not.toContain(CANARY);
    expect(out).not.toContain("BOGUS");
    expect(out).toContain("at wn (");
    expect(out).toContain("tickets.js:110:21");
    expect(out).toContain("PrismaClientValidationError");
  });

  it("K3/R1: съобщението не изтича и когато е на няколко реда, които приличат на кадри", () => {
    const err = new Error(`boom\n    at ${CANARY} (fake.js:1:1)`);
    err.stack = `Error: boom\n    at ${CANARY} (fake.js:1:1)\n    at real (/app/src/x.js:5:5)`;
    const out = printed(errorLogArgs(err, req, "r1b", 500));
    expect(out).not.toContain(CANARY);
    expect(out).toContain("at real (");
  });

  // Проверка на поправката (Кодаджията K1, 4-ти кръг): съобщението се махаше с глобален split по целия
  // стек — кратко съобщение („at“, „src“, „ “) изтриваше или разваляше и кадрите.
  it.each(["at", "src", " ", "\n", "a", "Error"])("кратко съобщение %j не изтрива кадрите", (msg) => {
    const err = new Error(msg);
    const [, info] = errorLogArgs(err, req, "k1c", 500);
    expect(info.stack, "кадрите изчезнаха").toMatch(/^\s+at .*errorLogLine\.test\.js/m);
    expect(info.stack).toContain("/src/");
  });

  // Ретест на Разбивача (K1b): V8 рендира стека при първия достъп, затова сменено име влиза в заглавието.
  // Ако името съдържа съобщението, първото срещане е в името, а копието в заглавието оставаше.
  it("K1b: име, което съдържа съобщението — редовете-кадри от съобщението пак не минават", () => {
    const e = new Error(`x\n    at ${CANARY} (fake.js:1:1)`);
    e.name = e.message;
    const out = printed(errorLogArgs(e, req, "k1b", 500));
    expect(out).not.toContain(CANARY);
    expect(out).toMatch(/at .*errorLogLine\.test\.js/);
  });

  it("K1b: име и код-идентификатори остават (нужни за отстраняване), свободен текст в тях — не", () => {
    const ok = Object.assign(new Error("x"), { name: "PrismaClientKnownRequestError", code: "P2002" });
    const out = printed(errorLogArgs(ok, req, "k1d", 500));
    expect(out).toContain("PrismaClientKnownRequestError");
    expect(out).toContain("P2002");
    const bad = Object.assign(new Error("x"), { code: `bad ${CANARY}`, type: `t ${CANARY}` });
    expect(printed(errorLogArgs(bad, req, "k1e", 500))).not.toContain(CANARY);
  });

  it("K1b: празно съобщение и име с ред-кадър — заглавието пак отпада цяло", () => {
    const e = new Error("");
    e.name = `x\n    at ${CANARY} (fake.js:1:1)`;
    const out = printed(errorLogArgs(e, req, "k1c", 500));
    expect(out).not.toContain(CANARY);
    expect(out).toMatch(/at .*errorLogLine\.test\.js/);
  });

  it("K3/R1: хвърлен низ при 5xx не се печата (може да е вход от клиента)", () => {
    const out = printed(errorLogArgs(`bad ${CANARY}`, req, "r1c", 500));
    expect(out).not.toContain(CANARY);
    expect(out).toContain("[err r1c] POST /api/tickets/42 500");
  });
});

describe("index.js ползва errorLogArgs, а не целия обект", () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "index.js"), "utf8");
  it("console.error(...errorLogArgs(err, req, id, status)) и никъде `, err);` в обработчика на грешки", () => {
    expect(src).toMatch(/console\.error\(\.\.\.errorLogArgs\(err, req, id, status\)\)/);
    expect(src).not.toMatch(/console\.error\(`\[err \$\{id\}\][^\n]*, err\);/);
  });
});
