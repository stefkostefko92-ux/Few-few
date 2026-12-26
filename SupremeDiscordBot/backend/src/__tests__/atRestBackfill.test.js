// backend/src/__tests__/atRestBackfill.test.js
// К2.7 (docs/AGENCY_REMOVAL_SPEC.md, 3.18.0): догонване на старите редове — `lib/atRestBackfill.js`.
//
// Писано ПЪРВО: модулът още не съществува. Всеки тест го внася сам (`await import`), така че липсата му
// чупи теста поотделно. Базата е в паметта (малък Prisma двойник с условни `updateMany`, курсор по `id` и
// поведението на `@updatedAt`), за да се види КАКВО остава в редовете, а не само кои извиквания са станали:
//  * запечатва легаслните редове (TicketMessage.content/originalContent/attachments, Application.answers/
//    reviewNote, Ticket.feedbackComment/closeReason), не пипа вече запечатаните, празните и маркера ERASED;
//  * запис с `where { id, <колона>: <старата стойност> }` — паралелна редакция не се губи;
//  * `updatedAt` на Ticket и Application остава непроменен (иначе „кога е решена кандидатурата“ лъже);
//  * брои sealed/skipped/errors, не пише текст в лога; втори пуск запечатва 0;
//  * върви като нощна задача `'30 4 * * *'` и като скрипт, но НЕ е стъпка при старта.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
process.env.ENCRYPTION_KEY = KEY;

// Ако модулът внася общия prisma клиент, да не се докосва истинска база.
vi.mock("../lib/prisma.js", () => ({ prisma: new Proxy({}, { get() { throw new Error("backfill посегна към глобалния prisma клиент вместо подадения"); } }) }));

const SEALED = /^enc1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i;
const HEX_LOOKALIKE = "0123456789abcdef01234567:0123456789abcdef0123456789abcdef:deadbeef00";
const ERASED_ANSWERS = { "[erased]": true };
const SECRET = "ТАЙНА-СЪДЪРЖАНИЕ-77";

const backfill = () => import("../lib/atRestBackfill.js");
const text = () => import("../lib/textAtRest.js");
const D = (n) => new Date(Date.UTC(2026, 0, n));

// ─── Prisma двойник ──────────────────────────────────────────────────────────
const SEALED_COLS = ["content", "originalContent", "attachments", "answers", "reviewNote", "feedbackComment", "closeReason"];
const FILTER_OPS = new Set(["equals", "not", "in", "notIn", "gt", "gte", "lt", "lte", "startsWith", "endsWith", "contains", "mode", "isEmpty"]);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function fieldMatch(v, cond) {
  if (cond === null) return v === null || v === undefined;
  if (cond instanceof Date || Array.isArray(cond) || typeof cond !== "object") return eq(v, cond);
  const keys = Object.keys(cond);
  if (keys.some((k) => ["path", "string_starts_with", "string_contains", "array_contains"].includes(k))) {
    throw new Error(`двойникът не поддържа Json филтър ${keys.join(",")} — сканирай в JS`);
  }
  if (!keys.every((k) => FILTER_OPS.has(k))) return eq(v, cond); // Json стойност като обект
  // SQL семантика: сравнение с NULL не е „истина“ (и под NOT също) — редът отпада.
  if ((v === null || v === undefined) && keys.some((k) => ["startsWith", "endsWith", "contains"].includes(k))) return false;
  const ci = cond.mode === "insensitive";
  const low = (s) => (ci && typeof s === "string" ? s.toLowerCase() : s);
  return keys.every((k) => {
    const c = cond[k];
    switch (k) {
      case "isEmpty": return Array.isArray(v) && (v.length === 0) === c;
      case "equals": return eq(v, c);
      // `col NOT LIKE …` / `col <> …` при NULL дава NULL → редът отпада (сверено с Prisma 5.22 SQL).
      case "not": return c === null ? v !== null && v !== undefined : (v === null || v === undefined ? false : !fieldMatch(v, c));
      case "in": return c.some((x) => eq(x, v));
      case "notIn": return !c.some((x) => eq(x, v));
      case "gt": return v > c;
      case "gte": return v >= c;
      case "lt": return v < c;
      case "lte": return v <= c;
      case "startsWith": return typeof v === "string" && low(v).startsWith(low(c));
      case "endsWith": return typeof v === "string" && v.endsWith(c);
      case "contains": return typeof v === "string" && v.includes(c);
      default: return true;
    }
  });
}
function matches(row, where) {
  if (!where) return true;
  return Object.entries(where).every(([k, cond]) => {
    if (k === "AND") return [].concat(cond).every((c) => matches(row, c));
    if (k === "OR") return cond.some((c) => matches(row, c));
    if (k === "NOT") return ![].concat(cond).some((c) => matches(row, c));
    return fieldMatch(row[k], cond);
  });
}

