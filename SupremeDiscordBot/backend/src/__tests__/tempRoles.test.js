// backend/src/__tests__/tempRoles.test.js
// 3.20.0 (docs/TEMP_ROLES_SPEC.md) — временни роли: маршрутите за бота и таблото, и махането след срока.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.API_SECRET = "test-bot-secret";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
const writeAudit = vi.fn();
vi.mock("../lib/auditLog.js", () => ({ writeAudit: (...a) => writeAudit(...a) }));
const bot = vi.fn();
vi.mock("../services/botNotifier.js", () => ({ notifyBot: (...a) => bot(...a), notifyBotVerbose: (...a) => bot(...a) }));
const guard = vi.fn((_req, _res, next) => next());
vi.mock("../middleware/auth.js", async () => ({
  requireAuth: (_req, _res, next) => next(),
  loadUser: (req, _res, next) => { req.user = { id: "999999999999999999" }; next(); },
  requireServerAdmin: (...a) => guard(...a),
  requireBotSecret: (req, res, next) => (req.headers["x-bot-secret"] === "test-bot-secret" ? next() : res.status(401).json({ error: "no" })),
}));

const { default: botRouter } = await import("../routes/bot_temp_roles.js");
const { default: panelRouter } = await import("../routes/tempRoles.js");
const { expireTempRoles, retryDelayMs, TEMP_ROLE_LIMIT, TEMP_ROLE_MAX_HOURS } = await import("../lib/tempRoles.js");

const SID = "111111111111111111", USER = "222222222222222222", ROLE = "333333333333333333", MOD = "444444444444444444";
const HOUR = 3_600_000;
const NOW = new Date("2026-12-24T12:00:00Z");

function app() {
  const a = express();
  a.use(express.json());
  a.use("/api/bot", botRouter);
  a.use("/api/temp-roles", panelRouter);
  a.use((err, _req, res, _next) => res.status(500).json({ error: err.message }));
  return a;
}
const asBot = (r) => r.set("x-bot-secret", "test-bot-secret");
const row = (o = {}) => ({ id: "t1", serverId: SID, userId: USER, roleId: ROLE, grantedById: MOD, expiresAt: new Date(NOW - HOUR), appliedAt: new Date(NOW - 5 * HOUR), attempts: 0, nextTryAt: null, lastError: null, ...o });

beforeEach(() => {
  vi.resetAllMocks();
  guard.mockImplementation((_req, _res, next) => next());
  prismaMock.tempRole.findUnique.mockResolvedValue(null);
  prismaMock.tempRole.findFirst.mockResolvedValue(null);
  prismaMock.tempRole.findMany.mockResolvedValue([]);
  prismaMock.tempRole.groupBy.mockResolvedValue([]);
  prismaMock.tempRole.count.mockResolvedValue(0);
  prismaMock.tempRole.upsert.mockImplementation(async ({ create }) => ({ id: "t1", ...create }));
  prismaMock.tempRole.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.tempRole.deleteMany.mockResolvedValue({ count: 1 });
  prismaMock.shopPurchase.count.mockResolvedValue(0);
});

