// backend/src/__tests__/reviewReadiness317.routes.test.js
// 3.17.0 — готовност за прегледа в Discord (docs/DISCORD_REVIEW_SPEC.md). Писани ПРЕДИ кода.
//   Р2.2 — /bot/dsr/erase приема обхват identity|full; непознат → 400; дроселът важи и за двата.
//   Р3.1 — операторът трие затворен тикет от своя сървър; одит без съдържание.
//   Р3.3 — операторът избира срок за транскриптите: Free {7,14,30}, платен и {90,180,365,безсрочно}.
//   Р5.1/Р5.2 — изричен списък с хора от екипа за разпределяне по ред (само ID, до 25).
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../lib/redisClient.js", () => ({ getRedis: () => null }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (_req, _res, next) => next(),
  loadUser: (req, _res, next) => { req.user = { id: "100000000000000009", username: "admin" }; next(); },
  requireServerAdmin: (_req, _res, next) => next(),
  requireBotSecret: (_req, _res, next) => next(),
  requireSuperUser: (_req, _res, next) => next(),
  requireMainOwner: (_req, _res, next) => next(),
}));
let PLAN = "free";
vi.mock("../lib/premium.js", async (orig) => ({
  ...(await orig()),
  getServerTier: vi.fn(async () => ({ isPremium: PLAN !== "free", hasWhiteLabel: false, plan: PLAN, limits: {} })),
  requirePremium: () => (_req, _res, next) => next(),
}));
const eraseDiscordUser = vi.fn();
vi.mock("../lib/dsr.js", () => ({ eraseDiscordUser: (...a) => eraseDiscordUser(...a), summarizeDiscordUser: vi.fn() }));
const writeAudit = vi.fn(async () => ({}));
vi.mock("../lib/auditLog.js", () => ({ writeAudit: (...a) => writeAudit(...a) }));
vi.mock("../lib/discordRest.js", () => ({ fetchUserGuilds: vi.fn(), discordRequest: vi.fn() }));
vi.mock("../lib/memberNames.js", () => ({ fetchMemberNames: vi.fn() }));
vi.mock("../services/botNotifier.js", () => ({
  notifyBot: vi.fn(async () => ({})), notifyBotVerbose: vi.fn(async () => ({})), sendTicketReply: vi.fn(), dmUser: vi.fn(), reconcileWhitelabel: vi.fn(),
}));
vi.mock("../services/webhooks.js", () => ({ fireWebhooks: vi.fn(async () => {}), ssrfSafeAgent: {}, validateWebhookUrl: vi.fn(), VALID_EVENTS: [] }));
vi.mock("axios", () => ({ default: Object.assign(vi.fn(), { get: vi.fn(), post: vi.fn() }), __esModule: true }));

const botRouter = (await import("../routes/bot.js")).default;
const ticketsRouter = (await import("../routes/tickets.js")).default;
const serversRouter = (await import("../routes/servers.js")).default;

function app() {
  const a = express();
  a.use(express.json());
  a.use("/api/bot", botRouter);
  a.use("/api/tickets", ticketsRouter);
  a.use("/api/servers", serversRouter);
  a.use((err, _req, res, _next) => res.status(500).json({ error: err.message }));
  return a;
}

const SID = "222222222222222222";
const OTHER = "222222222222222223";

beforeEach(() => {
  vi.clearAllMocks();
  PLAN = "free";
  eraseDiscordUser.mockResolvedValue({ ok: true, scope: "identity", counts: {}, registered: true });
  prismaMock.server.findUnique.mockResolvedValue({ id: SID });
  prismaMock.server.update.mockImplementation(async ({ data }) => ({ id: SID, ...data }));
});

// ─── Р2.2 ─────────────────────────────────────────────────────────────────────
describe("Р2.2 — POST /api/bot/dsr/erase с обхват", () => {
  let uid = 500000000000;
  const next = () => String(++uid);

  it("без обхват → identity (както досега)", async () => {
    const r = await request(app()).post("/api/bot/dsr/erase").send({ userId: next(), guildId: SID });
    expect(r.status).toBe(200);
    expect(eraseDiscordUser.mock.calls[0][1].scope).toBe("identity");
  });

  it("scope: full → full, само за същия userId (заявителят е самият човек)", async () => {
    const id = next();
    eraseDiscordUser.mockResolvedValueOnce({ ok: true, scope: "full", counts: { messageContent: 3 }, registered: true });
    const r = await request(app()).post("/api/bot/dsr/erase").send({ userId: id, guildId: SID, scope: "full" });
    expect(r.status).toBe(200);
    expect(eraseDiscordUser.mock.calls[0][0]).toBe(id);
    expect(eraseDiscordUser.mock.calls[0][1]).toMatchObject({ scope: "full", via: "bot", requestedBy: id });
    expect(r.body.scope).toBe("full");
  });

  it("непознат обхват → 400 и нищо не се трие", async () => {
    const r = await request(app()).post("/api/bot/dsr/erase").send({ userId: next(), scope: "everything" });
    expect(r.status).toBe(400);
    expect(eraseDiscordUser).not.toHaveBeenCalled();
  });

  it("дроселът (5 мин) важи и за full след identity", async () => {
    const id = next();
    expect((await request(app()).post("/api/bot/dsr/erase").send({ userId: id })).status).toBe(200);
    const r = await request(app()).post("/api/bot/dsr/erase").send({ userId: id, scope: "full" });
    expect(r.status).toBe(429);
    expect(r.body.code).toBe("DSR_COOLDOWN");
    expect(eraseDiscordUser).toHaveBeenCalledTimes(1);
  });
});