function makeDb({ messages = [], applications = [], tickets = [], webhooks = [] } = {}) {
  const tables = { ticketMessage: messages, application: applications, ticket: tickets, webhook: webhooks };
  const db = { tables, writes: [], finds: [], rawCalls: 0, beforeWrite: null, failWrite: null, afterFind: null, now: D(30) };
  const model = (name) => ({
    findMany: vi.fn(async (args = {}) => {
      db.finds.push({ model: name, args });
      let rows = tables[name].filter((r) => matches(r, args.where)).sort((a, b) => (a.id < b.id ? -1 : 1));
      // Курсорът на Prisma (`cursor` + `skip`): изтрит курсорен ред → празна страница (подзаявката дава NULL).
      if (args.cursor) {
        const at = rows.findIndex((r) => r.id === args.cursor.id);
        rows = at < 0 ? [] : rows.slice(at + (args.skip || 0));
      }
      if (args.take !== undefined) rows = rows.slice(0, args.take);
      const out = rows.map((r) => structuredClone(r));
      db.finds[db.finds.length - 1].returned = out.map((r) => r.id);
      if (db.afterFind) db.afterFind(name, out, tables);
      return out;
    }),
    updateMany: vi.fn(async ({ where, data }) => {
      db.writes.push({ model: name, where, data });
      if (db.beforeWrite) db.beforeWrite(name, where, tables);
      if (db.failWrite) db.failWrite(name, where);
      const hit = tables[name].filter((r) => matches(r, where));
      for (const r of hit) {
        Object.assign(r, structuredClone(data));
        // @updatedAt: Prisma сам го вдига, освен ако не е подаден изрично.
        if ("updatedAt" in r && !("updatedAt" in data)) r.updatedAt = db.now;
      }
      return { count: hit.length };
    }),
    update: vi.fn(async ({ where, data }) => {
      db.writes.push({ model: name, where, data, unconditional: true });
      const r = tables[name].find((x) => x.id === where.id);
      if (!r) throw new Error("няма такъв ред");
      Object.assign(r, structuredClone(data));
      if ("updatedAt" in r && !("updatedAt" in data)) r.updatedAt = db.now;
      return structuredClone(r);
    }),
    count: vi.fn(async (args = {}) => tables[name].filter((r) => matches(r, args.where)).length),
  });
  db.prisma = {
    ticketMessage: model("ticketMessage"), application: model("application"), ticket: model("ticket"), webhook: model("webhook"),
    $transaction: vi.fn(async (fn) => (typeof fn === "function" ? fn(db.prisma) : Promise.all(fn))),
    $queryRaw: vi.fn(async () => { db.rawCalls++; return []; }),
    $executeRaw: vi.fn(async () => { db.rawCalls++; return 0; }),
  };
  return db;
}

