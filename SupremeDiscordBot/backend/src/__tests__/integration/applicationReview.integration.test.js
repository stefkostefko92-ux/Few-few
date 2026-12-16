// backend/src/__tests__/integration/applicationReview.integration.test.js
// Съобщението за преглед като в Appy + напомняне за нерешени кандидатури — жив Postgres
// (docs/APPLICATION_REVIEW_SPEC.md, А7–А10; 3.14.1 — историята само по формата). Собственикът: „we should have the possibility to tag a
// certain role if a decision hasn't been taken in a certain time, so no application gets forgotten“.
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import express from "express";
import request from "supertest";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";

vi.mock("../../middleware/auth.js", () => ({
  requireAuth: (req, _res, next) => { req.user = { id: "u_admin", username: "admin" }; next(); },
  loadUser: (_req, _res, next) => next(),
  requireServerAdmin: (_req, _res, next) => next(),
  requireBotSecret: (_req, _res, next) => next(),
}));
vi.mock("../../services/botNotifier.js", () => ({
  notifyBot: vi.fn(async () => ({ ok: true })),
  notifyBotVerbose: vi.fn(async () => ({ ok: true })),
  dmUser: vi.fn(async () => ({ ok: true })),
}));
vi.mock("../../services/webhooks.js", async (orig) => ({ ...(await orig()), fireWebhooks: vi.fn(async () => undefined) }));

const forms = (await import("../../routes/forms.js")).default;
const bot = (await import("../../routes/bot.js")).default;
const { notifyBot } = await import("../../services/botNotifier.js");
const { runApplicationReminders, MAX_REMINDERS } = await import("../../lib/applicationReminders.js");

const app = () => {
  const a = express();
  a.use(express.json());
  a.use("/api/forms", forms);
  a.use("/api/bot", bot);
  a.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
  return a;
};

const SID = "555555555555555510";
const OTHER = "555555555555555519";
const USER = "666666666666666611";
const OTHER_USER = "666666666666666612";
const ROLE = "111111111111111110";
const HOUR = 3600 * 1000;

beforeEach(async () => {
  await resetDb();
  vi.mocked(notifyBot).mockReset();
  vi.mocked(notifyBot).mockResolvedValue({ ok: true });
  await makeServer({ id: SID });
  await makeServer({ id: OTHER });
  await makeUser(USER);
  await makeUser(OTHER_USER);
});
afterAll(async () => { await prisma.$disconnect(); });

const mkForm = (serverId, over = {}) => prisma.form.create({
  data: { serverId, name: "Whitelist", isApplication: true, reviewChannelId: "777777777777777710", ...over },
});
const mkApp = (form, over = {}) => prisma.application.create({
  data: {
    serverId: form.serverId, formId: form.id, userId: USER, answers: {},
    reviewChannelId: form.reviewChannelId, reviewMessageId: "888888888888888810", ...over,
  },
});
const reminders = () => vi.mocked(notifyBot).mock.calls.filter(([ev]) => ev === "APPLICATION_REMINDER");

describe("А8 — настройката на напомнянето във формата", () => {
  const body = (over = {}) => ({
    name: "Whitelist", isApplication: true, questions: [{ label: "Q", type: "SHORT_TEXT", required: true, order: 0 }], ...over,
  });
  it("записва роли и часове; празно → изключено", async () => {
    const r = await request(app()).post(`/api/forms/${SID}`).send(body({ reminderRoleIds: [ROLE], reminderAfterHours: 24 }));
    expect(r.status).toBe(201);
    const f = await prisma.form.findUnique({ where: { id: r.body.id } });
    expect(f).toMatchObject({ reminderRoleIds: [ROLE], reminderAfterHours: 24 });
    const off = await request(app()).put(`/api/forms/${SID}/${f.id}`).send({ reminderAfterHours: null, reminderRoleIds: [] });
    expect(off.status).toBe(200);
    expect(await prisma.form.findUnique({ where: { id: f.id } })).toMatchObject({ reminderRoleIds: [], reminderAfterHours: null });
  });
  it("часове извън 1–720 или роля, която не е snowflake → 400", async () => {
    for (const bad of [{ reminderAfterHours: 0 }, { reminderAfterHours: 721 }, { reminderAfterHours: 1.5 }, { reminderRoleIds: ["@everyone"] }]) {
      const r = await request(app()).post(`/api/forms/${SID}`).send(body(bad));
      expect(r.status, JSON.stringify(bad)).toBe(400);
    }
  });
});

