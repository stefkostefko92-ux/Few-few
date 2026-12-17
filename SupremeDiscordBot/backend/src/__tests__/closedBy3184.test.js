// backend/src/__tests__/closedBy3184.test.js
// 3.18.4 — „в транскриптите да пише и кой е затворил тикета“ (собственикът, 17.12.2026).
//
// Критерии за приемане (писани ПРЕДИ кода):
//  З1. HTML транскриптът показва карта „Closed by“ с името на затворилия. Без известен затворил
//      (автоматично затваряне, стари тикети отпреди v69) картата НЕ се показва — старите тикети
//      не могат да се различат от автоматичните, затова не пишем „автоматично“ на сляпо.
//  З2. Затварянето пази КОЙ е затворил: `tickets.closedById` (v69, FK към users, ON DELETE SET NULL).
//      Ред в `users` се осигурява в СЪЩАТА транзакция (ensureUserStub), с името от Discord, ако е
//      подадено. Заместващо име (= самото ID) се обновява с истинското; истинско или анонимизирано
//      име НЕ се презаписва. Невалидно ID (не Discord snowflake) не се записва.
//  З3. Ботът подава името на затварящия (`closedByName`) към POST /api/bot/ticket/:id/close.
//  З4. Всеки път, който генерира транскрипт, зарежда `closedBy` — иначе регенериран транскрипт
//      губи реда.
//  З5. Изтриване по искане (DSR) регенерира и транскриптите, които човекът е ЗАТВОРИЛ — името
//      му иначе остава в стария HTML.
//  З6. Миграция v69 — адитивна, последна.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
process.env.API_SECRET = "test-bot-secret";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../lib/premium.js", async (orig) => ({
  ...(await orig()),
  getServerTier: vi.fn(async () => ({ plan: "premium", isPremium: true })),
  requirePremium: () => (_req, _res, next) => next(),
}));
vi.mock("../middleware/auth.js", () => ({
  requireBotSecret: (_req, _res, next) => next(),
  requireAuth: (_req, _res, next) => next(),
  loadUser: (req, _res, next) => { req.user = { id: "staff1", username: "staff", globalRole: "USER" }; next(); },
  requireServerAdmin: (_req, _res, next) => next(),
}));
vi.mock("../lib/redisClient.js", () => ({ getRedis: () => null }));
vi.mock("../services/botNotifier.js", () => ({
  notifyBot: vi.fn(() => Promise.resolve(null)),
  notifyBotVerbose: vi.fn(() => Promise.resolve({ ok: true })),
  dmUser: vi.fn(),
  sendTicketReply: vi.fn(() => Promise.resolve({ ok: true })),
  reconcileWhitelabel: vi.fn(),
}));
vi.mock("../services/webhooks.js", async (orig) => ({ ...(await orig()), fireWebhooks: vi.fn(() => Promise.resolve()) }));
vi.mock("../services/roundRobin.js", () => ({ pickNextAssignee: vi.fn(async () => null) }));
const generateHtmlTranscript = vi.fn(() => "<html></html>");
vi.mock("../utils/archive.js", () => ({ generateHtmlTranscript: (...a) => generateHtmlTranscript(...a) }));
vi.mock("../lib/archiveToken.js", () => ({
  ensureArchiveToken: vi.fn(async () => "tok"),
  tokenizedArchiveUrl: (id, t) => `/archive/ticket/${id}?t=${t}`,
  archiveTokenMatches: () => true,
}));
vi.mock("../lib/auditLog.js", () => ({ writeAudit: vi.fn(async () => true) }));
vi.mock("../lib/game/xp.js", () => ({ awardTicketSlaXp: vi.fn(() => Promise.resolve()), grantXpOnce: vi.fn(() => Promise.resolve()), XP_REWARDS: {} }));
vi.mock("../lib/transcriptLock.js", () => ({
  withTranscriptLock: (fn) => fn(prismaMock),
  isLockTimeout: () => false,
}));