describe("ВР7 — достъп", () => {
  it.each([
    ["put", `/api/bot/temp-roles/${SID}`],
    ["get", `/api/bot/temp-roles/${SID}/members`],
    ["get", `/api/bot/temp-roles/${SID}/member/${USER}`],
    ["delete", `/api/bot/temp-roles/${SID}/member/${USER}`],
    ["post", `/api/bot/temp-roles/${SID}/member/${USER}/sync`],
    ["post", `/api/bot/temp-roles/${SID}/member/${USER}/restored`],
    ["post", `/api/bot/temp-roles/${SID}/member/${USER}/drop`],
    ["get", "/api/bot/role-check/servers"],
    ["get", `/api/bot/role-check/${SID}`],
    ["delete", `/api/bot/temp-roles/${SID}/role/${ROLE}`],
    ["post", `/api/bot/temp-roles/${SID}/t1/applied`],
    ["post", `/api/bot/temp-roles/${SID}/t1/rollback`],
  ])("%s %s без тайната на бота → 401", async (method, url) => {
    expect((await request(app())[method](url).send({})).status).toBe(401);
  });

  it("таблото минава през requireServerAdmin за всяка заявка", async () => {
    guard.mockImplementation((_req, res) => res.status(403).json({ error: "no" }));
    expect((await request(app()).get(`/api/temp-roles/${SID}`)).status).toBe(403);
    expect((await request(app()).post(`/api/temp-roles/${SID}`).send({ userId: USER, roleId: ROLE, hours: 1 })).status).toBe(403);
    expect((await request(app()).delete(`/api/temp-roles/${SID}/t1`)).status).toBe(403);
    expect(bot).not.toHaveBeenCalled();
  });

  it.each([
    [{ userId: "abc", roleId: ROLE, hours: 1 }], [{ userId: USER, roleId: "1", hours: 1 }],
    [{ userId: USER, roleId: ROLE, hours: 0 }], [{ userId: USER, roleId: ROLE, hours: 1.5 }],
    [{ userId: USER, roleId: ROLE, hours: TEMP_ROLE_MAX_HOURS + 1 }], [{ userId: USER, roleId: ROLE }],
    [{ userId: USER, roleId: ROLE, hours: 1, serverId: "555555555555555555" }],
  ])("невалиден вход %j → 400, без бота и без запис", async (body) => {
    expect((await request(app()).post(`/api/temp-roles/${SID}`).send(body)).status).toBe(400);
    expect((await asBot(request(app()).put(`/api/bot/temp-roles/${SID}`)).send(body)).status).toBe(400);
    expect(bot).not.toHaveBeenCalled();
    expect(prismaMock.tempRole.upsert).not.toHaveBeenCalled();
  });
});

describe("ВР1 — записът преди ролята", () => {
  it("срокът се смята тук, от часовете; appliedAt е празно, докато ботът не потвърди", async () => {
    const before = Date.now();
    const res = await asBot(request(app()).put(`/api/bot/temp-roles/${SID}`)).send({ userId: USER, roleId: ROLE, hours: 48, grantedById: MOD });
    expect(res.status).toBe(200);
    const { where, create, update } = prismaMock.tempRole.upsert.mock.calls[0][0];
    expect(where).toEqual({ serverId_userId_roleId: { serverId: SID, userId: USER, roleId: ROLE } });
    expect(create).toMatchObject({ serverId: SID, userId: USER, roleId: ROLE, grantedById: MOD });
    expect(create.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 48 * HOUR);
    expect(create.expiresAt.getTime()).toBeLessThan(before + 48 * HOUR + 10_000);
    expect(create.appliedAt ?? null).toBeNull();
    // Ново даване нулира следите от провалени опити.
    expect(update).toMatchObject({ appliedAt: null, attempts: 0, lastError: null, nextTryAt: null, grantedById: MOD });
    expect(res.body).toMatchObject({ ok: true, id: "t1", created: true, previous: null });
  });

  it("съществуващ запис → previous, за да може ботът да го върне", async () => {
    prismaMock.tempRole.findUnique.mockResolvedValue(row({ expiresAt: new Date(Date.now() + HOUR) }));
    const res = await asBot(request(app()).put(`/api/bot/temp-roles/${SID}`)).send({ userId: USER, roleId: ROLE, hours: 1, grantedById: MOD });
    expect(res.body.created).toBe(false);
    expect(res.body.previous).toMatchObject({ grantedById: MOD });
    expect(prismaMock.tempRole.count).not.toHaveBeenCalled(); // смяната на срок не е нов запис
  });

  it("таванът на сървъра → 409 TEMP_ROLE_LIMIT", async () => {
    prismaMock.tempRole.count.mockResolvedValue(TEMP_ROLE_LIMIT);
    const res = await asBot(request(app()).put(`/api/bot/temp-roles/${SID}`)).send({ userId: USER, roleId: ROLE, hours: 1, grantedById: MOD });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("TEMP_ROLE_LIMIT");
    expect(prismaMock.tempRole.upsert).not.toHaveBeenCalled();
  });

  it("потвърждение → appliedAt само в този сървър + одит без свободен текст", async () => {
    prismaMock.tempRole.findFirst.mockResolvedValue(row());
    const res = await asBot(request(app()).post(`/api/bot/temp-roles/${SID}/t1/applied`)).send({ hours: 48, via: "discord", extended: false });
    expect(res.status).toBe(200);
    expect(prismaMock.tempRole.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: "t1", serverId: SID }, data: { appliedAt: expect.any(Date) } });
    expect(writeAudit).toHaveBeenCalledWith({
      actorId: MOD, serverId: SID, action: "TEMP_ROLE_GRANTED", targetId: USER,
      metadata: { roleId: ROLE, hours: 48, via: "discord" },
    });
  });

  it("смяна на срок → одит TEMP_ROLE_CHANGED", async () => {
    prismaMock.tempRole.findFirst.mockResolvedValue(row());
    await asBot(request(app()).post(`/api/bot/temp-roles/${SID}/t1/applied`)).send({ hours: 2, via: "dashboard", extended: true });
    expect(writeAudit.mock.calls[0][0].action).toBe("TEMP_ROLE_CHANGED");
  });

  it("връщане: нов запис се трие, стар си връща срока; само в този сървър и само ако редът още е от този опит", async () => {
    const mine = "2026-12-30T00:00:00.000Z";
    await asBot(request(app()).post(`/api/bot/temp-roles/${SID}/t1/rollback`)).send({ previous: null, expiresAt: mine });
    expect(prismaMock.tempRole.deleteMany).toHaveBeenCalledWith({ where: { id: "t1", serverId: SID, expiresAt: new Date(mine) } });
    const previous = { expiresAt: "2026-12-25T00:00:00.000Z", grantedById: MOD, appliedAt: "2026-12-24T00:00:00.000Z", attempts: 2, lastError: "UNAVAILABLE", nextTryAt: "2026-12-24T01:00:00.000Z" };
    await asBot(request(app()).post(`/api/bot/temp-roles/${SID}/t1/rollback`)).send({ previous, expiresAt: mine });
    expect(prismaMock.tempRole.updateMany).toHaveBeenCalledWith({
      where: { id: "t1", serverId: SID, expiresAt: new Date(mine) },
      data: {
        expiresAt: new Date(previous.expiresAt), grantedById: MOD, appliedAt: new Date(previous.appliedAt),
        attempts: 2, lastError: "UNAVAILABLE", nextTryAt: new Date(previous.nextTryAt),
      },
    });
  });
});