async function legacyDb() {
  const { sealText, sealAnswers } = await text();
  return makeDb({
    messages: [
      { id: "m1", content: "първо съобщение", originalContent: null, attachments: [] },
      { id: "m2", content: "второ-ново", originalContent: "второ-старо", attachments: ["https://cdn.discordapp.com/a/файл.png"] },
      { id: "m3", content: sealText("вече запечатано"), originalContent: null, attachments: [] },
      { id: "m4", content: "", originalContent: null, attachments: [] },
      { id: "m5", content: HEX_LOOKALIKE, originalContent: null, attachments: [] },
      { id: "m6", content: sealText("запечатано"), originalContent: "оригиналът още е открит", attachments: [] },
    ],
    applications: [
      { id: "a1", answers: { q1: "да" }, reviewNote: null, status: "PENDING", updatedAt: D(3) },
      { id: "a2", answers: { q1: "не" }, reviewNote: "добър кандидат", status: "APPROVED", updatedAt: D(4) },
      { id: "a3", answers: sealAnswers({ q1: "вече" }), reviewNote: null, status: "PENDING", updatedAt: D(5) },
      { id: "a4", answers: { ...ERASED_ANSWERS }, reviewNote: null, status: "DENIED", updatedAt: D(6) },
    ],
    tickets: [
      { id: "t1", feedbackComment: "Благодаря!", closeReason: null, status: "CLOSED", updatedAt: D(7) },
      { id: "t2", feedbackComment: null, closeReason: "решено", status: "CLOSED", updatedAt: D(8) },
      { id: "t3", feedbackComment: sealText("вече"), closeReason: sealText("вече"), status: "CLOSED", updatedAt: D(9) },
      { id: "t4", feedbackComment: null, closeReason: null, status: "OPEN", updatedAt: D(10) },
    ],
  });
}

/** „Пуска се, докато не върне 0“ (К2.7): сумира пусканията до първия, който не запечатва нищо. */
async function drain(db, batch = 500) {
  const { runAtRestBackfill } = await backfill();
  const total = { sealed: 0, skipped: 0, errors: 0, runs: 0 };
  for (let i = 0; i < 20; i++) {
    const r = await runAtRestBackfill({ prisma: db.prisma, batch });
    total.runs++;
    total.sealed += r.sealed;
    total.skipped += r.skipped;
    total.errors += r.errors;
    if (r.sealed === 0) return total;
  }
  throw new Error("запечатването не се стабилизира за 20 пуска");
}

async function expectSealedAs(value, plain) {
  const { openText } = await text();
  expect(value).toMatch(SEALED);
  expect(openText(value)).toBe(plain);
}

beforeEach(() => { process.env.ENCRYPTION_KEY = KEY; });
afterEach(() => { process.env.ENCRYPTION_KEY = KEY; vi.restoreAllMocks(); });

