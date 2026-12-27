// backend/src/__tests__/integration/openerRemoved.integration.test.js
// Решение на собственика, 27.12.2026: „Ако отворилият бъде махнат, не трябва да се връща в тикета при местене.“
// (docs/TICKET_MOVE_PRIORITY_SPEC.md, М41–М46) — записът срещу ЖИВ Postgres.
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import express from "express";
import request from "supertest";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";

vi.mock("../../middleware/auth.js", () => {
  const pass = (_req, _res, next) => next();
  return { requireAuth: (req, _res, next) => { req.user = { id: "u_admin", username: "admin" }; next(); }, loadUser: pass, requireServerAdmin: pass, requireServerMember: pass, requireBotSecret: pass };
});
vi.mock("../../services/botNotifier.js", () => ({
  notifyBot: vi.fn(async () => null), notifyBotVerbose: vi.fn(async () => ({ ok: true })), dmUser: vi.fn(async () => ({ ok: true })), reconcileWhitelabel: vi.fn(),
}));
vi.mock("../../services/webhooks.js", async (orig) => ({ ...(await orig()), fireWebhooks: vi.fn(async () => undefined) }));

const { prisma: routePrisma } = await import("../../lib/prisma.js");
const { notifyBotVerbose } = await import("../../services/botNotifier.js");
const app = express().use(express.json());
app.use("/api/bot", (await import("../../routes/bot.js")).default);
app.use("/api/gdpr", (await import("../../routes/gdpr.js")).default);
app.use("/api/tickets", (await import("../../routes/tickets.js")).default);
app.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));

const SID = "555555555555555500", OTHER_SID = "555555555555555501", USER = "666666666666666601", GUEST = "666666666666666602", OWNER = "666666666666666603";
const TEAM = "111111111111111111", BILLING = "333333333333333333", CAT = "700000000000000002", CHANNEL = "800000000000000001";

let panel, other, ticket;
beforeEach(async () => {
  await resetDb();
  vi.clearAllMocks();
  notifyBotVerbose.mockResolvedValue({ ok: true });
  for (const u of [USER, OWNER, "u_admin"]) await makeUser(u);
  await makeServer({ id: SID, name: "Сървър", ownerId: OWNER, isPremium: true, plan: "premium", planSource: "manual" });
  panel = await prisma.panel.create({ data: { serverId: SID, name: "Панел", title: "П", supportRoleIds: [TEAM] } });
  other = await prisma.panel.create({ data: { serverId: SID, name: "Друг", title: "Д", supportRoleIds: [BILLING] } });
  ticket = await prisma.ticket.create({ data: { serverId: SID, panelId: panel.id, creatorId: USER, channelId: CHANNEL, number: 1 } });
});
afterAll(async () => { await prisma.$disconnect(); });

const set = (data) => prisma.ticket.update({ where: { id: ticket.id }, data });
const removed = async () => (await prisma.ticket.findUnique({ where: { id: ticket.id } })).creatorRemoved;
const sent = (action) => notifyBotVerbose.mock.calls.map(([, d]) => d).find((d) => d.action === action);
const mark = (body, id = ticket.id) => request(app).post(`/api/bot/ticket/${id}/opener`).send(body);
const members = (body) => request(app).post(`/api/tickets/${SID}/${ticket.id}/members`).send(body);

describe("М44: записът на бота", () => {
  it("нов тикет → отворилият не е махан", async () => { expect(await removed()).toBe(false); });
  it("маха и връща; ботът го чете по канала и по номера", async () => {
    expect((await mark({ serverId: SID, removed: true })).status).toBe(200);
    expect(await removed()).toBe(true);
    for (const url of [`/api/bot/ticket/by-channel/${CHANNEL}`, `/api/bot/ticket/${ticket.id}`]) {
      expect((await request(app).get(url)).body, url).toMatchObject({ creatorId: USER, creatorRemoved: true });
    }
    expect((await mark({ serverId: SID, removed: false })).status).toBe(200);
    expect(await removed()).toBe(false);
  });
  it("чужд или липсващ сървър, непознат тикет → 404, нищо не се записва", async () => {
    await makeServer({ id: OTHER_SID, name: "Друг", ownerId: OWNER });
    for (const r of [await mark({ serverId: OTHER_SID, removed: true }), await mark({ serverId: SID, removed: true }, "nope")]) expect(r.status).toBe(404);
    expect(await removed()).toBe(false);
  });
  it("затворен тикет → 409; невалидно тяло → 400", async () => {
    for (const body of [{ serverId: SID }, { serverId: SID, removed: "yes" }, { removed: true }, { serverId: { not: "" }, removed: true }]) {
      expect((await mark(body)).status, JSON.stringify(body)).toBe(400);
    }
    await set({ status: "CLOSED" });
    const r = await mark({ serverId: SID, removed: true });
    expect([r.status, r.body.code]).toEqual([409, "TICKET_NOT_OPEN"]);
    expect(await removed()).toBe(false);
  });
});