describe("ВР2, ВР4 — каквото ботът пита и чисти", () => {
  it("ролите на човек: само неизтекли, по най-близък край, без „дал я“", async () => {
    prismaMock.tempRole.findMany.mockResolvedValue([{ roleId: ROLE, expiresAt: NOW }]);
    const res = await asBot(request(app()).get(`/api/bot/temp-roles/${SID}/member/${USER}`));
    expect(res.body.roles).toEqual([{ roleId: ROLE, expiresAt: NOW.toISOString() }]);
    const q = prismaMock.tempRole.findMany.mock.calls[0][0];
    expect(q.where).toMatchObject({ serverId: SID, userId: USER, expiresAt: { gt: expect.any(Date) } });
    expect(q.orderBy).toEqual({ expiresAt: "asc" });
    expect(q.select).toEqual({ roleId: true, expiresAt: true, appliedAt: true });
  });

  it("изгонен или баннат → всичките му записи в ТОЗИ сървър", async () => {
    await asBot(request(app()).delete(`/api/bot/temp-roles/${SID}/member/${USER}`));
    expect(prismaMock.tempRole.deleteMany).toHaveBeenCalledWith({ where: { serverId: SID, userId: USER } });
  });

  it("изтрита роля → записите за нея", async () => {
    await asBot(request(app()).delete(`/api/bot/temp-roles/${SID}/role/${ROLE}`));
    expect(prismaMock.tempRole.deleteMany).toHaveBeenCalledWith({ where: { serverId: SID, roleId: ROLE } });
  });

  it("сверка: трие само роли, които ги няма И са били дадени преди проверката", async () => {
    const checkedAt = "2026-12-24T11:00:00.000Z";
    const res = await asBot(request(app()).post(`/api/bot/temp-roles/${SID}/member/${USER}/sync`)).send({ roleIds: [ROLE], checkedAt });
    expect(res.status).toBe(200);
    expect(prismaMock.tempRole.deleteMany).toHaveBeenCalledWith({
      where: { serverId: SID, userId: USER, roleId: { notIn: [ROLE] }, OR: [
        { appliedAt: { lt: new Date(checkedAt) } },
        // 3.24.1: изгубено потвърждение (непотвърден ред без причина, по-стар от 5 минути)
        { appliedAt: null, lastError: null, createdAt: { lt: new Date("2026-12-24T10:55:00.000Z") } },
      ] },
    });
  });

  it("сверка без списък или без момент → 400, нищо не се трие (иначе „няма роли“ би изтрило всичко)", async () => {
    for (const body of [{}, { roleIds: [ROLE] }, { checkedAt: NOW.toISOString() }, { roleIds: "x", checkedAt: NOW.toISOString() }]) {
      expect((await asBot(request(app()).post(`/api/bot/temp-roles/${SID}/member/${USER}/sync`)).send(body)).status).toBe(400);
    }
    expect(prismaMock.tempRole.deleteMany).not.toHaveBeenCalled();
  });
});