// ─── Какво запечатва и какво не ───────────────────────────────────────────────
describe("К2.7 запечатване на старите редове", () => {
  it("TicketMessage: content, originalContent и всеки елемент на attachments стават `enc1:`; текстът се отваря същият", async () => {
    const db = await legacyDb();
    const r = await drain(db);
    expect(r.errors).toBe(0);
    const row = (id) => db.tables.ticketMessage.find((m) => m.id === id);
    await expectSealedAs(row("m1").content, "първо съобщение");
    await expectSealedAs(row("m2").content, "второ-ново");
    await expectSealedAs(row("m2").originalContent, "второ-старо");
    await expectSealedAs(row("m2").attachments[0], "https://cdn.discordapp.com/a/файл.png");
    expect(row("m1").originalContent).toBeNull();
    expect(row("m1").attachments).toEqual([]);
    // Само originalContent е бил открит — content не се пипа второ нататък.
    await expectSealedAs(row("m6").originalContent, "оригиналът още е открит");
  });

  it("открит текст, който прилича на шифротекст на crypto.js, също се запечатва и се отваря непроменен", async () => {
    const db = await legacyDb();
    await drain(db);
    await expectSealedAs(db.tables.ticketMessage.find((m) => m.id === "m5").content, HEX_LOOKALIKE);
  });

  it("вече запечатаният content остава байт за байт същият (не се запечатва втори път)", async () => {
    const db = await legacyDb();
    const before = db.tables.ticketMessage.find((m) => m.id === "m3").content;
    const before6 = db.tables.ticketMessage.find((m) => m.id === "m6").content;
    await drain(db);
    expect(db.tables.ticketMessage.find((m) => m.id === "m3").content).toBe(before);
    expect(db.tables.ticketMessage.find((m) => m.id === "m6").content).toBe(before6);
  });

  it("празният content остава \"\" (NOT NULL колона)", async () => {
    const db = await legacyDb();
    await drain(db);
    expect(db.tables.ticketMessage.find((m) => m.id === "m4").content).toBe("");
  });

  it("Application: answers става `enc1:` низ (отваря се до оригиналния обект), reviewNote се запечатва", async () => {
    const db = await legacyDb();
    await drain(db);
    const { openAnswers } = await text();
    const row = (id) => db.tables.application.find((a) => a.id === id);
    expect(typeof row("a1").answers).toBe("string");
    expect(row("a1").answers).toMatch(SEALED);
    expect(openAnswers(row("a1").answers)).toEqual({ q1: "да" });
    expect(openAnswers(row("a2").answers)).toEqual({ q1: "не" });
    await expectSealedAs(row("a2").reviewNote, "добър кандидат");
    expect(row("a1").reviewNote).toBeNull();
  });

  it("маркерът ERASED в answers не се пипа", async () => {
    const db = await legacyDb();
    await drain(db);
    expect(db.tables.application.find((a) => a.id === "a4").answers).toEqual(ERASED_ANSWERS);
  });

  it("вече запечатаните answers остават същият низ", async () => {
    const db = await legacyDb();
    const before = db.tables.application.find((a) => a.id === "a3").answers;
    await drain(db);
    expect(db.tables.application.find((a) => a.id === "a3").answers).toBe(before);
  });

  it("Ticket: feedbackComment и closeReason се запечатват; null и вече запечатените остават", async () => {
    const db = await legacyDb();
    const sealedBefore = { ...db.tables.ticket.find((t) => t.id === "t3") };
    await drain(db);
    const row = (id) => db.tables.ticket.find((t) => t.id === id);
    await expectSealedAs(row("t1").feedbackComment, "Благодаря!");
    expect(row("t1").closeReason).toBeNull();
    await expectSealedAs(row("t2").closeReason, "решено");
    expect(row("t2").feedbackComment).toBeNull();
    expect(row("t3").feedbackComment).toBe(sealedBefore.feedbackComment);
    expect(row("t3").closeReason).toBe(sealedBefore.closeReason);
    expect(row("t4")).toMatchObject({ feedbackComment: null, closeReason: null });
  });

  it("не посяга на ред, който няма какво да се запечата: нула записи", async () => {
    const { sealText, sealAnswers } = await text();
    const db = makeDb({
      messages: [{ id: "m1", content: sealText("запечатано"), originalContent: null, attachments: [] }, { id: "m2", content: "", originalContent: null, attachments: [] }],
      applications: [{ id: "a1", answers: sealAnswers({ q: "x" }), reviewNote: null, updatedAt: D(1) }, { id: "a2", answers: { ...ERASED_ANSWERS }, reviewNote: null, updatedAt: D(1) }],
      tickets: [{ id: "t1", feedbackComment: null, closeReason: null, updatedAt: D(1) }, { id: "t2", feedbackComment: sealText("x"), closeReason: sealText("y"), updatedAt: D(1) }],
    });
    const { runAtRestBackfill } = await backfill();
    const r = await runAtRestBackfill({ prisma: db.prisma });
    expect(r).toMatchObject({ sealed: 0, errors: 0 });
    expect(db.writes).toEqual([]);
  });
});

