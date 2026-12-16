// backend/src/__tests__/transcriptLock.test.js
// Изтриването по искане и генерирането на транскрипти не се разминават (ревю на
// Разбивача F3 и ревю на Кодаджията, 16.12.2026).
//
// Състезанието: път, който генерира транскрипт от редовете на тикета (затваряне,
// архивиране, първо отваряне на архива, регенериране по заявка на бота, нощното
// възстановяване), чете тикета; изтриването (lib/dsr.js) анонимизира редовете и
// регенерира транскриптите — но пропуска тикети с празен транскрипт — после пътят пише
// HTML от стария прочит. Името и текстът на изтрития човек остават, а одитът казва
// DSR_ERASED.
//
// Serializable не помага: Postgres следи конфликта само ако И ДВЕТЕ транзакции са
// serializable, а изтриването е ReadCommitted. Затова — обща advisory заключалка в
// транзакцията, взета ПРЕДИ четенето. И при двата реда резултатът е верен: изтриването
// чака пътя и после регенерира и новия транскрипт; или пътят чака изтриването и чете
// вече анонимизираните редове.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const calls = [];
const prismaMock = {
  $transaction: vi.fn(async (fn, opts) => { calls.push(["tx", opts]); return fn(prismaMock); }),
  $queryRaw: vi.fn(async (strings) => { calls.push(["sql", strings.join("?")]); return [{ ok: 1 }]; }),
};
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const { lockTranscripts, withTranscriptLock, isLockTimeout, isTranscriptBusy, LOCK_WAIT_MS, TX_TIMEOUT_MS } = await import("../lib/transcriptLock.js");

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const code = (rel) => readFileSync(join(SRC, rel), "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

beforeEach(() => { calls.length = 0; });

describe("lockTranscripts", () => {
  it("пътищата, които пишат: граница на чакането, после СПОДЕЛЕНА заключалка — не се чакат помежду си", async () => {
    await lockTranscripts(prismaMock);
    const sql = calls.filter(([k]) => k === "sql").map(([, s]) => s);
    expect(sql).toHaveLength(2);
    expect(sql[0]).toMatch(/set_config\('lock_timeout', \?, true\)/);
    expect(sql[1]).toMatch(/pg_advisory_xact_lock_shared\(/);
  });

  it("изтриването: ИЗКЛЮЧИТЕЛНА заключалка на същия ключ — чака текущите и спира новите", async () => {
    await lockTranscripts(prismaMock, { exclusive: true });
    const sql = calls.filter(([k]) => k === "sql").map(([, s]) => s);
    expect(sql[1]).toMatch(/pg_advisory_xact_lock\(/);
    expect(sql[1]).not.toMatch(/_shared/);
    const key = (s) => s.match(/\((\d+)\)/)?.[1];
    calls.length = 0;
    await lockTranscripts(prismaMock);
    expect(key(calls.filter(([k]) => k === "sql")[1][1])).toBe(key(sql[1]));
  });

  it("чакането пада чисто (lock_timeout) преди срока на транзакцията, а той — преди таймаута на бота", () => {
    const botTimeout = Number(readFileSync(join(SRC, "..", "..", "bot", "src", "utils", "api.js"), "utf8").match(/timeout:\s*(\d+)/)[1]);
    expect(LOCK_WAIT_MS).toBeGreaterThan(0);
    expect(TX_TIMEOUT_MS).toBeGreaterThanOrEqual(LOCK_WAIT_MS + 3000);
    expect(TX_TIMEOUT_MS).toBeLessThan(botTimeout);
  });
});

// Формата е проверена на живо (Prisma 5.22 + Postgres 16, 16.12.2026): изтекло чакане →
// P2010 с meta.code 55P03; изтекъл срок на транзакцията → P2028.
describe("разпознаване на заетата заключалка", () => {
  const lockErr = Object.assign(new Error("Raw query failed. Code: `55P03`"), { code: "P2010", meta: { code: "55P03" } });
  it("isLockTimeout: само P2010 с 55P03", () => {
    expect(isLockTimeout(lockErr)).toBe(true);
    expect(isLockTimeout({ code: "P2010", meta: { code: "23505" } })).toBe(false);
    expect(isLockTimeout({ code: "P2028" })).toBe(false);
    expect(isLockTimeout(new Error("55P03"))).toBe(false);
    expect(isLockTimeout(null)).toBe(false);
  });
  it("isTranscriptBusy: изтекло чакане или изтекъл срок на транзакцията", () => {
    expect(isTranscriptBusy(lockErr)).toBe(true);
    expect(isTranscriptBusy({ code: "P2028" })).toBe(true);
    expect(isTranscriptBusy(new TypeError("boom"))).toBe(false);
  });
});

describe("withTranscriptLock", () => {
  it("транзакция със срок TX_TIMEOUT_MS, заключалката е първа, после кодът на пътя", async () => {
    const out = await withTranscriptLock(async (tx) => { calls.push(["fn", tx === prismaMock]); return 42; });
    expect(out).toBe(42);
    expect(calls[0]).toEqual(["tx", { timeout: TX_TIMEOUT_MS }]);
    expect(calls.map(([k]) => k)).toEqual(["tx", "sql", "sql", "fn"]);
    expect(calls[2][1]).toMatch(/_shared/);
    expect(calls[3][1]).toBe(true);
  });
});

// ── Гейт по изходния код ────────────────────────────────────────────────────
// Всеки файл, който генерира транскрипт от редовете на тикета, трябва да го прави ВЪТРЕ
// в заключена транзакция — и регенерирането в dsr.js. Без изключения: път, който пише
// стар прочит след регенерирането, връща името (bot.js при архивиране го правеше).
function* walk(dir) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (n === "__tests__" || n === "node_modules") continue;
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (n.endsWith(".js")) yield p;
  }
}

/** Телата на всички `withTranscriptLock(async (tx) => { … })` и `$transaction(async (tx) => { await lockTranscripts(tx); … })`. */
function lockedBodies(src) {
  const bodies = [];
  const re = /(withTranscriptLock\(async \(tx\) => \{|\$transaction\(async \(tx\) => \{\s*await lockTranscripts\(tx[^;]*;)/g;
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length;
    let depth = 1;
    const start = i;
    while (i < src.length && depth > 0) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}") depth--;
      i++;
    }
    bodies.push([start, i]);
  }
  return bodies;
}

const EXEMPT = new Set(["utils/archive.js"]); // самата дефиниция на generateHtmlTranscript

describe("гейт: всяко генериране на транскрипт от редовете е под заключалката", () => {
  const files = [...walk(SRC)].map((p) => relative(SRC, p)).filter((f) => !EXEMPT.has(f) && /generateHtmlTranscript\(/.test(code(f)));

  it("намира всички известни пътища (иначе гейтът е сляп)", () => {
    expect(files.sort()).toEqual(["lib/dsr.js", "lib/ticketClose.js", "lib/transcriptRestore.js", "routes/archive.js", "routes/bot.js"]);
  });

  it.each(["lib/dsr.js", "lib/ticketClose.js", "lib/transcriptRestore.js", "routes/archive.js", "routes/bot.js"])("%s", (f) => {
    const src = code(f);
    const bodies = lockedBodies(src);
    const outside = [...src.matchAll(/generateHtmlTranscript\(/g)].map((m) => m.index).filter((at) => !bodies.some(([a, b]) => at > a && at < b));
    expect(outside, `генериране извън заключалката в ${f}`).toEqual([]);
  });

  it("dsr.js: самото изтриване взима ИЗКЛЮЧИТЕЛНАТА заключалка първа, със същия срок", () => {
    expect(code("lib/dsr.js")).toMatch(/\$transaction\(async \(tx\) => \{\s*await lockTranscripts\(tx, \{ exclusive: true \}\);[\s\S]*?\}, \{ timeout: TX_TIMEOUT_MS \}\);/);
  });

  // Ревю на Кодаджията: затваряне, записало CLOSED преди заключалката, оставаше наполовина
  // при изтекло чакане — без транскрипт, одит и webhook, а нов опит казваше ALREADY_CLOSED.
  // После: тикет с изтрит канал оставаше OPEN, защото Discord пращаше събитието веднъж.
  it("ticketClose.js: CLOSED и транскриптът — в една заключена транзакция", () => {
    const src = code("lib/ticketClose.js");
    const [a, b] = lockedBodies(src)[0];
    const body = src.slice(a, b);
    expect(body.indexOf("claimAndLoad(tx, claim)")).toBeGreaterThan(-1);
    expect(body.indexOf("generateHtmlTranscript(")).toBeGreaterThan(body.indexOf("claimAndLoad(tx, claim)"));
    const claim = src.slice(src.indexOf("async function claimAndLoad"), src.indexOf("export async function closeTicketIfOpen"));
    expect(claim).toMatch(/status: "CLOSED"/);
    // Токенът — през транзакцията: глобален prisma на заключен от нея ред би чакал сам себе си.
    expect(claim).toMatch(/ensureArchiveToken\([^)]*, tx\)/);
  });

  it("ticketClose.js: само при изтекло чакане затваря БЕЗ транскрипт; всяка друга грешка се хвърля", () => {
    const src = code("lib/ticketClose.js");
    const fn = src.slice(src.indexOf("export async function closeTicketIfOpen"));
    const c = fn.match(/catch \(err\) \{([\s\S]*?)\n  \}/)[1];
    expect(c).toMatch(/if \(!isLockTimeout\(err\)\) throw err;/);
    expect(c).toMatch(/claimAndLoad\(tx, claim\)/);
    expect(c).not.toMatch(/generateHtmlTranscript|archiveHtml/);
  });

  // Отговор, генериран извън заключалката по време на изтриване, би показал точно изтрития
  // текст (редовете още не са записани). Затова 503 „опитай след малко“, не резервен HTML.
  it("archive.js: заета заключалка → 503 с Retry-After, без генериране извън заключалката; друга грешка — лог и next", () => {
    const src = code("routes/archive.js");
    const c = src.match(/\} catch \(err\) \{\s*if \(!isTranscriptBusy\(err\)\)([\s\S]*?)\n      \}/);
    expect(c, "catch с isTranscriptBusy").not.toBeNull();
    expect(c[1]).toMatch(/throw err;/);
    expect(c[1]).toMatch(/Retry-After[\s\S]{0,200}?status\(503\)/);
    expect(c[1]).not.toMatch(/generateHtmlTranscript/);
  });

  it("bot.js при архивиране: само при изтекло чакане архивира БЕЗ транскрипт; друга грешка се хвърля", () => {
    const src = code("routes/bot.js");
    const route = src.slice(src.indexOf('router.post("/ticket/:ticketId/delete"'), src.indexOf('router.post("/ticket/:ticketId/transcript"'));
    const c = route.match(/\} catch \(err\) \{\s*if \(!isLockTimeout\(err\)\) throw err;([\s\S]*?)\n    \}/);
    expect(c, "catch с isLockTimeout").not.toBeNull();
    expect(c[1]).toMatch(/data: \{ \.\.\.archived \}/);
    expect(route).toMatch(/const archived = \{\s*status: "ARCHIVED",/);
    expect(c[1]).not.toMatch(/generateHtmlTranscript|archiveHtml/);
  });

  it("bot.js при архивиране не записва обратно прочетения преди това транскрипт", () => {
    const src = code("routes/bot.js");
    const route = src.slice(src.indexOf('router.post("/ticket/:ticketId/delete"'), src.indexOf('router.post("/ticket/:ticketId/transcript"'));
    expect(route).not.toMatch(/^\s*archiveHtml,\s*$/m);
    // Само новогенериран, и то само в празен (финално ревю на 3.17.0, RB2): маркерът на метлата не се презаписва.
    expect(route).toMatch(/if \(generated\) \{\s*await tx\.ticket\.updateMany\(\{ where: \{ id: req\.params\.ticketId, archiveHtml: null \}, data: \{ archiveHtml: sealTranscript\(generated\) \} \}\);/);
  });

  it("възстановяването не е Serializable/RepeatableRead — снимката би се взела преди чакането", () => {
    expect(code("lib/transcriptRestore.js")).not.toMatch(/isolationLevel/);
  });
});