describe("ВР5 — таблото", () => {
  it("списъкът е само на този сървър; липсва всичко, което страницата не показва", async () => {
    prismaMock.tempRole.findMany.mockResolvedValue([row({ expiresAt: new Date(Date.now() + HOUR), createdAt: NOW })]);
    const res = await request(app()).get(`/api/temp-roles/${SID}`);
    expect(prismaMock.tempRole.findMany.mock.calls[0][0].where).toEqual({ serverId: SID });
    expect(res.body.items).toHaveLength(1);
    expect(Object.keys(res.body.items[0]).sort()).toEqual(["applied", "expiresAt", "grantedById", "id", "lastError", "roleId", "userId"]);
    expect(res.body).toMatchObject({ limit: TEMP_ROLE_LIMIT, maxHours: TEMP_ROLE_MAX_HOURS });
  });

  it("даване: проверява и дава ботът, от името на влезлия човек", async () => {
    bot.mockResolvedValue({ ok: true, id: "t1", expiresAt: NOW.toISOString(), hadRole: false, extended: false });
    const res = await request(app()).post(`/api/temp-roles/${SID}`).send({ userId: USER, roleId: ROLE, hours: 3 });
    expect(res.status).toBe(200);
    expect(bot).toHaveBeenCalledWith("TEMP_ROLE_GRANT", { serverId: SID, actorId: "999999999999999999", userId: USER, roleId: ROLE, hours: 3, via: "dashboard" });
    expect(prismaMock.tempRole.upsert).not.toHaveBeenCalled(); // един път: ботът записва
  });

  it("отказ на бота → 409 с кода; недостъпен бот → 503 BOT_OFFLINE", async () => {
    bot.mockResolvedValueOnce({ ok: false, code: "ROLE_ABOVE_YOU" });
    let res = await request(app()).post(`/api/temp-roles/${SID}`).send({ userId: USER, roleId: ROLE, hours: 3 });
    expect([res.status, res.body.code]).toEqual([409, "ROLE_ABOVE_YOU"]);
    bot.mockResolvedValueOnce({ botError: "ECONNREFUSED", botStatus: null });
    res = await request(app()).post(`/api/temp-roles/${SID}`).send({ userId: USER, roleId: ROLE, hours: 3 });
    expect([res.status, res.body.code]).toEqual([503, "BOT_OFFLINE"]);
  });

  it("махане: редът се търси по сървър + id; чужд сървър → 404 и ботът не се вика", async () => {
    const res = await request(app()).delete(`/api/temp-roles/${SID}/t1`);
    expect(res.status).toBe(404);
    expect(prismaMock.tempRole.findFirst.mock.calls[0][0].where).toEqual({ id: "t1", serverId: SID });
    expect(bot).not.toHaveBeenCalled();
  });

  it("махане: ролята пада първо, после редът и одитът; отказ → редът остава", async () => {
    prismaMock.tempRole.findFirst.mockResolvedValue(row());
    bot.mockResolvedValueOnce({ ok: false, code: "ROLE_ABOVE_BOT" });
    let res = await request(app()).delete(`/api/temp-roles/${SID}/t1`);
    expect([res.status, res.body.code]).toEqual([409, "ROLE_ABOVE_BOT"]);
    expect(prismaMock.tempRole.deleteMany).not.toHaveBeenCalled();

    bot.mockResolvedValueOnce({ ok: true });
    res = await request(app()).delete(`/api/temp-roles/${SID}/t1`);
    expect(res.status).toBe(200);
    expect(bot).toHaveBeenLastCalledWith("TEMP_ROLE_REMOVE", { serverId: SID, actorId: "999999999999999999", userId: USER, roleId: ROLE });
    expect(prismaMock.tempRole.deleteMany).toHaveBeenCalledWith({ where: { id: "t1", serverId: SID, expiresAt: row().expiresAt } });
    expect(writeAudit).toHaveBeenCalledWith({ actorId: "999999999999999999", serverId: SID, action: "TEMP_ROLE_REMOVED", targetId: USER, metadata: { roleId: ROLE, via: "dashboard" } });
  });
});