describe("М41, М43: „Махни“ и „Добави“ в таблото", () => {
  it("махнат отворил → записан, ПРЕДИ ботът да пипне Discord", async () => {
    let seen;
    notifyBotVerbose.mockImplementation(async () => { seen = await removed(); return { ok: true }; });
    expect((await members({ userId: USER, action: "remove" })).status).toBe(200);
    expect([seen, await removed()]).toEqual([true, true]);
    expect((await members({ userId: USER, action: "add" })).status).toBe(200);
    expect(await removed()).toBe(false);
  });
  it("ботът научава, че човекът е отворилият — тогава „вече го няма“ не е грешка", async () => {
    await members({ userId: USER, action: "remove" });
    await members({ userId: GUEST, action: "remove" });
    expect(notifyBotVerbose.mock.calls.map(([, d]) => d.opener)).toEqual([true, false]);
  });
  it("двете местения казват на бота кой е отворил и махнат ли е", async () => {
    const move = async () => {
      await request(app).post(`/api/tickets/${SID}/${ticket.id}/category`).send({ categoryId: CAT });
      await request(app).post(`/api/tickets/${SID}/${ticket.id}/move`).send({ panelId: other.id });
      return ["category", "move"].map((a) => [sent(a).creatorId, sent(a).creatorRemoved]);
    };
    await set({ creatorRemoved: true });
    expect(await move()).toEqual([[USER, true], [USER, true]]);
    notifyBotVerbose.mockClear();
    await set({ creatorRemoved: false, panelId: panel.id, movedCategoryId: null });
    expect(await move()).toEqual([[USER, false], [USER, false]]);
  });
  it("местенето не изтрива записа", async () => {
    await set({ creatorRemoved: true });
    await request(app).post(`/api/tickets/${SID}/${ticket.id}/move`).send({ panelId: other.id });
    expect(await removed()).toBe(true);
  });
  it.each([
    ["Discord отказва", { botError: "Missing Permissions" }, 502],
    ["не е член на сървъра", { ok: false, code: "NOT_A_MEMBER" }, 400],
  ])("%s → записът се връща какъвто беше", async (_n, answer, status) => {
    notifyBotVerbose.mockResolvedValue(answer);
    expect((await members({ userId: USER, action: "remove" })).status).toBe(status);
    expect(await removed()).toBe(false);
    expect((await members({ userId: USER, action: "add" })).status).toBe(status);
    expect(await removed(), "не е махан → остава немахнат").toBe(false);
    await set({ creatorRemoved: true });
    expect((await members({ userId: USER, action: "add" })).status).toBe(status);
    expect(await removed()).toBe(true);
  });
  it("ботът не отговори навреме → намерението остава: може да довърши", async () => {
    notifyBotVerbose.mockResolvedValue({ botError: "timeout", timedOut: true });
    await members({ userId: USER, action: "remove" });
    expect(await removed()).toBe(true);
  });
  it("М46: друг човек → записът не се пипа", async () => {
    await members({ userId: GUEST, action: "remove" });
    expect(await removed()).toBe(false);
    await set({ creatorRemoved: true });
    await members({ userId: GUEST, action: "add" });
    expect(await removed()).toBe(true);
  });
  it("затворен между прочита и записа → 409 и ботът не се вика", async () => {
    const read = routePrisma.ticket.findFirst;
    const spy = vi.spyOn(routePrisma.ticket, "findFirst").mockImplementationOnce(async (q) => {
      const row = await read.call(routePrisma.ticket, q);
      await set({ status: "CLOSED" });
      return row;
    });
    const r = await members({ userId: USER, action: "remove" });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    expect([r.status, r.body.code]).toEqual([409, "TICKET_NOT_OPEN"]);
    expect(notifyBotVerbose).not.toHaveBeenCalled();
    expect(await removed()).toBe(false);
  });
  it("отказано повторно действие не връща чуждо по-ново решение", async () => {
    // „Добави“ не променя записа; докато ботът проверява, друг администратор маха отворилия.
    notifyBotVerbose.mockImplementationOnce(async () => { await set({ creatorRemoved: true }); return { ok: false, code: "NOT_A_MEMBER" }; });
    expect((await members({ userId: USER, action: "add" })).status).toBe(400);
    expect(await removed()).toBe(true);
  });
});

describe("М44: износ на личните данни", () => {
  it("човекът вижда дали екипът го е махнал от собствения му тикет", async () => {
    await set({ creatorId: "u_admin", creatorRemoved: true });
    const r = await request(app).get("/api/gdpr/export");
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body.data)).toContain('"creatorRemoved":true');
  });
});

describe("М42: затваряне и „Отвори отново“", () => {
  it("записът преживява и двете", async () => {
    await set({ creatorRemoved: true, status: "CLOSED" });
    const r = await request(app).post(`/api/bot/ticket/${ticket.id}/reopen`).send({ reopenerId: OWNER });
    expect(r.status).toBe(200);
    expect(await removed()).toBe(true);
  });
});