// ─── Броячи, пакети, курсор ───────────────────────────────────────────────────
describe("К2.7 броячи и обхождане", () => {
  it("връща { sealed, skipped, errors } като числа; sealed е броят запечатани редове", async () => {
    const db = makeDb({
      messages: [{ id: "m1", content: "а", originalContent: null, attachments: [] }, { id: "m2", content: "б", originalContent: null, attachments: [] }],
      applications: [{ id: "a1", answers: { q: "в" }, reviewNote: null, updatedAt: D(1) }],
      tickets: [{ id: "t1", feedbackComment: "г", closeReason: null, updatedAt: D(1) }, { id: "t2", feedbackComment: null, closeReason: null, updatedAt: D(1) }],
    });
    const { runAtRestBackfill } = await backfill();
    const r = await runAtRestBackfill({ prisma: db.prisma }); // batch по подразбиране 500
    expect(r).toMatchObject({ sealed: 4, errors: 0 });
    expect(typeof r.skipped).toBe("number");
  });

  it("втори пуск запечатва 0 и не пише нищо", async () => {
    const db = await legacyDb();
    await drain(db);
    const writesAfterFirst = db.writes.length;
    const { runAtRestBackfill } = await backfill();
    const again = await runAtRestBackfill({ prisma: db.prisma });
    expect(again.sealed).toBe(0);
    expect(again.errors).toBe(0);
    expect(db.writes.length).toBe(writesAfterFirst);
  });

  it("пакетите са по `batch`, подредени по id, и всички редове се догонват при малък пакет", async () => {
    const messages = Array.from({ length: 7 }, (_, i) => ({ id: `m${i + 1}`, content: `съобщение ${i + 1}`, originalContent: null, attachments: [] }));
    const db = makeDb({ messages });
    const r = await drain(db, 2);
    expect(r.errors).toBe(0);
    for (const m of db.tables.ticketMessage) await expectSealedAs(m.content, `съобщение ${m.id.slice(1)}`);
    const finds = db.finds.filter((f) => f.model === "ticketMessage");
    expect(finds.length).toBeGreaterThan(1);
    for (const f of finds) {
      expect(f.args.take, "пакетът е batch").toBe(2);
      const order = [].concat(f.args.orderBy || []);
      expect(order.some((o) => o && o.id === "asc"), "курсор по id").toBe(true);
    }
  });

  it("не се стига до сурови заявки: нито $queryRaw, нито $executeRaw", async () => {
    const db = await legacyDb();
    await drain(db);
    expect(db.rawCalls).toBe(0);
  });
});

// ─── Паралелна редакция и updatedAt ───────────────────────────────────────────
describe("К2.7 условен запис", () => {
  it("всеки запис носи `where { id, <колона>: <старата стойност> }` за всяка записвана колона", async () => {
    const db = await legacyDb();
    await drain(db);
    const written = db.writes.filter((w) => Object.keys(w.data).some((k) => SEALED_COLS.includes(k)));
    expect(written.length).toBeGreaterThan(0);
    for (const w of written) {
      expect(w.unconditional, "update() без условие губи паралелна редакция").toBeUndefined();
      expect(w.where.id).toBeTruthy();
      for (const col of Object.keys(w.data).filter((k) => SEALED_COLS.includes(k))) {
        expect(w.where, `${w.model}.${col}`).toHaveProperty(col);
      }
    }
  });

  it("редакция между четенето и записа не се губи: записът не минава (count 0), без грешка, следващият пуск я догонва", async () => {
    const db = await legacyDb();
    let injected = false;
    db.beforeWrite = (model, where, tables) => {
      if (!injected && model === "ticketMessage" && where.id === "m1") {
        injected = true;
        tables.ticketMessage.find((m) => m.id === "m1").content = "паралелна редакция";
      }
    };
    const { runAtRestBackfill } = await backfill();
    const first = await runAtRestBackfill({ prisma: db.prisma });
    expect(injected).toBe(true);
    expect(first.errors).toBe(0);
    const { openText } = await text();
    const m1 = () => db.tables.ticketMessage.find((m) => m.id === "m1");
    // Старата версия не е презаписала редакцията — открита или (ако пакетът е повторен) запечатана НОВА.
    expect(openText(m1().content)).toBe("паралелна редакция");
    await drain(db);
    await expectSealedAs(m1().content, "паралелна редакция");
  });

  it("updatedAt на Ticket и Application остава непроменен", async () => {
    const db = await legacyDb();
    const before = Object.fromEntries([...db.tables.application, ...db.tables.ticket].map((r) => [r.id, r.updatedAt.getTime()]));
    await drain(db);
    for (const r of [...db.tables.application, ...db.tables.ticket]) expect(r.updatedAt.getTime(), r.id).toBe(before[r.id]);
    // Не е празна проба: записани са и кандидатури, и тикети.
    expect(db.writes.some((w) => w.model === "application")).toBe(true);
    expect(db.writes.some((w) => w.model === "ticket")).toBe(true);
  });
});