describe("ВР1.4 — махането от таблото съвпада с ново /tr", () => {
  it("редът е подновен → остава, ролята се връща, отговорът е 409 CONFLICT и одитът не твърди махане", async () => {
    prismaMock.tempRole.findFirst.mockResolvedValue(row());
    prismaMock.tempRole.deleteMany.mockResolvedValue({ count: 0 });
    prismaMock.tempRole.findUnique.mockResolvedValue(row({ expiresAt: new Date(NOW.getTime() + 10 * HOUR) }));
    prismaMock.tempRole.count.mockResolvedValue(1);
    bot.mockResolvedValue({ ok: true });
    const res = await request(app()).delete(`/api/temp-roles/${SID}/t1`);
    expect([res.status, res.body.code]).toEqual([409, "CONFLICT"]);
    expect(bot).toHaveBeenLastCalledWith("TEMP_ROLE_RESTORE", { serverId: SID, userId: USER, roleId: ROLE });
    expect(writeAudit).not.toHaveBeenCalled();
  });
  it("редът вече го няма (друг го махна) → 200", async () => {
    prismaMock.tempRole.findFirst.mockResolvedValue(row());
    prismaMock.tempRole.deleteMany.mockResolvedValue({ count: 0 });
    bot.mockResolvedValue({ ok: true });
    expect((await request(app()).delete(`/api/temp-roles/${SID}/t1`)).status).toBe(200);
    expect(bot).toHaveBeenCalledTimes(1);
  });
});