const SID = "222222222222222222";
const MOD = "333333333333333333";
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "..");
const code = (rel) => readFileSync(join(SRC, rel), "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

const row = (over = {}) => ({
  id: "t1", serverId: SID, number: 7, creatorId: "u1", assigneeId: null, formId: null, status: "CLOSED",
  closeReason: null, archiveToken: null, messages: [], panel: null,
  server: { archiveChannelId: null, name: "S" }, creator: null, assignee: null, closedBy: null, form: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  for (const m of [prismaMock.ticket.findUnique, prismaMock.ticket.findFirst, prismaMock.ticket.findMany,
    prismaMock.ticket.update, prismaMock.ticket.updateMany, prismaMock.user.upsert, prismaMock.user.updateMany]) m.mockReset();
  prismaMock.ticket.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.ticket.update.mockResolvedValue({});
  prismaMock.user.upsert.mockResolvedValue({});
  prismaMock.user.updateMany.mockResolvedValue({ count: 0 });
  prismaMock.ticket.findUnique.mockResolvedValue(row());
});

// ═══ З1 — HTML транскриптът ═══════════════════════════════════════════════════
describe("З1 — „Closed by“ в HTML транскрипта", () => {
  const real = async () => (await vi.importActual("../utils/archive.js")).generateHtmlTranscript;
  const base = {
    id: "t1", createdAt: new Date("2026-12-17T10:00:00Z"), closedAt: new Date("2026-12-17T11:00:00Z"),
    creator: { username: "member1" }, assignee: { username: "agent1" }, messages: [], application: null,
  };

  it("известен затворил → карта „Closed by“ с името му", async () => {
    const html = (await real())({ ...base, closedBy: { username: "mod_ivan" } });
    expect(html).toMatch(/<p class="label">Closed by<\/p>\s*<p>mod_ivan<\/p>/);
  });

  it("името се екранира (HTML от Discord име не се изпълнява)", async () => {
    const html = (await real())({ ...base, closedBy: { username: "<img src=x onerror=alert(1)>" } });
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("без известен затворил (автоматично или стар тикет) → няма карта „Closed by“", async () => {
    const gen = await real();
    expect(gen(base)).not.toContain("Closed by");
    expect(gen({ ...base, closedBy: null })).not.toContain("Closed by");
    expect(gen({ ...base, closedBy: { username: "" } })).not.toContain("Closed by");
  });
});

// ═══ З2 — затварянето пази кой е затворил ════════════════════════════════════
describe("З2 — closeTicketIfOpen записва closedById", () => {
  const close = async (opts) => (await import("../lib/ticketClose.js")).closeTicketIfOpen("t1", { serverId: SID, ...opts });

  it("closedById влиза в условния запис; редът в users се осигурява ПРЕДИ него, с името", async () => {
    await close({ closedById: MOD, closedByName: "mod_ivan" });
    expect(prismaMock.ticket.updateMany.mock.calls[0][0].data.closedById).toBe(MOD);
    expect(prismaMock.user.upsert).toHaveBeenCalledTimes(1);
    const up = prismaMock.user.upsert.mock.calls[0][0];
    expect(up.where).toEqual({ id: MOD });
    expect(up.create).toMatchObject({ id: MOD, username: "mod_ivan" });
    expect(up.update).toEqual({});
    expect(prismaMock.user.upsert.mock.invocationCallOrder[0])
      .toBeLessThan(prismaMock.ticket.updateMany.mock.invocationCallOrder[0]);
  });

  it("заместващото име (= ID) се сменя с истинското — само то, никога истинско или анонимизирано", async () => {
    await close({ closedById: MOD, closedByName: "mod_ivan" });
    expect(prismaMock.user.updateMany).toHaveBeenCalledWith({ where: { id: MOD, username: MOD }, data: { username: "mod_ivan" } });
  });

  it("без име: ред със заместващо име, без обновяване", async () => {
    await close({ closedById: MOD });
    expect(prismaMock.user.upsert.mock.calls[0][0].create.username).toBe(MOD);
    expect(prismaMock.user.updateMany).not.toHaveBeenCalled();
  });

  it("името се чисти: празно/интервали → без име; управляващи символи махнати; таван 64", async () => {
    await close({ closedById: MOD, closedByName: "   " });
    expect(prismaMock.user.upsert.mock.calls[0][0].create.username).toBe(MOD);
    vi.clearAllMocks();
    await close({ closedById: MOD, closedByName: `a\u0000b\u202Ec${"x".repeat(200)}` });
    const name = prismaMock.user.upsert.mock.calls[0][0].create.username;
    expect(name.startsWith("abc")).toBe(true);
    expect(name.length).toBeLessThanOrEqual(64);
    expect(name).not.toMatch(/[\u0000-\u001f\u007f\u202e]/);
  });

  it("автоматично затваряне (без closedById) → closedById null, без ред в users", async () => {
    await close({ inactiveBefore: new Date(), source: "inactivity" });
    expect(prismaMock.ticket.updateMany.mock.calls[0][0].data.closedById).toBeNull();
    expect(prismaMock.user.upsert).not.toHaveBeenCalled();
  });

  it("невалидно ID (не Discord snowflake) не се записва", async () => {
    for (const bad of ["staff1", "1".repeat(30), "12; DROP", 42]) {
      vi.clearAllMocks();
      await close({ closedById: bad, closedByName: "x" });
      expect(prismaMock.ticket.updateMany.mock.calls[0][0].data.closedById, String(bad)).toBeNull();
      expect(prismaMock.user.upsert).not.toHaveBeenCalled();
    }
  });

  it("тикетът за транскрипта се зарежда с closedBy", async () => {
    await close({ closedById: MOD, closedByName: "mod_ivan" });
    const inc = prismaMock.ticket.findUnique.mock.calls[0][0].include;
    expect(inc.closedBy).toBe(true);
  });

  it("загубил състезанието (вече затворен) → нищо не се записва в users", async () => {
    prismaMock.ticket.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.ticket.findFirst.mockResolvedValue({ status: "CLOSED" });
    const r = await close({ closedById: MOD, closedByName: "mod_ivan" });
    expect(r).toEqual({ ok: false, code: "ALREADY_CLOSED" });
    expect(prismaMock.user.updateMany).not.toHaveBeenCalled();
  });
});

// ═══ З3 — маршрутът на бота подава името ═════════════════════════════════════
describe("З3 — POST /api/bot/ticket/:id/close приема closedByName", () => {
  it("името стига до записа", async () => {
    const { default: router } = await import("../routes/bot.js");
    const app = express();
    app.use(express.json());
    app.use("/api/bot", router);
    app.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
    prismaMock.panel.findUnique.mockResolvedValue(null);
    const res = await request(app).post("/api/bot/ticket/t1/close").set("x-bot-secret", "test-bot-secret")
      .send({ closedById: MOD, closedByName: "mod_ivan", serverId: SID });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(prismaMock.user.upsert.mock.calls[0][0].create).toMatchObject({ id: MOD, username: "mod_ivan" });
    expect(prismaMock.ticket.updateMany.mock.calls[0][0].data.closedById).toBe(MOD);
  });
});

// ═══ З3б — повторното отваряне забравя кой е затворил (ревю на Кодаджията, 17.12.2026) ═══════
// Иначе транскрипт на отворен наново тикет (POST /ticket/:id/transcript) казваше „Closed by …“.
describe("З3б — reopen нулира closedById", () => {
  it("POST /api/bot/ticket/:id/reopen пише closedById: null заедно с closedAt: null", async () => {
    const { default: router } = await import("../routes/bot.js");
    const app = express();
    app.use(express.json());
    app.use("/api/bot", router);
    app.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
    prismaMock.ticket.findUnique.mockResolvedValue({ status: "CLOSED", serverId: SID });
    await request(app).post("/api/bot/ticket/t1/reopen").set("x-bot-secret", "test-bot-secret").send({ reopenerId: MOD });
    const reopen = prismaMock.ticket.updateMany.mock.calls.map((c) => c[0]).find((a) => a.data?.status === "OPEN");
    expect(reopen, "няма условния запис CLOSED → OPEN").toBeTruthy();
    expect(reopen.data).toMatchObject({ closedAt: null, closedById: null });
  });
});

// ═══ З4 — всеки път, който генерира транскрипт, зарежда closedBy ═════════════
describe("З4 — транскриптите зареждат closedBy навсякъде", () => {
  for (const rel of ["lib/ticketClose.js", "lib/transcriptRestore.js", "lib/dsr.js", "routes/archive.js", "routes/bot.js"]) {
    it(rel, () => {
      const src = code(rel);
      const assignee = (src.match(/assignee: true/g) || []).length;
      const closedBy = (src.match(/closedBy: true/g) || []).length;
      expect(assignee, `${rel}: няма include с assignee`).toBeGreaterThan(0);
      expect(closedBy, `${rel}: include за транскрипт без closedBy`).toBe(assignee);
    });
  }
});

// ═══ З5 — DSR ═════════════════════════════════════════════════════════════════
describe("З5 — изтриване по искане регенерира транскриптите, които човекът е затворил", () => {
  it("dsr.js търси и по closedById (само с транскрипт)", () => {
    expect(code("lib/dsr.js")).toMatch(/closedById: uid, archiveHtml: \{ not: null \}/);
  });
});

// ═══ З6 — миграция v69 и схема ═══════════════════════════════════════════════
describe("З6 — миграция v69 и схема", () => {
  const dir = join(SRC, "..", "prisma", "migrations");
  const v69 = readdirSync(dir).find((d) => /_v69_/.test(d));

  it("v69 съществува и е последната", () => {
    expect(v69, "няма миграция v69").toBeTruthy();
    const all = readdirSync(dir).filter((d) => /^\d{14}_/.test(d)).sort();
    expect(all.at(-1)).toBe(v69);
  });

  it("адитивна: колона, FK с ON DELETE SET NULL, индекс; без DROP/UPDATE", () => {
    const sql = readFileSync(join(dir, v69, "migration.sql"), "utf8").split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    expect(sql).toMatch(/ALTER TABLE "tickets" ADD COLUMN "closedById" TEXT;/);
    expect(sql).toMatch(/FOREIGN KEY \("closedById"\) REFERENCES "users"\("id"\) ON DELETE SET NULL/);
    expect(sql).toMatch(/CREATE INDEX "tickets_closedById_idx" ON "tickets"\("closedById"\)/);
    // Без трият/пренаписващи изрази (`ON UPDATE CASCADE` на FK е позволено — не пипа данни).
    expect(sql).not.toMatch(/\bDROP\b|^\s*UPDATE\b|^\s*DELETE\b/m);
  });

  it("schema.prisma: closedById + релация TicketCloser (SetNull) + индекс + обратна релация", () => {
    const schema = readFileSync(join(SRC, "..", "prisma", "schema.prisma"), "utf8");
    expect(schema).toMatch(/closedById\s+String\?/);
    expect(schema).toMatch(/closedBy\s+User\?\s+@relation\("TicketCloser", fields: \[closedById\], references: \[id\], onDelete: SetNull\)/);
    expect(schema).toMatch(/@@index\(\[closedById\]\)/);
    expect(schema).toMatch(/ticketsClosed\s+Ticket\[\]\s+@relation\("TicketCloser"\)/);
  });
});