// ─── Грешки и лог ─────────────────────────────────────────────────────────────
describe("К2.7 грешки и лог", () => {
  it("провал на запис за един ред се брои в errors; останалите се запечатват; нищо не се хвърля", async () => {
    const db = await legacyDb();
    db.failWrite = (model, where) => { if (model === "ticketMessage" && where.id === "m2") throw new Error("връзката падна"); };
    const { runAtRestBackfill } = await backfill();
    const r = await runAtRestBackfill({ prisma: db.prisma });
    expect(r.errors).toBeGreaterThanOrEqual(1);
    expect(r.sealed).toBeGreaterThanOrEqual(1);
    await expectSealedAs(db.tables.ticketMessage.find((m) => m.id === "m1").content, "първо съобщение");
    expect(db.tables.ticketMessage.find((m) => m.id === "m2").content).toBe("второ-ново"); // не е повреден
  });

  it("липсващ ENCRYPTION_KEY: редовете не се пипат (нищо не се записва в открит вид), errors > 0, sealed 0", async () => {
    const db = await legacyDb();
    const snapshot = JSON.stringify(db.tables);
    delete process.env.ENCRYPTION_KEY;
    const { runAtRestBackfill } = await backfill();
    const r = await runAtRestBackfill({ prisma: db.prisma });
    expect(r.sealed).toBe(0);
    expect(r.errors).toBeGreaterThan(0);
    expect(JSON.stringify(db.tables)).toBe(snapshot);
  });

  it("не пише текст в лога — нито при успех, нито в текста на грешката от базата", async () => {
    const spies = ["log", "info", "warn", "error", "debug"].map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const db = makeDb({
      messages: [
        { id: "m1", content: `${SECRET} съобщение`, originalContent: `${SECRET} стара версия`, attachments: [`https://cdn.discordapp.com/${SECRET}.png`] },
        { id: "m2", content: `${SECRET} друго`, originalContent: null, attachments: [] },
      ],
      applications: [{ id: "a1", answers: { q: `${SECRET} отговор` }, reviewNote: `${SECRET} бележка`, updatedAt: D(1) }],
      tickets: [{ id: "t1", feedbackComment: `${SECRET} коментар`, closeReason: `${SECRET} причина`, updatedAt: D(1) }],
    });
    db.failWrite = (model, where) => { if (model === "ticketMessage" && where.id === "m2") throw new Error(`Invalid data: ${SECRET} друго`); };
    const { runAtRestBackfill } = await backfill();
    const r = await runAtRestBackfill({ prisma: db.prisma });
    expect(r.errors).toBeGreaterThanOrEqual(1);
    const logged = spies.flatMap((s) => s.mock.calls).map((c) => c.map((x) => (x instanceof Error ? `${x.message}\n${x.stack}` : typeof x === "string" ? x : JSON.stringify(x))).join(" ")).join("\n");
    expect(logged).not.toContain(SECRET);
    expect(logged).not.toContain("enc1:");
  });

  it("вносът на модула няма страничен ефект: нула заявки към базата", async () => {
    const db = makeDb();
    await backfill();
    expect(db.prisma.ticketMessage.findMany).not.toHaveBeenCalled();
    expect(db.prisma.ticket.updateMany).not.toHaveBeenCalled();
  });
});

// ─── 3.18.0 поправки: KB3 (keyset), LG8 (Webhook.url), VP6 (чете само незапечатаното) ────────────
describe("KB3 — изтрит курсорен ред между пакетите не спира обхождането", () => {
  it("редът на курсора изчезва след първия пакет → останалите пак се запечатват в същия пуск", async () => {
    const messages = Array.from({ length: 5 }, (_, i) => ({ id: `m${i + 1}`, content: `съобщение ${i + 1}`, originalContent: null, attachments: [] }));
    const db = makeDb({ messages });
    let fired = false;
    // Паралелна чистка (archive-cleanup, gdpr-retention) трие последния ред от прочетения пакет.
    db.afterFind = (name, rows, tables) => {
      if (fired || name !== "ticketMessage" || rows.length < 2) return;
      fired = true;
      const lastId = rows[rows.length - 1].id;
      tables.ticketMessage.splice(tables.ticketMessage.findIndex((r) => r.id === lastId), 1);
    };
    const { runAtRestBackfill } = await backfill();
    const r = await runAtRestBackfill({ prisma: db.prisma, batch: 2 });
    expect(fired).toBe(true);
    expect(r.errors).toBe(0);
    for (const id of ["m3", "m4", "m5"]) {
      await expectSealedAs(db.tables.ticketMessage.find((m) => m.id === id).content, `съобщение ${id.slice(1)}`);
    }
  });

  it("страниците са keyset (`id > последния`), без `cursor`/`skip`", async () => {
    const messages = Array.from({ length: 3 }, (_, i) => ({ id: `m${i + 1}`, content: `с ${i + 1}`, originalContent: null, attachments: [] }));
    const db = makeDb({ messages });
    const { runAtRestBackfill } = await backfill();
    await runAtRestBackfill({ prisma: db.prisma, batch: 2 });
    for (const f of db.finds) {
      expect(f.args.cursor, `${f.model}: cursor`).toBeUndefined();
      expect(f.args.skip, `${f.model}: skip`).toBeUndefined();
    }
    expect(JSON.stringify(db.finds.filter((f) => f.model === "ticketMessage")[1]?.args.where)).toContain('"gt":"m2"');
  });
});