describe("ВР3 — махане след срока", () => {
  // Преди да свали ролята, задачата гледа дали редът още е просрочен.
  beforeEach(() => prismaMock.tempRole.count.mockResolvedValue(1));
  const due = (...rows) => {
    const servers = [...new Set(rows.map((r) => r.serverId))];
    prismaMock.tempRole.groupBy.mockResolvedValue(servers.map((serverId) => ({ serverId })));
    prismaMock.tempRole.findMany.mockImplementation(async ({ where }) => rows.filter((r) => r.serverId === where.serverId));
  };

  it("маха ролята и трие реда само ако срокът е същият", async () => {
    due(row());
    bot.mockResolvedValue({ ok: true });
    const out = await expireTempRoles({ now: NOW });
    expect(bot).toHaveBeenCalledWith("TEMP_ROLE_EXPIRE", { serverId: SID, userId: USER, roleId: ROLE });
    expect(prismaMock.tempRole.deleteMany).toHaveBeenCalledWith({ where: { id: "t1", serverId: SID, expiresAt: row().expiresAt } });
    expect(out).toMatchObject({ removed: 1, failed: 0 });
  });

  it("избира само просрочени, чийто ред за опит е дошъл, в сървъри, където ботът е", async () => {
    await expireTempRoles({ now: NOW });
    const { by, where } = prismaMock.tempRole.groupBy.mock.calls[0][0];
    expect(by).toEqual(["serverId"]);
    expect(where).toEqual({
      expiresAt: { lte: NOW }, OR: [{ nextTryAt: null }, { nextTryAt: { lte: NOW } }], server: { botRemovedAt: null },
    });
  });

  it("срокът е удължен, докато махането върви → ролята се връща (ВР3.4)", async () => {
    due(row());
    bot.mockResolvedValue({ ok: true });
    prismaMock.tempRole.deleteMany.mockResolvedValue({ count: 0 });
    prismaMock.tempRole.findUnique.mockResolvedValue(row({ expiresAt: new Date(NOW.getTime() + HOUR) }));
    const out = await expireTempRoles({ now: NOW });
    expect(bot).toHaveBeenLastCalledWith("TEMP_ROLE_RESTORE", { serverId: SID, userId: USER, roleId: ROLE });
    expect(out.removed).toBe(0);
  });

  it("удължен, докато чака реда си в опашката → ролята изобщо не се сваля", async () => {
    due(row());
    prismaMock.tempRole.count.mockResolvedValue(0);
    const out = await expireTempRoles({ now: NOW });
    expect(bot).not.toHaveBeenCalled();
    expect(prismaMock.tempRole.deleteMany).not.toHaveBeenCalled();
    expect(out).toMatchObject({ removed: 0, kept: 1 });
  });

  it("връщането не стана → пази се за нов опит и редът не изглежда потвърден (иначе сверката би го изтрила)", async () => {
    due(row());
    const newer = row({ expiresAt: new Date(NOW.getTime() + HOUR), attempts: 0 });
    prismaMock.tempRole.deleteMany.mockResolvedValue({ count: 0 });
    prismaMock.tempRole.findUnique.mockResolvedValue(newer);
    bot.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ botError: "timeout", botStatus: null });
    await expireTempRoles({ now: NOW });
    expect(prismaMock.tempRole.updateMany).toHaveBeenLastCalledWith({
      where: { id: "t1", serverId: SID, expiresAt: newer.expiresAt },
      data: { appliedAt: null, attempts: { increment: 1 }, lastError: "BOT_OFFLINE", nextTryAt: new Date(NOW.getTime() + 60_000) },
    });
  });

  it("чакащо връщане се опитва пак, докато срокът тече; успех → редът е чист", async () => {
    const waiting = row({ expiresAt: new Date(NOW.getTime() + HOUR), appliedAt: null, attempts: 1, nextTryAt: NOW, lastError: "BOT_OFFLINE" });
    prismaMock.tempRole.findMany.mockImplementation(async ({ where }) => (where.appliedAt === null ? [waiting] : []));
    bot.mockResolvedValue({ ok: true });
    const out = await expireTempRoles({ now: NOW });
    const q = prismaMock.tempRole.findMany.mock.calls.map(([x]) => x).find((x) => x.where.appliedAt === null);
    expect(q.where).toEqual({ expiresAt: { gt: NOW }, appliedAt: null, nextTryAt: { lte: NOW }, server: { botRemovedAt: null } });
    expect(bot.mock.calls).toEqual([["TEMP_ROLE_RESTORE", { serverId: SID, userId: USER, roleId: ROLE }]]);
    expect(prismaMock.tempRole.updateMany).toHaveBeenLastCalledWith({
      where: { id: "t1", serverId: SID, expiresAt: waiting.expiresAt },
      data: { appliedAt: expect.any(Date), attempts: 0, lastError: null, nextTryAt: null },
    });
    expect(out.restored).toBe(1);
  });

  it("човекът е напуснал → не се опитва пак: ролята му се връща при влизане", async () => {
    prismaMock.tempRole.findMany.mockImplementation(async ({ where }) => (where.appliedAt === null ? [row({ expiresAt: new Date(NOW.getTime() + HOUR), appliedAt: null, nextTryAt: NOW })] : []));
    bot.mockResolvedValue({ ok: false, code: "MEMBER_MISSING" });
    await expireTempRoles({ now: NOW });
    expect(prismaMock.tempRole.updateMany.mock.calls.at(-1)[0].data.nextTryAt).toBeNull();
  });

  it("отказ → редът остава с причината и растящо изчакване, най-много час", async () => {
    due(row({ attempts: 2 }));
    bot.mockResolvedValue({ ok: false, code: "ROLE_ABOVE_BOT" });
    const out = await expireTempRoles({ now: NOW });
    expect(prismaMock.tempRole.deleteMany).not.toHaveBeenCalled();
    expect(prismaMock.tempRole.updateMany).toHaveBeenCalledWith({
      where: { id: "t1", serverId: SID, expiresAt: row().expiresAt },
      data: { attempts: { increment: 1 }, lastError: "ROLE_ABOVE_BOT", nextTryAt: new Date(NOW.getTime() + retryDelayMs(2)) },
    });
    expect(out).toMatchObject({ removed: 0, failed: 1 });
    expect(retryDelayMs(0)).toBe(60_000);
    expect(retryDelayMs(3)).toBeGreaterThan(retryDelayMs(2));
    expect(retryDelayMs(500)).toBe(HOUR);
  });

  it("непозната причина от бота не влиза в базата като текст", async () => {
    due(row());
    bot.mockResolvedValue({ ok: false, code: "<b>нещо</b>" });
    await expireTempRoles({ now: NOW });
    expect(prismaMock.tempRole.updateMany.mock.calls[0][0].data.lastError).toBe("UNAVAILABLE");
  });

  it("ботът не отговаря → спира след първия опит в сървъра, вместо да чака по 10 секунди за всеки ред", async () => {
    due(row(), row({ id: "t2", userId: MOD }), row({ id: "t3", userId: ROLE }));
    bot.mockResolvedValue({ botError: "ECONNREFUSED", botStatus: null });
    await expireTempRoles({ now: NOW });
    expect(bot).toHaveBeenCalledTimes(1);
    // Без растящо изчакване: щом ботът се върне, ролите падат на следващата минута.
    expect(prismaMock.tempRole.updateMany.mock.calls[0][0].data).toEqual({ lastError: "BOT_OFFLINE" });
  });

  it("един сървър с много просрочени не изяжда останалите (ВР3.5)", async () => {
    due(row(), row({ id: "o1", serverId: "555555555555555555" }));
    bot.mockResolvedValue({ ok: true });
    await expireTempRoles({ now: NOW, perServer: 25 });
    for (const [q] of prismaMock.tempRole.findMany.mock.calls.filter(([x]) => x.where.appliedAt !== null)) {
      expect(q.take).toBe(25);
      expect(q.where.serverId).toEqual(expect.any(String));
    }
    expect(bot.mock.calls.map((c) => c[1].serverId).sort()).toEqual([SID, "555555555555555555"]);
  });

  it("активна покупка на същата роля → ролята остава, редът се трие (ВР3.6)", async () => {
    due(row());
    prismaMock.shopPurchase.count.mockResolvedValue(1);
    const out = await expireTempRoles({ now: NOW });
    expect(bot).not.toHaveBeenCalled();
    expect(prismaMock.tempRole.deleteMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.shopPurchase.count.mock.calls[0][0].where).toEqual({
      serverId: SID, userId: USER, itemType: "ROLE", roleId: ROLE, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: NOW } }],
    });
    expect(out.kept).toBe(1);
  });

  it("грешка в базата за един ред не спира останалите", async () => {
    due(row(), row({ id: "t2", userId: MOD }));
    bot.mockResolvedValue({ ok: true });
    prismaMock.shopPurchase.count.mockRejectedValueOnce(new Error("db"));
    const out = await expireTempRoles({ now: NOW });
    expect(out.removed).toBe(1);
  });
});

describe("ВР3.6 — и обратно: магазинът пази роля с активен временен срок", () => {
  it("изтекла покупка + активна временна роля → ролята остава", async () => {
    const { expireShopPurchases } = await import("../lib/game/shopExpiry.js");
    prismaMock.shopPurchase.findMany.mockResolvedValue([{ id: "p1", serverId: SID, userId: USER, itemType: "ROLE", roleId: ROLE, expiresAt: NOW }]);
    prismaMock.tempRole.count.mockResolvedValue(1);
    const out = await expireShopPurchases({ now: NOW, notify: bot });
    expect(bot).not.toHaveBeenCalled();
    expect(out.kept).toBe(1);
    expect(prismaMock.tempRole.count).toHaveBeenCalledWith({ where: { serverId: SID, userId: USER, roleId: ROLE, expiresAt: { gt: NOW } } });
  });
});