// ─── Ревю на Дискорджията: затворен тикет канал още е тикет за лога ──────────
describe("GET /api/bot/ticket/by-channel/:channelId?includeClosed=1", () => {
  beforeEach(() => { prismaMock.ticket.findFirst.mockReset(); });
  it("затворен тикет → 200 само с id и closed: true (без панел и без съдържание)", async () => {
    prismaMock.ticket.findFirst
      .mockResolvedValueOnce(null) // няма активен
      .mockResolvedValueOnce({ id: "t9" }); // има затворен
    const r = await request(app()).get("/api/bot/ticket/by-channel/700000000000000009?includeClosed=1");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ id: "t9", closed: true });
    const where = prismaMock.ticket.findFirst.mock.calls[1][0].where;
    expect(where).toEqual({ channelId: "700000000000000009", status: { in: ["CLOSED", "ARCHIVED"] } });
  });

  it("без параметъра затвореният остава 404 (командите /ticket, /rename, /escalate не се променят)", async () => {
    prismaMock.ticket.findFirst.mockResolvedValueOnce(null);
    const r = await request(app()).get("/api/bot/ticket/by-channel/700000000000000009");
    expect(r.status).toBe(404);
    expect(prismaMock.ticket.findFirst).toHaveBeenCalledTimes(1);
  });

  it("с параметъра, но без никакъв тикет → 404", async () => {
    prismaMock.ticket.findFirst.mockResolvedValue(null);
    const r = await request(app()).get("/api/bot/ticket/by-channel/700000000000000009?includeClosed=1");
    expect(r.status).toBe(404);
  });
});

// ─── Р3.1 ─────────────────────────────────────────────────────────────────────
describe("Р3.1 — DELETE /api/tickets/:serverId/:ticketId", () => {
  it("затворен тикет от същия сървър → изтрит, одит TICKET_DELETED с номера, без съдържание", async () => {
    prismaMock.ticket.findUnique.mockResolvedValue({ id: "t1", serverId: SID, number: 42, status: "CLOSED", creatorId: "3", closeReason: "secret reason" });
    prismaMock.ticket.deleteMany.mockResolvedValue({ count: 1 });
    const r = await request(app()).delete(`/api/tickets/${SID}/t1`);
    expect(r.status).toBe(200);
    // Ревю на Кодаджията: условието за сървъра и статуса е в самото триене (без TOCTOU).
    expect(prismaMock.ticket.deleteMany).toHaveBeenCalledWith({ where: { id: "t1", serverId: SID, status: { in: ["CLOSED", "ARCHIVED"] } } });
    const audit = writeAudit.mock.calls.find((c) => c[0].action === "TICKET_DELETED")?.[0];
    expect(audit).toBeTruthy();
    expect(audit.serverId).toBe(SID);
    expect(audit.metadata.number).toBe(42);
    expect(JSON.stringify(audit)).not.toContain("secret reason");
  });

  it("тикет на ДРУГ сървър → 404 и нищо не се трие (изолация)", async () => {
    prismaMock.ticket.findUnique.mockResolvedValue({ id: "t1", serverId: OTHER, number: 1, status: "CLOSED" });
    const r = await request(app()).delete(`/api/tickets/${SID}/t1`);
    expect(r.status).toBe(404);
    expect(prismaMock.ticket.deleteMany).not.toHaveBeenCalled();
  });

  it("отворен тикет → 409 TICKET_OPEN", async () => {
    prismaMock.ticket.findUnique.mockResolvedValue({ id: "t1", serverId: SID, number: 1, status: "OPEN" });
    const r = await request(app()).delete(`/api/tickets/${SID}/t1`);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("TICKET_OPEN");
    expect(prismaMock.ticket.deleteMany).not.toHaveBeenCalled();
  });

  it("ревю на Кодаджията: отворен наново между проверката и триенето → 409, без одит", async () => {
    prismaMock.ticket.findUnique.mockResolvedValue({ id: "t1", serverId: SID, number: 1, status: "CLOSED" });
    prismaMock.ticket.deleteMany.mockResolvedValue({ count: 0 });
    const r = await request(app()).delete(`/api/tickets/${SID}/t1`);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("TICKET_OPEN");
    expect(writeAudit.mock.calls.find((c) => c[0].action === "TICKET_DELETED")).toBeUndefined();
  });

  it("ARCHIVED също може", async () => {
    prismaMock.ticket.findUnique.mockResolvedValue({ id: "t2", serverId: SID, number: 2, status: "ARCHIVED" });
    prismaMock.ticket.deleteMany.mockResolvedValue({ count: 1 });
    expect((await request(app()).delete(`/api/tickets/${SID}/t2`)).status).toBe(200);
  });
});