describe("LG8 — заварените адреси на уебкуки се шифроват със същия помощник като routes/webhooks.js", () => {
  const CIPHER = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i;
  const URL_A = "https://discord.com/api/webhooks/123456789012345678/тайният-токен";

  it("открит адрес → шифротекст на crypto.encrypt, който decryptSafe връща до същия адрес; updatedAt се пази", async () => {
    const { decryptSafe } = await import("../lib/crypto.js");
    const db = makeDb({ webhooks: [{ id: "w1", url: URL_A, updatedAt: D(2) }, { id: "w2", url: "HTTPS://example.org/hook", updatedAt: D(3) }] });
    const r = await drain(db);
    expect(r.errors).toBe(0);
    const w = (id) => db.tables.webhook.find((x) => x.id === id);
    expect(w("w1").url).toMatch(CIPHER);
    expect(w("w1").url).not.toContain("discord.com");
    expect(decryptSafe(w("w1").url)).toBe(URL_A);
    expect(decryptSafe(w("w2").url)).toBe("HTTPS://example.org/hook");
    expect(w("w1").updatedAt).toEqual(D(2));
  });

  it("условен запис по старата стойност: `where { id, url: <открития адрес> }`", async () => {
    const db = makeDb({ webhooks: [{ id: "w1", url: URL_A, updatedAt: D(2) }] });
    const { runAtRestBackfill } = await backfill();
    await runAtRestBackfill({ prisma: db.prisma });
    const writes = db.writes.filter((x) => x.model === "webhook");
    expect(writes).toHaveLength(1);
    expect(writes[0].where).toMatchObject({ id: "w1", url: URL_A });
  });

  it("вече шифрован адрес не се пипа (байт за байт) и втори пуск не пише нищо", async () => {
    const { encrypt } = await import("../lib/crypto.js");
    const sealed = encrypt(URL_A);
    const db = makeDb({ webhooks: [{ id: "w1", url: sealed, updatedAt: D(2) }, { id: "w2", url: URL_A, updatedAt: D(2) }] });
    await drain(db);
    expect(db.tables.webhook.find((x) => x.id === "w1").url).toBe(sealed);
    const before = db.writes.length;
    const { runAtRestBackfill } = await backfill();
    expect(await runAtRestBackfill({ prisma: db.prisma })).toMatchObject({ sealed: 0, errors: 0 });
    expect(db.writes.length).toBe(before);
  });

  it("липсващ ENCRYPTION_KEY → адресът остава, errors > 0", async () => {
    const db = makeDb({ webhooks: [{ id: "w1", url: URL_A, updatedAt: D(2) }] });
    delete process.env.ENCRYPTION_KEY;
    const { runAtRestBackfill } = await backfill();
    const r = await runAtRestBackfill({ prisma: db.prisma });
    expect(r.errors).toBeGreaterThan(0);
    expect(db.tables.webhook[0].url).toBe(URL_A);
  });
});

