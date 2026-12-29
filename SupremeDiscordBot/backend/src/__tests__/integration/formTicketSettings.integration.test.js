// backend/src/__tests__/integration/formTicketSettings.integration.test.js
// Настройките на тикета живеят във ФОРМАТА — жив Postgres (docs/FORM_TICKET_SETTINGS_SPEC.md, К3–К12).
// Заявка на собственика (15.12.2026): „различна форма може да трябва да тагва различни роли“.
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import express from "express";
import request from "supertest";
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";

// Транскриптът се шифрова при затваряне — ключ само за теста, генериран тук.
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || randomBytes(32).toString("hex");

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

const forms = (await import("../../routes/forms.js")).default;
const bot = (await import("../../routes/bot.js")).default;
const tickets = (await import("../../routes/tickets.js")).default;
const { notifyBotVerbose } = await import("../../services/botNotifier.js");
const { listInactivityTargets, listSlaTargets, TICKET_SETTING_KEYS } = await import("../../lib/ticketSettings.js");
const { effectivePremiumWhere } = await import("../../lib/premium.js");
const { deleteFormCascade } = await import("../../lib/formDelete.js");

const app = () => {
  const a = express();
  a.use(express.json());
  a.use("/api/forms", forms);
  a.use("/api/bot", bot);
  a.use("/api/tickets", tickets);
  a.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
  return a;
};

const SID = "555555555555555500";
const OTHER = "555555555555555599";
const USER = "666666666666666601";
const A = "111111111111111111"; // роля на панела
const B = "222222222222222222"; // роля на формата
const C = "333333333333333333"; // таг на формата
const L1 = "700000000000000001"; // лог канал на панела
const T1 = "700000000000000002"; // транскрипт на панела
const T2 = "700000000000000003"; // транскрипт на формата
const CAT = "700000000000000004";

const question = { label: "Какво се случи?", type: "SHORT_TEXT", required: true };

let panel, form, form2, appForm, foreignForm, loose;

async function seed({ plan = "premium" } = {}) {
  await makeServer({ id: SID, isPremium: plan !== "free", plan, planSource: "manual" });
  await makeServer({ id: OTHER });
  await makeUser(USER);
  const mkForm = (serverId, over = {}) => prisma.form.create({
    data: { serverId, name: over.name || "Форма", isApplication: !!over.isApplication, ticketSettings: over.ticketSettings || {}, questions: { create: [{ ...question, order: 0 }] } },
  });
  form = await mkForm(SID, {
    name: "NLR Report",
    ticketSettings: {
      supportRoleIds: [B], pingMode: "CUSTOM", pingRoleIds: [C], maxOpenPerUser: 3, maxOpenPerUserPanel: 1,
      defaultPriority: "HIGH", transcriptChannelId: T2, inactivityCloseHours: 6, slaResolutionMinutes: 60,
      autoCloseOnLeave: true, categoryOpenId: CAT, dmOnOpen: true, dmOnOpenMessage: "Получихме го",
    },
  });
  form2 = await mkForm(SID, { name: "NLR Gang", ticketSettings: { supportRoleIds: [A, B], maxOpenPerUser: 3 } });
  appForm = await mkForm(SID, { name: "Кандидатура", isApplication: true });
  foreignForm = await mkForm(OTHER, { name: "Чужда" });
  loose = await mkForm(SID, { name: "Невързана" });
  panel = await prisma.panel.create({
    data: {
      serverId: SID, name: "Поддръжка", title: "Поддръжка",
      supportRoleIds: [A], welcomeMessage: "от панела", maxOpenPerUser: 1, logChannelId: L1,
      transcriptChannelId: T1, inactivityCloseHours: 24, slaFirstResponseMinutes: 30, autoCloseOnLeave: false,
      buttons: { create: [
        { label: "Докладвай", formId: form.id },
        { label: "Банда", formId: form2.id },
        { label: "Кандидатствай", formId: appForm.id },
        { label: "Директно" },
      ] },
    },
  });
}