// ─── Р3.3 ─────────────────────────────────────────────────────────────────────
describe("Р3.3 — PATCH /api/servers/:id archiveRetentionDays", () => {
  const patch = (body) => request(app()).patch(`/api/servers/${SID}`).send(body);
  const written = () => prismaMock.server.update.mock.calls[0]?.[0]?.data ?? {};

  it("Free: 7, 14, 30 се приемат", async () => {
    for (const d of [7, 14, 30]) {
      prismaMock.server.update.mockClear();
      const r = await patch({ archiveRetentionDays: d });
      expect(r.status, String(d)).toBe(200);
      expect(written().archiveRetentionDays).toBe(d);
    }
  });

  it("Free: 90/180/365/безсрочно → 403 PREMIUM_REQUIRED, нищо не се записва", async () => {
    for (const d of [90, 180, 365, null]) {
      const r = await patch({ archiveRetentionDays: d });
      expect(r.status, String(d)).toBe(403);
      expect(r.body.code).toBe("PREMIUM_REQUIRED");
    }
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("платен: всички от списъка, включително безсрочно (null)", async () => {
    PLAN = "premium";
    for (const d of [7, 14, 30, 90, 180, 365, null]) {
      prismaMock.server.update.mockClear();
      const r = await patch({ archiveRetentionDays: d });
      expect(r.status, String(d)).toBe(200);
      expect(written().archiveRetentionDays).toBe(d);
    }
  });

  it("стойност извън списъка → 400 INVALID_RETENTION (и при платен)", async () => {
    PLAN = "premium";
    for (const d of [0, 1, 45, 3650, "30", 7.5, -7]) {
      const r = await patch({ archiveRetentionDays: d });
      expect(r.status, String(d)).toBe(400);
      expect(r.body.code).toBe("INVALID_RETENTION");
    }
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("без полето — срокът не се пипа", async () => {
    await patch({ language: "en" });
    expect("archiveRetentionDays" in written()).toBe(false);
  });
});

// ─── Р5.1/Р5.2 ────────────────────────────────────────────────────────────────
describe("Р5.2 — PATCH /api/servers/:id roundRobinStaffIds", () => {
  const patch = (body) => request(app()).patch(`/api/servers/${SID}`).send(body);
  const written = () => prismaMock.server.update.mock.calls[0]?.[0]?.data ?? {};
  const ids = (n) => Array.from({ length: n }, (_, i) => String(300000000000000000n + BigInt(i)));

  it("платен: списък от ID-та се записва подреден, без повторения", async () => {
    PLAN = "premium";
    const [a, b] = ids(2);
    const r = await patch({ roundRobinStaffIds: [a, b, a] });
    expect(r.status).toBe(200);
    expect(written().roundRobinStaffIds).toEqual([a, b]);
  });

  it("празен списък е позволен (изключва разпределянето)", async () => {
    PLAN = "premium";
    expect((await patch({ roundRobinStaffIds: [] })).status).toBe(200);
    expect(written().roundRobinStaffIds).toEqual([]);
  });

  it("над 25 души, не-snowflake или не-масив → 400", async () => {
    PLAN = "premium";
    for (const bad of [ids(26), ["abc"], ["123"], "300000000000000000", [{ id: "300000000000000000" }]]) {
      const r = await patch({ roundRobinStaffIds: bad });
      expect(r.status, JSON.stringify(bad).slice(0, 40)).toBe(400);
    }
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("Free → 403 PREMIUM_REQUIRED (разпределянето по ред е Premium)", async () => {
    const r = await patch({ roundRobinStaffIds: ids(1) });
    expect(r.status).toBe(403);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });
});