describe("А9/А10 — напомнянето тагва ролите, докато няма решение", () => {
  it("чакаща над N часа → едно напомняне с ролите, канала и съобщението ѝ", async () => {
    const f = await mkForm(SID, { reminderRoleIds: [ROLE], reminderAfterHours: 24 });
    const a = await mkApp(f, { createdAt: new Date(Date.now() - 25 * HOUR) });
    await runApplicationReminders(new Date());
    expect(reminders()).toHaveLength(1);
    expect(reminders()[0][1]).toMatchObject({
      serverId: SID, channelId: f.reviewChannelId, messageId: a.reviewMessageId, roleIds: [ROLE],
      applicantId: USER, formName: "Whitelist", reminder: 1, max: MAX_REMINDERS,
    });
    expect(await prisma.application.findUnique({ where: { id: a.id } })).toMatchObject({ remindersSent: 1 });
  });
  it("второ минаване веднага → нищо; след още N часа → второ напомняне", async () => {
    const f = await mkForm(SID, { reminderRoleIds: [ROLE], reminderAfterHours: 24 });
    await mkApp(f, { createdAt: new Date(Date.now() - 25 * HOUR) });
    const now = Date.now();
    await runApplicationReminders(new Date(now));
    await runApplicationReminders(new Date(now + 60 * 1000));
    expect(reminders()).toHaveLength(1);
    await runApplicationReminders(new Date(now + 25 * HOUR));
    expect(reminders()).toHaveLength(2);
    expect(reminders()[1][1]).toMatchObject({ reminder: 2 });
  });
  it(`най-много ${3} напомняния`, async () => {
    const f = await mkForm(SID, { reminderRoleIds: [ROLE], reminderAfterHours: 1 });
    await mkApp(f, { createdAt: new Date(Date.now() - 2 * HOUR) });
    const t0 = Date.now();
    for (let i = 0; i < 6; i++) await runApplicationReminders(new Date(t0 + i * 2 * HOUR));
    expect(MAX_REMINDERS).toBe(3);
    expect(reminders()).toHaveLength(3);
  });
  it("решена, неизтекла, без роли или без часове → нищо", async () => {
    const on = await mkForm(SID, { reminderRoleIds: [ROLE], reminderAfterHours: 24 });
    await mkApp(on, { status: "APPROVED", createdAt: new Date(Date.now() - 48 * HOUR) });
    await mkApp(on, { createdAt: new Date(Date.now() - 2 * HOUR) });
    const noRoles = await mkForm(SID, { reminderRoleIds: [], reminderAfterHours: 24 });
    await mkApp(noRoles, { createdAt: new Date(Date.now() - 48 * HOUR) });
    const noHours = await mkForm(SID, { reminderRoleIds: [ROLE], reminderAfterHours: null });
    await mkApp(noHours, { createdAt: new Date(Date.now() - 48 * HOUR) });
    await runApplicationReminders(new Date());
    expect(reminders()).toHaveLength(0);
  });
  it("ботът не отговаря → записът се връща и следващото минаване опитва пак", async () => {
    const f = await mkForm(SID, { reminderRoleIds: [ROLE], reminderAfterHours: 24 });
    const a = await mkApp(f, { createdAt: new Date(Date.now() - 25 * HOUR) });
    vi.mocked(notifyBot).mockResolvedValueOnce(null);
    await runApplicationReminders(new Date());
    expect(await prisma.application.findUnique({ where: { id: a.id } })).toMatchObject({ remindersSent: 0, lastRemindedAt: null });
    await runApplicationReminders(new Date(Date.now() + 5 * 60 * 1000));
    expect(reminders()).toHaveLength(2);
    expect(await prisma.application.findUnique({ where: { id: a.id } })).toMatchObject({ remindersSent: 1 });
    // Ревю на Кодаджията: ботът може да е пратил, но да е отговорил късно. Повторният опит носи
    // СЪЩИЯ id и номер — ботът разпознава вече пратеното и не тагва втори път (таванът издържа).
    expect(reminders()[0][1]).toMatchObject({ applicationId: a.id, reminder: 1 });
    expect(reminders()[1][1]).toMatchObject({ applicationId: a.id, reminder: 1 });
  });
  it("едно минаване праща най-много `budget` напомняния; останалите — при следващото", async () => {
    const f = await mkForm(SID, { reminderRoleIds: [ROLE], reminderAfterHours: 1 });
    for (let i = 0; i < 3; i++) await mkApp(f, { createdAt: new Date(Date.now() - (5 + i) * HOUR) });
    expect(await runApplicationReminders(new Date(), { budget: 2 })).toBe(2);
    expect(reminders()).toHaveLength(2);
    expect(await runApplicationReminders(new Date(Date.now() + 60 * 1000), { budget: 2 })).toBe(1);
    expect(new Set(reminders().map(([, d]) => d.applicationId)).size).toBe(3);
  });
  it("трайна пречка (ботът: няма канал) → броено, без повторение веднага", async () => {
    const f = await mkForm(SID, { reminderRoleIds: [ROLE], reminderAfterHours: 24 });
    const a = await mkApp(f, { createdAt: new Date(Date.now() - 25 * HOUR) });
    vi.mocked(notifyBot).mockResolvedValueOnce({ ok: false, reason: "channel not found" });
    await runApplicationReminders(new Date());
    await runApplicationReminders(new Date(Date.now() + 5 * 60 * 1000));
    expect(reminders()).toHaveLength(1);
    expect(await prisma.application.findUnique({ where: { id: a.id } })).toMatchObject({ remindersSent: 1 });
  });
  it("кандидатура без съобщение за преглед (няма канал) → не се напомня", async () => {
    const f = await mkForm(SID, { reminderRoleIds: [ROLE], reminderAfterHours: 24 });
    await mkApp(f, { reviewChannelId: null, reviewMessageId: null, createdAt: new Date(Date.now() - 25 * HOUR) });
    await runApplicationReminders(new Date());
    expect(reminders()).toHaveLength(0);
  });
});

