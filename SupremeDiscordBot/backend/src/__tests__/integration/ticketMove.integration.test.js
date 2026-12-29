// backend/src/__tests__/integration/ticketMove.integration.test.js
// Местене между категории и приоритет по роля — жив Postgres (docs/TICKET_MOVE_PRIORITY_SPEC.md, М20–М26, П2, П6).
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import express from "express";
import request from "supertest";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";
// Връзката на ПРИЛОЖЕНИЕТО: `prisma` от db.js е отделен клиент и подмяната му не стига до маршрутите.
import { prisma as appPrisma } from "../../lib/prisma.js";

vi.mock("../../middleware/auth.js", () => ({
  requireAuth: (req, _res, next) => { req.user = { id: "u_admin", username: "admin" }; next(); },
  loadUser: (_req, _res, next) => next(),
  requireServerAdmin: (_req, _res, next) => next(),
  requireBotSecret: (_req, _res, next) => next(),
}));
vi.mock("../../services/botNotifier.js", () => ({
  notifyBot: vi.fn(async () => null),
  notifyBotVerbose: vi.fn(async () => ({ ok: true })),
  dmUser: vi.fn(async () => ({ ok: true })),
}));
vi.mock("../../services/webhooks.js", async (orig) => ({ ...(await orig()), fireWebhooks: vi.fn(async () => undefined) }));

const bot = (await import("../../routes/bot.js")).default;
const tickets = (await import("../../routes/tickets.js")).default;
const { notifyBotVerbose } = await import("../../services/botNotifier.js");

const app = () => {
  const a = express();
  a.use(express.json());
  a.use("/api/bot", bot);
  a.use("/api/tickets", tickets);
  a.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
  return a;
};
const api = { get: (u) => request(app()).get(u), post: (u, b) => request(app()).post(u).send(b), patch: (u, b) => request(app()).patch(u).send(b) };

const SID = "555555555555555500", OTHER = "555555555555555599", USER = "666666666666666601", ADMIN = "666666666666666602";
const TEAM = "111111111111111111", MANAGERS = "222222222222222222", BILLING = "333333333333333333", MEMBERS = "444444444444444444", VIP = "777777777777777777";
const CAT_A = "700000000000000001", CAT_B = "700000000000000002", CHANNEL = "800000000000000001";

let panel, form, other, ticket;
async function seed({ plan = "premium" } = {}) {
  await makeServer({ id: SID, isPremium: plan !== "free", plan, planSource: "manual" });
  await makeServer({ id: OTHER, isPremium: true, plan: "premium", planSource: "manual" });
  for (const u of [USER, ADMIN, "u_admin"]) await makeUser(u);
  form = await prisma.form.create({ data: { serverId: SID, name: "Помощ", ticketSettings: {
    supportRoleIds: [TEAM], categoryOpenId: CAT_A, maxOpenPerUser: 10, defaultPriority: "NORMAL",
    autoPriorityUrgentRoleIds: [VIP], autoPriorityHighRoleIds: [MEMBERS], priorityPingUrgentRoleIds: [MANAGERS],
  } } });
  await prisma.form.create({ data: { serverId: SID, name: "Плащания", ticketSettings: { supportRoleIds: [BILLING] } } });
  // Роля за поддръжка на ДРУГ сървър не прави екип тук.
  await prisma.form.create({ data: { serverId: OTHER, name: "Чужда", ticketSettings: { supportRoleIds: [MEMBERS] } } });
  panel = await prisma.panel.create({ data: { serverId: SID, name: "Панел", title: "П", maxOpenPerUser: 10, supportRoleIds: ["999999999999999999"], buttons: { create: [{ label: "x", formId: form.id }] } } });
  other = await prisma.panel.create({ data: { serverId: SID, name: "Ескалация", title: "Е", supportRoleIds: [BILLING] } });
  ticket = await prisma.ticket.create({ data: { serverId: SID, panelId: panel.id, formId: form.id, creatorId: USER, channelId: CHANNEL, number: 1 } });
}
const row = () => prisma.ticket.findUnique({ where: { id: ticket.id } });
const moved = (over = {}) => api.post(`/api/bot/ticket/${ticket.id}/moved`, {
  serverId: SID, categoryId: CAT_B, fromCategoryId: CAT_A, roleIds: [MANAGERS, BILLING, MEMBERS], modRoleIds: [MANAGERS], actorId: ADMIN, ...over,
});