const create = (body) => request(app()).post("/api/bot/ticket/create").send({ serverId: SID, panelId: panel.id, creatorId: USER, ...body });
let chan = 800000000000000000n;
const nextChannel = () => String(++chan);

beforeEach(async () => { await resetDb(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("К3 — API на формите пази ticketSettings", () => {
  beforeEach(() => seed());

  it("POST записва настройките; GET ги връща", async () => {
    const r = await request(app()).post(`/api/forms/${SID}`).send({
      name: "Нова", questions: [question],
      ticketSettings: { supportRoleIds: [B], pingMode: "NONE", categoryOpenId: "", welcomeMessage: "Здрасти" },
    });
    expect(r.status).toBe(201);
    const row = await prisma.form.findUnique({ where: { id: r.body.id } });
    expect(row.ticketSettings).toMatchObject({ supportRoleIds: [B], pingMode: "NONE", categoryOpenId: null, welcomeMessage: "Здрасти" });
  });

  it("PUT без ticketSettings не ги пипа; PUT с непълни сменя само подадените ключове", async () => {
    let r = await request(app()).put(`/api/forms/${SID}/${form.id}`).send({ name: "NLR Report 2" });
    expect(r.status).toBe(200);
    let row = await prisma.form.findUnique({ where: { id: form.id } });
    expect(row.ticketSettings.supportRoleIds).toEqual([B]);
    r = await request(app()).put(`/api/forms/${SID}/${form.id}`).send({ ticketSettings: { supportRoleIds: [A] } });
    expect(r.status).toBe(200);
    row = await prisma.form.findUnique({ where: { id: form.id } });
    // Ревю на Кодаджията: непълен обект нулираше останалите 28 ключа.
    expect(row.ticketSettings).toMatchObject({ supportRoleIds: [A], pingMode: "CUSTOM", pingRoleIds: [C], defaultPriority: "HIGH", transcriptChannelId: T2, inactivityCloseHours: 6 });
  });

  it("невалидни настройки → 400 и нищо не се записва", async () => {
    const r = await request(app()).put(`/api/forms/${SID}/${form.id}`).send({ ticketSettings: { pingRoleIds: ["@everyone"] } });
    expect(r.status).toBe(400);
    const row = await prisma.form.findUnique({ where: { id: form.id } });
    expect(row.ticketSettings.pingRoleIds).toEqual([C]);
  });
});

describe("К3 — премиум ключове на безплатен сървър", () => {
  beforeEach(() => seed({ plan: "free" }));

  it("нов премиум ключ → 403", async () => {
    const r = await request(app()).put(`/api/forms/${SID}/${form2.id}`).send({ ticketSettings: { supportRoleIds: [A], feedbackEnabled: true } });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("PREMIUM_REQUIRED");
  });

  it("П10: категория на приоритет без Premium → 403 при запис и при нова форма, без нищо записано", async () => {
    const ticketSettings = { supportRoleIds: [A], priorityCategoryUrgentId: "700000000000000001" };
    const put = await request(app()).put(`/api/forms/${SID}/${form2.id}`).send({ ticketSettings });
    const post = await request(app()).post(`/api/forms/${SID}`).send({ name: "Нова", questions: [{ label: "Защо?", type: "SHORT_TEXT", order: 0 }], ticketSettings });
    for (const r of [put, post]) { expect(r.status).toBe(403); expect(r.body.code).toBe("PREMIUM_REQUIRED"); }
    expect((await prisma.form.findUnique({ where: { id: form2.id } })).ticketSettings?.priorityCategoryUrgentId ?? null).toBeNull();
    expect(await prisma.form.count({ where: { serverId: SID, name: "Нова" } })).toBe(0);
  });

  it("стар, непроменен премиум ключ (от платения период) не блокира записа", async () => {
    const stored = (await prisma.form.findUnique({ where: { id: form.id } })).ticketSettings;
    const r = await request(app()).put(`/api/forms/${SID}/${form.id}`).send({ ticketSettings: { ...stored, supportRoleIds: [A] } });
    expect(r.status).toBe(200);
  });
});

describe("К4 — GET /api/bot/panel/:id носи нормализираните настройки на формата", () => {
  it("premium: всички ключове, стойностите на формата, резервен лог канал от сървъра", async () => {
    await seed();
    await prisma.server.update({ where: { id: SID }, data: { logChannelId: "700000000000000009" } });
    const r = await request(app()).get(`/api/bot/panel/${panel.id}`).query({ serverId: SID });
    expect(r.status).toBe(200);
    const s = r.body.buttons.find((b) => b.formId === form.id).form.ticketSettings;
    expect(Object.keys(s).sort()).toEqual([...TICKET_SETTING_KEYS].sort());
    expect(s).toMatchObject({ supportRoleIds: [B], pingMode: "CUSTOM", pingRoleIds: [C], dmOnOpen: true, logChannelId: "700000000000000009" });
  });

  it("free: премиум ключовете на формата са изчистени", async () => {
    await seed({ plan: "free" });
    const r = await request(app()).get(`/api/bot/panel/${panel.id}`).query({ serverId: SID });
    const s = r.body.buttons.find((b) => b.formId === form.id).form.ticketSettings;
    expect(s).toMatchObject({ dmOnOpen: false, dmOnOpenMessage: null, inactivityCloseHours: null, autoCloseOnLeave: false, supportRoleIds: [B] });
  });
});

describe("К5/К6 — създаване и предварителна проверка с formId", () => {
  beforeEach(() => seed());

  it("записва formId; приоритетът е на формата", async () => {
    const r = await create({ formId: form.id, channelId: nextChannel() });
    expect(r.status).toBe(200);
    const t = await prisma.ticket.findUnique({ where: { id: r.body.id } });
    expect(t.formId).toBe(form.id);
    expect(t.priority).toBe("HIGH");
  });

  it("лимитът е на формата: панелът казва 1, формата 3; „на тази форма“ брои по formId", async () => {
    expect((await create({ formId: form.id, channelId: nextChannel() })).status).toBe(200);
    // Втори от СЪЩАТА форма → „на тази форма“ = 1
    const same = await create({ formId: form.id, channelId: nextChannel() });
    expect(same.status).toBe(429);
    expect(same.body.code).toBe("PANEL_LIMIT_REACHED");
    const pre = await request(app()).get("/api/bot/ticket/precheck").query({ serverId: SID, panelId: panel.id, creatorId: USER, formId: form.id });
    expect(pre.body).toMatchObject({ allowed: false, code: "PANEL_LIMIT_REACHED" });
    // Друга форма в същия панел (общ таван 3) → минава, въпреки че панелът казва 1
    expect((await create({ formId: form2.id, channelId: nextChannel() })).status).toBe(200);
    // Бутон без форма → колоните на панела (1) → отказ
    const direct = await create({ channelId: nextChannel() });
    expect(direct.status).toBe(429);
    expect(direct.body.code).toBe("MAX_TICKETS_REACHED");
  });

  it("чужда форма, кандидатура или форма извън този панел → 404 FORM_NOT_FOUND, нищо не се създава", async () => {
    for (const id of [foreignForm.id, appForm.id, loose.id, "nope"]) {
      const r = await create({ formId: id, channelId: nextChannel() });
      expect(r.status, id).toBe(404);
      expect(r.body.code).toBe("FORM_NOT_FOUND");
      const pre = await request(app()).get("/api/bot/ticket/precheck").query({ serverId: SID, panelId: panel.id, creatorId: USER, formId: id });
      expect(pre.status, id).toBe(404);
    }
    expect(await prisma.ticket.count()).toBe(0);
  });
});

describe("К7/К10 — тикетът носи настройките на формата през целия си живот", () => {
  beforeEach(() => seed());

  it("by-channel: настройките на формата; без formId — на панела", async () => {
    const fc = nextChannel(); const dc = nextChannel();
    await create({ formId: form.id, channelId: fc });
    await prisma.ticket.create({ data: { serverId: SID, panelId: panel.id, creatorId: USER, channelId: dc } });
    const f = (await request(app()).get(`/api/bot/ticket/by-channel/${fc}`)).body.panel;
    expect(f).toMatchObject({ id: panel.id, formId: form.id, supportRoleIds: [B], pingRoleIds: [C], categoryId: CAT, welcomeMessage: null, logChannelId: null });
    const d = (await request(app()).get(`/api/bot/ticket/by-channel/${dc}`)).body.panel;
    expect(d).toMatchObject({ id: panel.id, supportRoleIds: [A], welcomeMessage: "от панела", logChannelId: L1 });
    expect(d.formId).toBeUndefined();
  });

  it("изтрита форма → тикетът пада на панела", async () => {
    const fc = nextChannel();
    await create({ formId: form.id, channelId: fc });
    await deleteFormCascade(form.id);
    const t = await prisma.ticket.findFirst({ where: { channelId: fc } });
    expect(t.formId).toBeNull();
    const p = (await request(app()).get(`/api/bot/ticket/by-channel/${fc}`)).body.panel;
    expect(p.supportRoleIds).toEqual([A]);
  });

  it("затваряне: транскрипт каналът е на формата", async () => {
    const r = await create({ formId: form.id, channelId: nextChannel() });
    const c = await request(app()).post(`/api/bot/ticket/${r.body.id}/close`).send({ serverId: SID, closedById: USER });
    expect(c.status).toBe(200);
    expect(c.body.transcriptChannelId).toBe(T2);
    expect(c.body.panel.supportRoleIds).toEqual([B]);
  });
});

describe("К8 — напускане: autoCloseOnLeave по формата", () => {
  it("premium: формата казва да, панелът не; free → не", async () => {
    await seed();
    await create({ formId: form.id, channelId: nextChannel() });
    let r = await request(app()).get(`/api/bot/user/${USER}/open-tickets/${SID}`);
    expect(r.body[0].panel.autoCloseOnLeave).toBe(true);
    await prisma.server.update({ where: { id: SID }, data: { isPremium: false, plan: "free" } });
    r = await request(app()).get(`/api/bot/user/${USER}/open-tickets/${SID}`);
    expect(r.body[0].panel.autoCloseOnLeave).toBe(false);
  });
});

describe("К9 — планировчикът: всеки тикет по своите настройки, без двойна обработка", () => {
  beforeEach(() => seed());

  it("неактивност: панелът — само тикети без formId; формата — само своите", async () => {
    const direct = await prisma.ticket.create({ data: { serverId: SID, panelId: panel.id, creatorId: USER, channelId: nextChannel() } });
    const fromForm = await prisma.ticket.create({ data: { serverId: SID, panelId: panel.id, formId: form.id, creatorId: USER, channelId: nextChannel() } });
    const targets = await listInactivityTargets(prisma, effectivePremiumWhere());
    const byHours = Object.fromEntries(targets.map((t) => [t.hours, t]));
    expect(Object.keys(byHours).sort()).toEqual(["24", "6"]);
    const ids = async (t) => (await prisma.ticket.findMany({ where: t.where, select: { id: true } })).map((x) => x.id);
    expect(await ids(byHours[24])).toEqual([direct.id]);
    expect(await ids(byHours[6])).toEqual([fromForm.id]);
  });

  it("SLA: формата има само resolution; панелът — само first response", async () => {
    for (const formId of [form.id, form2.id]) {
      await prisma.ticket.create({ data: { serverId: SID, panelId: panel.id, formId, creatorId: USER, channelId: nextChannel() } });
    }
    const targets = await listSlaTargets(prisma, effectivePremiumWhere());
    const p = targets.find((t) => t.where.panelId === panel.id);
    const f = targets.find((t) => t.where.formId === form.id);
    expect(p).toMatchObject({ firstResponseMinutes: 30, resolutionMinutes: null, name: "Поддръжка", where: { panelId: panel.id, formId: null } });
    expect(f).toMatchObject({ firstResponseMinutes: null, resolutionMinutes: 60, name: "NLR Report" });
    expect(targets.filter((t) => t.where.formId === form2.id)).toEqual([]);
  });

  it("форма без незатворен тикет не се зарежда (планировчикът няма какво да гледа там)", async () => {
    const t = await prisma.ticket.create({ data: { serverId: SID, panelId: panel.id, formId: form.id, creatorId: USER, channelId: nextChannel() } });
    expect((await listInactivityTargets(prisma, effectivePremiumWhere())).some((x) => x.where.formId === form.id)).toBe(true);
    await prisma.ticket.update({ where: { id: t.id }, data: { status: "CLOSED" } });
    expect((await listInactivityTargets(prisma, effectivePremiumWhere())).some((x) => x.where.formId === form.id)).toBe(false);
    expect((await listSlaTargets(prisma, effectivePremiumWhere())).some((x) => x.where.formId === form.id)).toBe(false);
  });

  it("форма, сменена на кандидатура след отварянето: тикетите ѝ не изпадат", async () => {
    const t = await prisma.ticket.create({ data: { serverId: SID, panelId: panel.id, formId: form.id, creatorId: USER, channelId: nextChannel() } });
    await prisma.form.update({ where: { id: form.id }, data: { isApplication: true } });
    const inact = (await listInactivityTargets(prisma, effectivePremiumWhere())).find((x) => x.where.formId === form.id);
    expect(inact).toMatchObject({ hours: 6 });
    expect((await prisma.ticket.findMany({ where: inact.where, select: { id: true } })).map((x) => x.id)).toEqual([t.id]);
    const sla = (await listSlaTargets(prisma, effectivePremiumWhere())).find((x) => x.where.formId === form.id);
    expect(sla).toMatchObject({ resolutionMinutes: 60 });
  });

  it("free сървър → нито една цел", async () => {
    await prisma.server.update({ where: { id: SID }, data: { isPremium: false, plan: "free" } });
    expect(await listInactivityTargets(prisma, effectivePremiumWhere())).toEqual([]);
    expect(await listSlaTargets(prisma, effectivePremiumWhere())).toEqual([]);
  });
});

describe("К11 — /escalate към друг панел чисти formId", () => {
  it("тикетът минава изцяло под новия панел", async () => {
    await seed();
    const other = await prisma.panel.create({ data: { serverId: SID, name: "Ескалация", title: "Е", supportRoleIds: [C] } });
    const r = await create({ formId: form.id, channelId: nextChannel() });
    const e = await request(app()).post(`/api/bot/ticket/${r.body.id}/escalate`).send({ newPanelId: other.id, actorId: USER });
    expect(e.status).toBe(200);
    const t = await prisma.ticket.findUnique({ where: { id: r.body.id } });
    expect(t).toMatchObject({ panelId: other.id, formId: null });
  });
});

describe("К11 — „Премести“ в таблото", () => {
  let other, ticketId;
  beforeEach(async () => {
    await seed();
    other = await prisma.panel.create({ data: { serverId: SID, name: "Ескалация", title: "Е", supportRoleIds: [C] } });
    ticketId = (await create({ formId: form.id, channelId: nextChannel() })).body.id;
    notifyBotVerbose.mockClear();
  });

  it("сегашният екип и категорията са на формата; formId се чисти", async () => {
    const m = await request(app()).post(`/api/tickets/${SID}/${ticketId}/move`).send({ panelId: other.id });
    expect(m.status).toBe(200);
    const call = notifyBotVerbose.mock.calls.find(([type]) => type === "TICKET_MANAGE");
    expect(call[1]).toMatchObject({
      action: "move",
      currentPanel: { supportRoleIds: [B], categoryOpenId: CAT },
      targetPanel: { supportRoleIds: [C] },
    });
    expect(await prisma.ticket.findUnique({ where: { id: ticketId } })).toMatchObject({ panelId: other.id, formId: null });
  });

  it("Discord отказва → панелът и формата се връщат", async () => {
    notifyBotVerbose.mockResolvedValueOnce({ botError: "Missing Permissions" });
    const m = await request(app()).post(`/api/tickets/${SID}/${ticketId}/move`).send({ panelId: other.id });
    expect(m.status).toBe(502);
    expect(await prisma.ticket.findUnique({ where: { id: ticketId } })).toMatchObject({ panelId: panel.id, formId: form.id });
  });
});

describe("К4 — GET /api/bot/server/:id носи нормализираните настройки и в server.forms", () => {
  it("free: всички ключове, премиум ключовете изчистени", async () => {
    await seed({ plan: "free" });
    const r = await request(app()).get(`/api/bot/server/${SID}`);
    expect(r.status).toBe(200);
    const f = r.body.forms.find((x) => x.id === form.id);
    expect(Object.keys(f.ticketSettings).sort()).toEqual([...TICKET_SETTING_KEYS].sort());
    expect(f.ticketSettings).toMatchObject({ supportRoleIds: [B], inactivityCloseHours: null, autoCloseOnLeave: false, dmOnOpen: false });
  });
});

describe("К12 — миграцията v60 копира настройките на панела във формите", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const migDir = join(here, "../../../prisma/migrations");
  const dir = readdirSync(migDir).find((d) => /_v60_form_ticket_settings$/.test(d));
  const sql = readFileSync(join(migDir, dir, "migration.sql"), "utf8");
  const copy = sql.split("-- BEGIN COPY")[1]?.split("-- END COPY")[0];

  it("миграцията има обособена стъпка за копиране", () => {
    expect(dir).toBeTruthy();
    expect(copy && copy.trim().length).toBeTruthy();
  });

  it("бутон към форма на друг сървър (стар ред отпреди F6) не изнася настройки натам", async () => {
    await makeServer({ id: SID });
    await makeServer({ id: OTHER });
    const victim = await prisma.form.create({ data: { serverId: OTHER, name: "Чужда" } });
    await prisma.panel.create({
      data: {
        serverId: SID, name: "Атакуващ", title: "А", createdAt: new Date("2025-01-01T00:00:00Z"),
        supportRoleIds: [A], welcomeMessage: "чужд текст", buttons: { create: [{ label: "x", formId: victim.id }] },
      },
    });
    await prisma.$executeRawUnsafe(copy);
    expect((await prisma.form.findUnique({ where: { id: victim.id } })).ticketSettings).toEqual({});
  });

  it("най-старият панел печели; categoryId е резервен; празното не се записва; невързаната форма остава {}", async () => {
    await makeServer({ id: SID });
    const f = await prisma.form.create({ data: { serverId: SID, name: "Обща" } });
    const lone = await prisma.form.create({ data: { serverId: SID, name: "Сама" } });
    await prisma.panel.create({
      data: {
        serverId: SID, name: "Стар", title: "С", createdAt: new Date("2026-01-01T00:00:00Z"),
        supportRoleIds: [A], categoryId: CAT, categoryOpenId: null, pingMode: "CUSTOM", pingRoleIds: [C],
        defaultPriority: "URGENT", inactivityCloseHours: 12, welcomeMessage: null, closeAskEnabled: false,
        buttons: { create: [{ label: "x", formId: f.id }] },
      },
    });
    await prisma.panel.create({
      data: {
        serverId: SID, name: "Нов", title: "Н", createdAt: new Date("2026-06-01T00:00:00Z"),
        supportRoleIds: [B], buttons: { create: [{ label: "y", formId: f.id }] },
      },
    });
    await prisma.$executeRawUnsafe(copy);
    const got = (await prisma.form.findUnique({ where: { id: f.id } })).ticketSettings;
    expect(got).toMatchObject({
      supportRoleIds: [A], categoryOpenId: CAT, pingMode: "CUSTOM", pingRoleIds: [C],
      defaultPriority: "URGENT", inactivityCloseHours: 12, closeAskEnabled: false,
      maxOpenPerUser: 1, namingTemplate: "ticket-{username}", counterPadding: 4,
    });
    expect(got).not.toHaveProperty("welcomeMessage");
    expect(got).not.toHaveProperty("categoryId");
    expect(got).not.toHaveProperty("ticketCounter");
    for (const k of Object.keys(got)) expect(TICKET_SETTING_KEYS, k).toContain(k);
    expect((await prisma.form.findUnique({ where: { id: lone.id } })).ticketSettings).toEqual({});
  });
});