describe("А7 — историята на човека, само в тази форма и в този сървър (3.14.1)", () => {
  it("връща неговите кандидатури в СЪЩАТА форма (най-новата първа), брои по статус; без друга форма, чужд сървър и чужд човек", async () => {
    // Собственикът (16.12.2026): „Да остане причината задължителна и да показва само в текущата форма.“
    const f = await mkForm(SID);
    const f2 = await mkForm(SID, { name: "Staff" });
    const old = await mkApp(f, { status: "DENIED", reviewerId: "999999999999999910", reviewNote: "Не сега", createdAt: new Date(Date.now() - 72 * HOUR) });
    const otherForm = await mkApp(f2, { status: "APPROVED", createdAt: new Date(Date.now() - 48 * HOUR) });
    await mkApp(f, { status: "APPROVED", createdAt: new Date(Date.now() - 24 * HOUR) });
    const cur = await mkApp(f, { createdAt: new Date() });
    await mkApp(f, { userId: OTHER_USER });
    const foreign = await mkForm(OTHER);
    await mkApp(foreign);
    const r = await request(app()).get(`/api/bot/application/${cur.id}/history`).query({ serverId: SID });
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(3);
    expect(r.body.counts).toEqual({ PENDING: 1, APPROVED: 1, DENIED: 1 });
    expect(r.body.items.map((i) => i.id)[0]).toBe(cur.id);
    expect(r.body.items.map((i) => i.id)).not.toContain(otherForm.id);
    expect(r.body.items.map((i) => i.formName)).toEqual(["Whitelist", "Whitelist", "Whitelist"]);
    expect(r.body.items.at(-1)).toMatchObject({ id: old.id, status: "DENIED", reviewerId: "999999999999999910", reviewNote: "Не сега" });
  });
  it("кандидатура в другата форма вижда само своята форма", async () => {
    const f = await mkForm(SID);
    const f2 = await mkForm(SID, { name: "Staff" });
    await mkApp(f, { status: "DENIED", createdAt: new Date(Date.now() - 72 * HOUR) });
    const staff = await mkApp(f2, { createdAt: new Date() });
    const r = await request(app()).get(`/api/bot/application/${staff.id}/history`).query({ serverId: SID });
    expect(r.body.total).toBe(1);
    expect(r.body.items.map((i) => i.id)).toEqual([staff.id]);
  });
  it("кандидатура от друг сървър → 404; лош serverId → 400", async () => {
    const foreign = await mkForm(OTHER);
    const a = await mkApp(foreign);
    expect((await request(app()).get(`/api/bot/application/${a.id}/history`).query({ serverId: SID })).status).toBe(404);
    expect((await request(app()).get(`/api/bot/application/${a.id}/history`).query({ serverId: "x" })).status).toBe(400);
  });
});