beforeEach(async () => { await resetDb(); vi.clearAllMocks(); notifyBotVerbose.mockResolvedValue({ ok: true }); });
afterAll(async () => { await prisma.$disconnect(); });

describe("М20 — v73 е само добавяне", () => {
  it("заварен тикет не се променя; 3.23.0 може да работи със същата база (двете колони приемат ред без тях)", async () => {
    await seed();
    expect(await row()).toMatchObject({ movedCategoryId: null, teamRoleIds: [] });
    const { extraColumnsSafe } = await import("../../../scripts/schema-drift-extra-only.mjs");
    const query = async (table, column) => (await prisma.$queryRaw`
      SELECT is_nullable, column_default FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = ${table} AND column_name = ${column}`)[0] || null;
    expect(await extraColumnsSafe([{ table: "tickets", column: "movedCategoryId" }, { table: "tickets", column: "teamRoleIds" }], query)).toEqual({ ok: true });
  });
});

describe("М13/М21 — проверка преди местенето и запис след него", () => {
  it("move-check: Premium → ok; Free → 403; чужд сървър → 404; затворен → 409", async () => {
    await seed();
    const check = (sid = SID) => api.get(`/api/bot/ticket/${ticket.id}/move-check?serverId=${sid}`);
    expect((await check()).status).toBe(200);
    expect((await check(OTHER)).status).toBe(404);
    await prisma.ticket.update({ where: { id: ticket.id }, data: { status: "CLOSED" } });
    expect((await check()).body).toMatchObject({ code: "TICKET_NOT_OPEN" });
    await prisma.ticket.update({ where: { id: ticket.id }, data: { status: "OPEN" } });
    await prisma.server.update({ where: { id: SID }, data: { isPremium: false, plan: "free" } });
    const free = await check();
    expect([free.status, free.body.code]).toEqual([403, "PREMIUM_REQUIRED"]);
  });

  it("екип = „Управление на съобщения“ + екип на форма от СЪЩИЯ сървър; „Член“ само вижда; одит откъде накъде", async () => {
    await seed();
    const r = await moved();
    expect(r.status).toBe(200);
    expect([...r.body.teamRoleIds].sort()).toEqual([MANAGERS, BILLING].sort());
    expect(await row()).toMatchObject({ movedCategoryId: CAT_B, formId: form.id, panelId: panel.id });
    const [log] = await prisma.auditLog.findMany({ where: { action: "TICKET_CATEGORY_MOVED" } });
    expect(log).toMatchObject({ serverId: SID, targetId: ticket.id, actorId: ADMIN, metadata: { fromCategoryId: CAT_A, toCategoryId: CAT_B } });
  });

  it("сегашният екип с достъп от новата категория остава екип", async () => {
    await seed();
    expect((await moved({ roleIds: [TEAM, MEMBERS], modRoleIds: [] })).body.teamRoleIds).toEqual([TEAM]);
  });

  it("чужд сървър, затворен тикет, невалидни ID-та, Free → отказ и нищо не се записва", async () => {
    await seed();
    expect((await moved({ serverId: OTHER })).status).toBe(404);
    for (const bad of [{ categoryId: "abc" }, { categoryId: null }, { roleIds: ["@everyone"] }, { roleIds: "x" }, { modRoleIds: [5] }]) {
      expect((await moved(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    await prisma.ticket.update({ where: { id: ticket.id }, data: { status: "CLOSED" } });
    expect((await moved()).status).toBe(409);
    await prisma.ticket.update({ where: { id: ticket.id }, data: { status: "OPEN" } });
    await prisma.server.update({ where: { id: SID }, data: { isPremium: false, plan: "free" } });
    expect((await moved()).status).toBe(403);
    expect(await row()).toMatchObject({ movedCategoryId: null, teamRoleIds: [] });
    expect(await prisma.auditLog.count({ where: { action: "TICKET_CATEGORY_MOVED" } })).toBe(0);
  });
});

describe("М23 — един екип за всички пътища", () => {
  const seen = async () => (await api.get(`/api/bot/ticket/by-channel/${CHANNEL}`)).body.panel;
  it("преди: екипът на формата; след местенето: новият, и в двата маршрута; останалото е на формата", async () => {
    await seed();
    expect(await seen()).toMatchObject({ supportRoleIds: [TEAM] });
    expect((await seen()).categorySynced).toBeFalsy();
    await moved();
    const p = await seen();
    expect([...p.supportRoleIds].sort()).toEqual([MANAGERS, BILLING].sort());
    expect(p).toMatchObject({ observerRoleIds: [], categorySynced: true, defaultPriority: "NORMAL" });
    const byId = (await api.get(`/api/bot/ticket/${ticket.id}`)).body;
    expect([...byId.panel.supportRoleIds].sort()).toEqual([MANAGERS, BILLING].sort());
    expect(byId.movedCategoryId).toBe(CAT_B);
  });
  it("преместен в категория без нито една роля → празен екип, не старият", async () => {
    await seed();
    await moved({ roleIds: [], modRoleIds: [] });
    expect((await seen()).supportRoleIds).toEqual([]);
  });
  it("обсъждане на кандидатура (без панел и форма) също минава под новия екип", async () => {
    await seed();
    const app1 = await prisma.application.create({ data: { serverId: SID, formId: form.id, userId: USER, answers: {} } });
    await prisma.ticket.update({ where: { id: ticket.id }, data: { panelId: null, formId: null, applicationId: app1.id } });
    await moved();
    expect([...(await seen()).supportRoleIds].sort()).toEqual([MANAGERS, BILLING].sort());
  });
});

describe("М24 — друг панел отменя местенето", () => {
  it("/escalate чисти двете полета", async () => {
    await seed(); await moved();
    expect((await api.post(`/api/bot/ticket/${ticket.id}/escalate`, { newPanelId: other.id, actorId: ADMIN })).status).toBe(200);
    expect(await row()).toMatchObject({ panelId: other.id, movedCategoryId: null, teamRoleIds: [] });
  });
  it("„Премести в панел“: ботът получава екипа от категорията; отказ на Discord връща всичко", async () => {
    await seed(); await moved();
    const before = await row();
    notifyBotVerbose.mockResolvedValueOnce({ botError: "Missing Permissions" });
    expect((await api.post(`/api/tickets/${SID}/${ticket.id}/move`, { panelId: other.id })).status).toBe(502);
    expect(await row()).toMatchObject({ panelId: panel.id, formId: form.id, movedCategoryId: CAT_B, teamRoleIds: before.teamRoleIds });
    expect((await api.post(`/api/tickets/${SID}/${ticket.id}/move`, { panelId: other.id })).status).toBe(200);
    const sent = notifyBotVerbose.mock.calls.at(-1)[1];
    expect([...sent.currentPanel.supportRoleIds].sort()).toEqual([MANAGERS, BILLING].sort());
    expect(sent.currentPanel.categorySynced).toBe(true);
    expect(await row()).toMatchObject({ panelId: other.id, formId: null, movedCategoryId: null, teamRoleIds: [] });
  });
});

describe("М26 — от таблото", () => {
  const go = (body = { categoryId: CAT_B }, sid = SID) => api.post(`/api/tickets/${sid}/${ticket.id}/category`, body);
  const done = { ok: true, fromCategoryId: CAT_A, roleIds: [MANAGERS, MEMBERS], modRoleIds: [MANAGERS], warnings: ["private"] };

  it("ботът получава сегашния екип; резултатът се записва и връща екипа и бележките", async () => {
    await seed();
    notifyBotVerbose.mockResolvedValueOnce(done);
    const r = await go();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, teamRoleIds: [MANAGERS], warnings: ["private"] });
    expect(notifyBotVerbose.mock.calls[0].slice(0, 2)).toEqual(["TICKET_MANAGE", expect.objectContaining({ action: "category", serverId: SID, channelId: CHANNEL, categoryId: CAT_B, teamRoleIds: [TEAM] })]);
    expect(await row()).toMatchObject({ movedCategoryId: CAT_B, teamRoleIds: [MANAGERS] });
    expect(await prisma.auditLog.count({ where: { action: "TICKET_CATEGORY_MOVED", actorId: "u_admin" } })).toBe(1);
  });
  it.each([
    ["Discord отказва", { botError: "Missing Permissions" }, 502, "BOT_ACTION_FAILED"],
    ["нишка", { ok: false, code: "THREAD" }, 409, "THREAD"],
    ["няма такава категория", { ok: false, code: "BAD_CATEGORY" }, 400, "BAD_CATEGORY"],
    ["пълна категория", { ok: false, code: "CATEGORY_FULL" }, 409, "CATEGORY_FULL"],
  ])("%s → отказ, нищо не се записва", async (_n, answer, status, code) => {
    await seed();
    notifyBotVerbose.mockResolvedValueOnce(answer);
    const r = await go();
    expect([r.status, r.body.code]).toEqual([status, code]);
    expect(await row()).toMatchObject({ movedCategoryId: null, teamRoleIds: [] });
  });
  it("затворен, докато ботът го мести → отделен код: „отвори го и го премести пак“, не „премести пак“", async () => {
    await seed();
    notifyBotVerbose.mockImplementationOnce(async () => {
      await prisma.ticket.update({ where: { id: ticket.id }, data: { status: "CLOSED" } });
      return done;
    });
    const r = await go();
    expect([r.status, r.body.code]).toEqual([409, "MOVED_CLOSED"]);
    expect(await row()).toMatchObject({ movedCategoryId: null, teamRoleIds: [] });
  });
  it("невалидна категория 400, чужд тикет 404, затворен 409, без канал 409, Free 403 — без бота", async () => {
    await seed();
    expect((await go({ categoryId: "x" })).status).toBe(400);
    expect((await go(undefined, OTHER)).status).toBe(404);
    await prisma.ticket.update({ where: { id: ticket.id }, data: { status: "CLOSED" } });
    expect((await go()).status).toBe(409);
    await prisma.ticket.update({ where: { id: ticket.id }, data: { status: "OPEN", channelId: null } });
    expect((await go()).body.code).toBe("NO_CHANNEL");
    await prisma.ticket.update({ where: { id: ticket.id }, data: { channelId: CHANNEL } });
    await prisma.server.update({ where: { id: SID }, data: { isPremium: false, plan: "free" } });
    expect((await go()).status).toBe(403);
    expect(notifyBotVerbose).not.toHaveBeenCalled();
  });
});

describe("П2 — приоритетът при отваряне идва от ролите", () => {
  const open = (creatorRoleIds, over = {}) => api.post("/api/bot/ticket/create", { serverId: SID, panelId: panel.id, formId: form.id, creatorId: USER, channelId: null, ...(creatorRoleIds !== undefined && { creatorRoleIds }), ...over });
  it("VIP → URGENT; MEMBERS → HIGH; друга, невалидна или липсваща роля → NORMAL", async () => {
    await seed();
    for (const [roles, expected] of [[[VIP, MEMBERS], "URGENT"], [[MEMBERS], "HIGH"], [[TEAM], "NORMAL"], [["x", 1, null], "NORMAL"], ["VIP", "NORMAL"], [undefined, "NORMAL"]]) {
      const r = await open(roles);
      expect([r.status, r.body.priority], JSON.stringify(roles)).toEqual([200, expected]);
    }
  });
  it("готов приоритет от тялото не се приема", async () => {
    await seed();
    expect((await open([], { priority: "URGENT" })).body.priority).toBe("NORMAL");
  });
  it("бутон без форма → приоритетът на панела, ролите не важат", async () => {
    await seed();
    expect((await open([VIP], { formId: null })).body.priority).toBe("NORMAL");
  });
});

describe("П6 — смяна на приоритета от таблото", () => {
  const set = (priority) => api.patch(`/api/tickets/${SID}/${ticket.id}/priority`, { priority });
  it("реална смяна → ролите за таг стигат до бота; същият приоритет → без роли", async () => {
    await seed();
    expect((await set("URGENT")).status).toBe(200);
    expect(notifyBotVerbose.mock.calls[0][1]).toMatchObject({ action: "priority", priority: "URGENT", pingRoleIds: [MANAGERS], supportRoleIds: [TEAM] });
    await set("URGENT");
    expect(notifyBotVerbose.mock.calls[1][1].pingRoleIds).toEqual([]);
    await set("HIGH");
    expect(notifyBotVerbose.mock.calls[2][1].pingRoleIds).toEqual([]);
  });
});

// ─── Находките от ревюто (М29–М32) ───────────────────────────────────────────
const CAT_C = "700000000000000003";
const toPanel = (panelId) => api.post(`/api/tickets/${SID}/${ticket.id}/move`, { panelId });
const toCategory = (categoryId) => api.post(`/api/tickets/${SID}/${ticket.id}/category`, { categoryId });
const inCategory = (data = {}) => prisma.ticket.update({ where: { id: ticket.id }, data: { movedCategoryId: CAT_B, teamRoleIds: [MANAGERS], ...data } });
const SLOW = { botError: "timeout of 45000ms exceeded", botStatus: null, botReason: null, timedOut: true };

describe("М30 — двама местят едновременно: базата не остава с чужд екип", () => {
  it("/escalate, докато таблото мести в категория → остава новият панел; човекът научава", async () => {
    await seed();
    notifyBotVerbose.mockImplementationOnce(async () => {
      await api.post(`/api/bot/ticket/${ticket.id}/escalate`, { newPanelId: other.id, actorId: ADMIN });
      return { ok: true, fromCategoryId: CAT_A, roleIds: [MANAGERS], modRoleIds: [MANAGERS], warnings: [] };
    });
    const r = await toCategory(CAT_B);
    expect([r.status, r.body.code]).toEqual([409, "MOVE_NOT_SAVED"]);
    expect(await row()).toMatchObject({ panelId: other.id, movedCategoryId: null, teamRoleIds: [] });
  });
  it("две /ticket move, чиито записи идват в обратен ред → остава по-новото, закъснелият се отказва", async () => {
    await seed();
    const before = { panelId: panel.id, formId: form.id, movedCategoryId: null };
    expect((await moved({ categoryId: CAT_C, before })).status).toBe(200);
    const late = await moved({ categoryId: CAT_B, before });
    expect([late.status, late.body.code]).toEqual([409, "MOVED_ELSEWHERE"]);
    expect(await row()).toMatchObject({ movedCategoryId: CAT_C });
  });
  it("/escalate, докато таблото мести → закъснелият се отказва, вместо да презапише", async () => {
    await seed();
    const real = appPrisma.panel.findUnique.bind(appPrisma.panel);
    const spy = vi.spyOn(appPrisma.panel, "findUnique").mockImplementationOnce(async (q) => {
      await inCategory(); // между прочитането на тикета и записа
      return real(q);
    });
    const r = await api.post(`/api/bot/ticket/${ticket.id}/escalate`, { newPanelId: other.id, actorId: ADMIN });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    expect([r.status, r.body.code]).toEqual([409, "MOVED_ELSEWHERE"]);
    expect(await row()).toMatchObject({ panelId: panel.id, movedCategoryId: CAT_B });
  });
  it("ботът отказва „Премести в панел“, след като друг вече е местил → по-новото местене остава", async () => {
    await seed();
    notifyBotVerbose.mockImplementationOnce(async () => {
      expect((await moved({ categoryId: CAT_C })).status).toBe(200);
      return { botError: "Missing Permissions", botStatus: 502 };
    });
    expect((await toPanel(other.id)).status).toBe(502);
    expect(await row()).toMatchObject({ movedCategoryId: CAT_C, teamRoleIds: [MANAGERS, BILLING] });
  });
});

describe("М31 — ботът не отговори навреме: това не е отказ", () => {
  it.each([["в панел", () => toPanel(other.id)], ["в категория", () => toCategory(CAT_B)]])("%s → 504 с отделен код; второ опитване довършва", async (_n, go) => {
    await seed();
    notifyBotVerbose.mockResolvedValueOnce(SLOW);
    const r = await go();
    expect([r.status, r.body.code]).toEqual([504, "BOT_TIMEOUT"]);
    expect(await row()).toMatchObject({ panelId: panel.id, formId: form.id, movedCategoryId: null });
    notifyBotVerbose.mockResolvedValueOnce({ ok: true, fromCategoryId: CAT_B, roleIds: [MANAGERS], modRoleIds: [MANAGERS], warnings: [] });
    expect((await go()).status).toBe(200);
    // Местенето прави по заявка на роля → чака по-дълго от другите действия, но под 60-те секунди на nginx.
    for (const [, , opts] of notifyBotVerbose.mock.calls) {
      expect(opts.timeout).toBeGreaterThan(15_000);
      expect(opts.timeout).toBeLessThan(60_000);
    }
  });
});

describe("М29 — преместен тикет се връща в собствения си панел", () => {
  it("таблото: екипът, наблюдателите и категорията са на формата; тя остава на тикета", async () => {
    await seed();
    await prisma.form.update({ where: { id: form.id }, data: { ticketSettings: { ...form.ticketSettings, observerRoleIds: [MEMBERS] } } });
    await inCategory();
    const r = await toPanel(panel.id);
    expect(r.status).toBe(200);
    expect(notifyBotVerbose.mock.calls[0][1]).toMatchObject({
      action: "move", currentPanel: { supportRoleIds: [MANAGERS], categorySynced: true },
      targetPanel: { supportRoleIds: [TEAM], observerRoleIds: [MEMBERS], categoryOpenId: CAT_A },
    });
    expect(await row()).toMatchObject({ panelId: panel.id, formId: form.id, movedCategoryId: null, teamRoleIds: [] });
  });
  it("непреместен тикет → 409, както досега", async () => {
    await seed();
    const r = await toPanel(panel.id);
    expect([r.status, r.body.code]).toEqual([409, "SAME_PANEL"]);
    expect(notifyBotVerbose).not.toHaveBeenCalled();
  });
  it("/escalate към собствения панел пази формата; ботът получава и екипа отпреди местенето", async () => {
    await seed();
    await inCategory();
    const { body } = await api.get(`/api/bot/ticket/by-channel/${CHANNEL}`);
    expect(body.panel).toMatchObject({ supportRoleIds: [MANAGERS], categoryOpenId: CAT_A, homeTeam: { supportRoleIds: [TEAM], observerRoleIds: [] } });
    expect((await api.post(`/api/bot/ticket/${ticket.id}/escalate`, { newPanelId: panel.id, actorId: ADMIN })).status).toBe(200);
    expect(await row()).toMatchObject({ panelId: panel.id, formId: form.id, movedCategoryId: null, teamRoleIds: [] });
  });
});

describe("М32 — дребните от ревюто", () => {
  it("бутон без форма → приоритетът на ПАНЕЛА, не резервният „Нормален“", async () => {
    await seed();
    const low = await prisma.panel.create({ data: { serverId: SID, name: "Нисък", title: "Н", maxOpenPerUser: 10, defaultPriority: "LOW" } });
    const r = await api.post("/api/bot/ticket/create", { serverId: SID, panelId: low.id, creatorId: USER, creatorRoleIds: [VIP], channelId: "800000000000000077" });
    expect(r.status).toBeLessThan(300);
    expect((await prisma.ticket.findFirst({ where: { panelId: low.id } })).priority).toBe("LOW");
  });
  it("екипът не се прочете → грешка ПРЕДИ записа, не за вече станало: приоритетът не е сменен (3.25.0)", async () => {
    await seed();
    const spy = vi.spyOn(appPrisma.form, "findFirst").mockRejectedValue(new Error("db"));
    const r = await api.patch(`/api/tickets/${SID}/${ticket.id}/priority`, { priority: "URGENT" });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    expect(r.status).toBe(500);
    expect((await row()).priority).toBe("NORMAL");
  });
});

// ─── 3.25.0: приоритетът мести тикета (П10, П14, П17) ────────────────────────
describe("П14 — приоритетът от таблото мести тикета", () => {
  const set = (priority) => api.patch(`/api/tickets/${SID}/${ticket.id}/priority`, { priority });
  const done = { ok: true, fromCategoryId: CAT_A, roleIds: [MANAGERS, MEMBERS], modRoleIds: [MANAGERS], warnings: ["private"] };
  const actions = () => notifyBotVerbose.mock.calls.map(([, d]) => d.action);
  const seedWith = async (extra = {}, opts) => {
    await seed(opts);
    await prisma.form.update({ where: { id: form.id }, data: { ticketSettings: { ...form.ticketSettings, priorityCategoryUrgentId: CAT_B, ...extra } } });
  };

  it("първо мести, после тагва; отговорът носи екипа и бележките; одитът казва защо", async () => {
    await seedWith();
    notifyBotVerbose.mockResolvedValueOnce(done);
    const r = await set("URGENT");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ priority: "URGENT", movedCategoryId: CAT_B, move: { ok: true, teamRoleIds: [MANAGERS], warnings: ["private"] } });
    expect(actions()).toEqual(["category", "priority"]);
    expect(notifyBotVerbose.mock.calls[0]).toEqual(["TICKET_MANAGE", expect.objectContaining({
      serverId: SID, channelId: CHANNEL, categoryId: CAT_B, teamRoleIds: [TEAM], creatorId: USER, creatorRemoved: false }), expect.objectContaining({ timeout: 45_000 })]);
    expect(notifyBotVerbose.mock.calls[1][1]).toMatchObject({ pingRoleIds: [MANAGERS] });
    expect(await row()).toMatchObject({ priority: "URGENT", movedCategoryId: CAT_B, teamRoleIds: [MANAGERS] });
    const [log] = await prisma.auditLog.findMany({ where: { action: "TICKET_CATEGORY_MOVED" } });
    expect(log).toMatchObject({ actorId: "u_admin", metadata: { toCategoryId: CAT_B, via: "dashboard", cause: "priority" } });
  });
  it("същият приоритет и приоритет без категория → не мести и няма `move`", async () => {
    await seedWith();
    await prisma.ticket.update({ where: { id: ticket.id }, data: { priority: "URGENT" } });
    for (const p of ["URGENT", "LOW"]) expect((await set(p)).body, p).not.toHaveProperty("move");
    expect(actions()).toEqual(["priority", "priority"]);
  });
  it("махнат отворил → ботът го научава", async () => {
    await seedWith();
    await prisma.ticket.update({ where: { id: ticket.id }, data: { creatorRemoved: true } });
    notifyBotVerbose.mockResolvedValueOnce(done);
    await set("URGENT");
    expect(notifyBotVerbose.mock.calls[0][1]).toMatchObject({ action: "category", creatorRemoved: true });
  });
  it.each([
    ["Discord отказва", { botError: "Missing Permissions" }, "BOT_ACTION_FAILED"],
    ["изтрита категория", { ok: false, code: "BAD_CATEGORY" }, "BAD_CATEGORY"],
    ["пълна категория", { ok: false, code: "CATEGORY_FULL" }, "CATEGORY_FULL"],
    ["ботът не отговори навреме", { botError: "timeout of 45000ms exceeded", timedOut: true }, "BOT_TIMEOUT"],
  ])("%s → приоритетът е записан и обявен, `move` казва защо не е преместен", async (_n, answer, code) => {
    await seedWith();
    notifyBotVerbose.mockResolvedValueOnce(answer);
    const r = await set("URGENT");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ priority: "URGENT", move: { ok: false, code } });
    expect(actions()).toEqual(["category", "priority"]);
    expect(await row()).toMatchObject({ priority: "URGENT", movedCategoryId: null, teamRoleIds: [] });
  });
  it("нишка → само приоритетът, без думи за местене", async () => {
    await seedWith();
    notifyBotVerbose.mockResolvedValueOnce({ ok: false, code: "THREAD" });
    expect((await set("URGENT")).body).not.toHaveProperty("move");
  });
  it("затворен, докато се мести → `MOVED_CLOSED`, без запис на местенето", async () => {
    await seedWith();
    notifyBotVerbose.mockImplementationOnce(async () => {
      await prisma.ticket.update({ where: { id: ticket.id }, data: { status: "CLOSED" } });
      return done;
    });
    expect((await set("URGENT")).body.move).toMatchObject({ ok: false, code: "MOVED_CLOSED" });
    expect(await row()).toMatchObject({ movedCategoryId: null, teamRoleIds: [] });
    expect(actions(), "затворен тикет не тагва никого").toEqual(["category"]);
  });
  it("друг го премести междувременно → `MOVE_NOT_SAVED`, а записът остава неговият", async () => {
    await seedWith();
    notifyBotVerbose.mockImplementationOnce(async () => {
      await prisma.ticket.update({ where: { id: ticket.id }, data: { movedCategoryId: CAT_C, teamRoleIds: [BILLING] } });
      return done;
    });
    expect((await set("URGENT")).body.move).toMatchObject({ ok: false, code: "MOVE_NOT_SAVED" });
    expect(await row()).toMatchObject({ movedCategoryId: CAT_C, teamRoleIds: [BILLING] });
  });
  it("настройките на формата не се прочитат → нищо не е сменено и човекът може да опита пак", async () => {
    await seedWith();
    const spy = vi.spyOn(appPrisma.form, "findFirst").mockRejectedValue(new Error("база"));
    const r = await set("URGENT");
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    expect(r.status).toBe(500);
    expect(await row()).toMatchObject({ priority: "NORMAL", movedCategoryId: null });
    expect(actions()).toEqual([]);
    notifyBotVerbose.mockResolvedValueOnce(done);
    expect((await set("URGENT")).body.move, "вторият опит мести").toMatchObject({ ok: true });
  });
  it("П10: свален на Free → приоритетът и тагът работят, местене няма", async () => {
    await seedWith({}, { plan: "free" });
    const r = await set("URGENT");
    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty("move");
    expect(actions()).toEqual(["priority"]);
    expect(notifyBotVerbose.mock.calls[0][1].pingRoleIds).toEqual([MANAGERS]);
  });
});

describe("П17 — записът от бота", () => {
  it("`cause: priority` влиза в одита, при нов тикет без човек; друга причина се отказва, /ticket move остава без", async () => {
    await seed();
    expect((await moved({ cause: "priority", actorId: null })).status).toBe(200);
    expect((await moved({ cause: "друго" })).status).toBe(400);
    expect((await moved({ categoryId: CAT_C })).status).toBe(200);
    const logs = await prisma.auditLog.findMany({ where: { action: "TICKET_CATEGORY_MOVED" }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => [l.actorId, l.metadata.cause])).toEqual([[null, "priority"], [ADMIN, undefined]]);
  });
});