describe("VP6 — нощният пуск чете само незапечатаното", () => {
  const returned = (db, model) => db.finds.filter((f) => f.model === model).flatMap((f) => f.returned || []);

  it("след догонването: Ticket и Webhook не връщат нито един ред; TicketMessage — само редове с прикачени файлове", async () => {
    const db = await legacyDb();
    db.tables.webhook.push({ id: "w1", url: "https://example.org/h", updatedAt: D(1) });
    await drain(db);
    db.finds.length = 0;
    const { runAtRestBackfill } = await backfill();
    await runAtRestBackfill({ prisma: db.prisma });
    expect(returned(db, "ticket"), "запечатани/празни тикети пак се четат").toEqual([]);
    expect(returned(db, "webhook"), "шифровани уебкуки пак се четат").toEqual([]);
    // attachments е String[]: Prisma няма филтър „елемент, който не започва с enc1:“ → четем
    // редовете с непразен списък (подмножество), а не цялата таблица.
    expect(returned(db, "ticketMessage")).toEqual(["m2"]);
  });

  it("NULL и празен низ не се четат (няма какво да се запечата)", async () => {
    const db = makeDb({
      messages: [{ id: "m1", content: "", originalContent: null, attachments: [] }],
      tickets: [{ id: "t1", feedbackComment: null, closeReason: null, updatedAt: D(1) }, { id: "t2", feedbackComment: "", closeReason: null, updatedAt: D(1) }],
    });
    const { runAtRestBackfill } = await backfill();
    await runAtRestBackfill({ prisma: db.prisma });
    expect(returned(db, "ticketMessage")).toEqual([]);
    expect(returned(db, "ticket")).toEqual([]);
  });

  it("частично запечатан ред (content да, originalContent не) пак се чете и догонва", async () => {
    const { sealText } = await text();
    const db = makeDb({ messages: [{ id: "m1", content: sealText("x"), originalContent: "открит", attachments: [] }] });
    await drain(db);
    await expectSealedAs(db.tables.ticketMessage[0].originalContent, "открит");
  });
});

// ─── Къде се пуска ────────────────────────────────────────────────────────────
describe("К2.7 къде върви: нощна задача и скрипт, НЕ при старта", () => {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const read = (p) => readFileSync(join(ROOT, p), "utf8");
  // Коментарите и YAML/шел маркерите се махат, после се мачва съдържанието.
  const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

  it("scheduler.js: точно една задача на '30 4 * * *', през job() и jobHeartbeat, с runAtRestBackfill и TZ", () => {
    const code = stripJs(read("src/services/scheduler.js"));
    const hits = [...code.matchAll(/cron\.schedule\(\s*"30 4 \* \* \*"/g)];
    expect(hits.length, "нощната задача '30 4 * * *'").toBe(1);
    const from = hits[0].index;
    const next = code.indexOf("cron.schedule(", from + 10);
    const body = code.slice(from, next < 0 ? undefined : next);
    expect(body).toMatch(/job\(\s*"[a-z-]+"/);
    expect(body).toContain("runAtRestBackfill");
    expect(body).toContain("jobHeartbeat(");
    expect(body).toMatch(/\}\),\s*TZ\)/);
    expect(code).toContain("atRestBackfill.js");
  });

  it("не е стъпка при старта: нито index.js, нито docker-entrypoint.sh го викат", () => {
    for (const p of ["src/index.js", "docker-entrypoint.sh"]) {
      const code = p.endsWith(".sh")
        ? read(p).split("\n").filter((l) => !l.trim().startsWith("#")).join("\n")
        : stripJs(read(p));
      expect(code, p).not.toMatch(/atRestBackfill|runAtRestBackfill|sealAtRest/);
    }
  });

  it("има скрипт за ръчно пускане, който вика runAtRestBackfill само при пряко изпълнение", () => {
    const dirs = ["scripts", "src/scripts"].map((d) => join(ROOT, d)).filter((d) => existsSync(d));
    const candidates = dirs.flatMap((d) => readdirSync(d).filter((n) => /\.(m?js)$/.test(n)).map((n) => join(d, n)));
    const script = candidates.find((p) => readFileSync(p, "utf8").includes("runAtRestBackfill"));
    expect(script, "скрипт в backend/scripts или backend/src/scripts, който вика runAtRestBackfill").toBeTruthy();
    const code = stripJs(readFileSync(script, "utf8"));
    expect(code).toContain("import.meta.url");
    expect(code).toMatch(/process\.exitCode\s*=/);
  });
});
