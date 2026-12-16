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

const { lockTranscripts, withTranscriptLock, LOCK_WAIT_MS, TX_TIMEOUT_MS } = await import("../lib/transcriptLock.js");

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
  it("ticketClose.js: CLOSED се записва в същата заключена транзакция (всичко или нищо)", () => {
    const src = code("lib/ticketClose.js");
    const [a, b] = lockedBodies(src)[0];
    const body = src.slice(a, b);
    expect(body).toMatch(/status: "CLOSED"/);
    expect(src.slice(0, a)).not.toMatch(/status: "CLOSED"/);
    // Токенът — през транзакцията: глобален prisma на заключен от нея ред би чакал сам себе си.
    expect(body).toMatch(/ensureArchiveToken\([^)]*, tx\)/);
  });

  // Отговор, генериран извън заключалката по време на изтриване, би показал точно изтрития
  // текст (редовете още не са записани). Затова 503 „опитай след малко“, не резервен HTML.
  it("archive.js: провал на заключването → 503 с Retry-After, без генериране извън заключалката", () => {
    const src = code("routes/archive.js");
    expect(src).toMatch(/catch \{[\s\S]{0,400}?Retry-After[\s\S]{0,200}?status\(503\)/);
  });

  it("bot.js при архивиране не записва обратно прочетения преди това транскрипт", () => {
    const src = code("routes/bot.js");
    const route = src.slice(src.indexOf('router.post("/ticket/:ticketId/delete"'), src.indexOf('router.post("/ticket/:ticketId/transcript"'));
    expect(route).not.toMatch(/^\s*archiveHtml,\s*$/m);
    expect(route).toMatch(/\.\.\.\(generated && \{ archiveHtml: sealTranscript\(generated\) \}\)/);
  });

  it("възстановяването не е Serializable/RepeatableRead — снимката би се взела преди чакането", () => {
    expect(code("lib/transcriptRestore.js")).not.toMatch(/isolationLevel/);
  });
});
