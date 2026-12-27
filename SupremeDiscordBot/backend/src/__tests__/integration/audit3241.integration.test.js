// backend/src/__tests__/integration/audit3241.integration.test.js
// 3.24.1 — находките от проверката на 3.24.0 срещу ЖИВ Postgres: тикет, който се променя между прочита и записа,
// и временна роля, чието потвърждение се е изгубило.
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import express from "express";
import request from "supertest";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";
import { prisma as appPrisma } from "../../lib/prisma.js";

vi.mock("../../middleware/auth.js", () => {
  const pass = (_req, _res, next) => next();
  return { requireAuth: (req, _res, next) => { req.user = { id: "u_admin", username: "admin" }; next(); }, loadUser: pass, requireServerAdmin: pass, requireServerMember: pass, requireBotSecret: pass };
});
const dm = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock("../../services/botNotifier.js", () => ({
  notifyBot: vi.fn(async () => null), notifyBotVerbose: vi.fn(async () => ({ ok: true })), dmUser: dm, reconcileWhitelabel: vi.fn(),
}));
vi.mock("../../services/webhooks.js", async (orig) => ({ ...(await orig()), fireWebhooks: vi.fn(async () => undefined) }));
process.env.DISCORD_SKU_PREMIUM = "sku_prem";
process.env.DISCORD_SKU_WHITELABEL = "sku_wl";

const { notifyBotVerbose } = await import("../../services/botNotifier.js");
const lib = await import("../../lib/tempRoles.js");
const app = express().use(express.json());
app.use("/api/bot", (await import("../../routes/bot_temp_roles.js")).default);
app.use("/api/bot", (await import("../../routes/bot.js")).default);
app.use("/api/tickets", (await import("../../routes/tickets.js")).default);
app.use("/api/discord", (await import("../../routes/discordEntitlements.js")).default);
app.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
const api = { post: (u, b) => request(app).post(u).send(b), patch: (u, b) => request(app).patch(u).send(b) };

const SID = "555555555555555500", USER = "666666666666666601", ADMIN = "666666666666666602", OWNER = "666666666666666603";
const TEAM = "111111111111111111", MANAGERS = "222222222222222222", BILLING = "333333333333333333", ROLE = "323456789012345678";
const CAT_B = "700000000000000002", CHANNEL = "800000000000000001";
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const ago = (ms) => new Date(Date.now() - ms), ahead = (ms) => new Date(Date.now() + ms);

let panel, other, form, ticket;
beforeEach(async () => {
  await resetDb();
  vi.clearAllMocks();
  notifyBotVerbose.mockResolvedValue({ ok: true });
  dm.mockResolvedValue({ ok: true });
  for (const u of [USER, ADMIN, OWNER, "u_admin"]) await makeUser(u);
  await makeServer({ id: SID, name: "Сървър", ownerId: OWNER, isPremium: true, plan: "premium", planSource: "manual", stickyRolesEnabled: true });
  form = await prisma.form.create({ data: { serverId: SID, name: "Помощ", ticketSettings: { supportRoleIds: [TEAM], priorityPingUrgentRoleIds: [MANAGERS] } } });
  panel = await prisma.panel.create({ data: { serverId: SID, name: "Панел", title: "П", supportRoleIds: [TEAM] } });
  other = await prisma.panel.create({ data: { serverId: SID, name: "Друг", title: "Д", supportRoleIds: [BILLING] } });
  ticket = await prisma.ticket.create({ data: { serverId: SID, panelId: panel.id, formId: form.id, creatorId: USER, channelId: CHANNEL, number: 1 } });
});
afterEach(() => { vi.restoreAllMocks(); });
afterAll(async () => { await prisma.$disconnect(); });

const row = () => prisma.ticket.findUnique({ where: { id: ticket.id } });
const setStatus = (status) => prisma.ticket.update({ where: { id: ticket.id }, data: { status } });
const audits = (action) => prisma.auditLog.count({ where: { action } });

describe("„Премести в панел“, докато някой затваря тикета", () => {
  const move = (panelId) => api.post(`/api/tickets/${SID}/${ticket.id}/move`, { panelId });
  it("затворен, докато ботът мести → човекът научава; записът остава на стария панел", async () => {
    notifyBotVerbose.mockImplementationOnce(async () => { await setStatus("CLOSED"); return { ok: true, warnings: [] }; });
    const r = await move(other.id);
    expect([r.status, r.body.code]).toEqual([409, "MOVED_CLOSED"]);
    expect(await row()).toMatchObject({ status: "CLOSED", panelId: panel.id, formId: form.id });
    expect(await audits("TICKET_ESCALATED")).toBe(0);
  });
  it("затворен точно преди записа → нищо не стига до Discord", async () => {
    const real = appPrisma.panel.findFirst.bind(appPrisma.panel);
    vi.spyOn(appPrisma.panel, "findFirst").mockImplementationOnce(async (q) => { await setStatus("CLOSED"); return real(q); });
    const r = await move(other.id);
    expect([r.status, r.body.code]).toEqual([409, "TICKET_NOT_OPEN"]);
    expect(notifyBotVerbose).not.toHaveBeenCalled();
    expect(await row()).toMatchObject({ panelId: panel.id, formId: form.id });
  });
  it("/escalate върху затворен тикет → отказ; отворен → минава", async () => {
    await setStatus("CLOSED");
    const go = () => api.post(`/api/bot/ticket/${ticket.id}/escalate`, { newPanelId: other.id, actorId: ADMIN });
    const no = await go();
    expect([no.status, no.body.code]).toEqual([409, "TICKET_NOT_OPEN"]);
    expect(await row()).toMatchObject({ panelId: panel.id });
    await setStatus("CLAIMED");
    expect((await go()).status).toBe(200);
    expect(await row()).toMatchObject({ panelId: other.id });
  });
});

describe("двама сменят приоритета едновременно", () => {
  const web = (priority) => api.patch(`/api/tickets/${SID}/${ticket.id}/priority`, { priority });
  const cmd = (priority) => api.patch(`/api/bot/ticket/${ticket.id}/priority`, { priority, actorId: ADMIN });
  it("две табла: ролята се тагва веднъж, смяната влиза в одита веднъж", async () => {
    const rs = await Promise.all([web("URGENT"), web("URGENT"), web("URGENT")]);
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(rs.every((r) => r.body.priority === "URGENT")).toBe(true);
    const pinged = notifyBotVerbose.mock.calls.filter(([, d]) => d.pingRoleIds?.length);
    expect(pinged).toHaveLength(1);
    expect(await audits("TICKET_PRIORITY_CHANGED")).toBe(1);
  });
  it("командата в Discord научава дали наистина е сменила нещо", async () => {
    const rs = await Promise.all([cmd("HIGH"), cmd("HIGH")]);
    expect(rs.map((r) => [r.status, r.body.priority])).toEqual([[200, "HIGH"], [200, "HIGH"]]);
    expect(rs.map((r) => r.body.changed).sort()).toEqual([false, true]);
  });
  it("затворен тикет → 409 и по двата пътя, приоритетът остава", async () => {
    await setStatus("CLOSED");
    for (const go of [web, cmd]) {
      const r = await go("URGENT");
      expect([r.status, r.body.code]).toEqual([409, "TICKET_NOT_OPEN"]);
    }
    expect((await row()).priority).toBe("NORMAL");
    expect((await api.patch("/api/bot/ticket/nope/priority", { priority: "HIGH" })).status).toBe(404);
  });
});

describe("временна роля с изгубено потвърждение", () => {
  const temp = (o = {}) => prisma.tempRole.create({ data: { serverId: SID, userId: USER, roleId: ROLE, appliedAt: null, expiresAt: ahead(5 * HOUR), ...o } });
  const left = () => prisma.tempRole.count();
  const sync = (roleIds) => lib.syncMember(SID, USER, { roleIds, checkedAt: new Date().toISOString() });
  it("проверката след рестарт я вижда: иначе изгонен човек си я връща при влизане", async () => {
    await temp({ createdAt: ago(HOUR) });
    expect(await lib.serversToCheck()).toEqual([SID]);
    expect((await lib.rolesToCheck(SID)).temp).toMatchObject([{ userId: USER, roleId: ROLE, appliedAt: null }]);
  });
  it("даване, което върви в момента, още не се брои", async () => {
    await temp({ createdAt: ago(MIN) });
    expect(await lib.serversToCheck()).toEqual([]);
    expect((await lib.rolesToCheck(SID)).temp).toEqual([]);
    await sync([]);
    expect(await left()).toBe(1);
  });
  it("свалена на ръка → записът си отива и при ново влизане не се дава", async () => {
    await temp({ createdAt: ago(HOUR) });
    await sync([ROLE]);
    expect(await left(), "още я има").toBe(1);
    await sync([]);
    expect(await left()).toBe(0);
  });
  it("роля, която още се опитваме да върнем, не се трие от сверката", async () => {
    await temp({ createdAt: ago(HOUR), lastError: "UNAVAILABLE" });
    await sync([]);
    expect(await left()).toBe(1);
  });
});

describe("две едновременни давания и отказан опит", () => {
  const give = (hours, by) => lib.saveTempRole(SID, { userId: USER, roleId: ROLE, hours, grantedById: by });
  const confirm = (g, hours) => api.post(`/api/bot/temp-roles/${SID}/${g.id}/applied`, { hours, via: "discord", extended: !g.created, expiresAt: g.expiresAt });
  const undo = (g) => api.post(`/api/bot/temp-roles/${SID}/${g.id}/rollback`, { previous: g.previous, expiresAt: g.expiresAt });
  it("одитът описва действащото даване: чия е ролята и за колко часа", async () => {
    const a = await give(1, ADMIN);
    const b = await give(24, OWNER);
    expect((await confirm(a, 1)).status).toBe(200);
    expect(await prisma.tempRole.findFirst()).toMatchObject({ appliedAt: null, grantedById: OWNER });
    expect((await confirm(b, 24)).status).toBe(200);
    expect((await confirm(b, 24)).status, "повторена заявка").toBe(200);
    const rows = await prisma.auditLog.findMany({ where: { action: { startsWith: "TEMP_ROLE_" } } });
    expect(rows.map((r) => [r.actorId, r.metadata.hours])).toEqual([[OWNER, 24]]);
  });
  it("Discord отказа нов срок на роля, която още се опитваме да върнем → редът пак чака същия опит", async () => {
    const nextTryAt = ahead(4 * MIN);
    const old = await prisma.tempRole.create({ data: {
      serverId: SID, userId: USER, roleId: ROLE, grantedById: ADMIN, appliedAt: null, expiresAt: ahead(5 * HOUR),
      createdAt: ago(HOUR), attempts: 3, lastError: "UNAVAILABLE", nextTryAt,
    } });
    expect((await undo(await give(24, OWNER))).status).toBe(200);
    expect(await prisma.tempRole.findFirst()).toEqual(old);
    await lib.syncMember(SID, USER, { roleIds: [], checkedAt: new Date().toISOString() });
    expect(await prisma.tempRole.count(), "сверката не я брои за свалена на ръка").toBe(1);
  });
});

describe("край на Discord абонамента", () => {
  const ent = (id, skuId, endsAt) => ({ id, skuId, guildId: SID, endsAt: endsAt?.toISOString() ?? null });
  const end = (over = {}) => request(app).post("/api/discord/entitlement").send({ type: "delete", entitlement: { ...ent("ent1", "sku_prem", ago(HOUR)), ...over } });
  const check = (...active) => request(app).post("/api/discord/entitlements/reconcile").send({ entitlements: active });
  const paid = (data = {}) => prisma.server.update({ where: { id: SID }, data: { planSource: "discord", discordEntitlementId: "ent1", ...data } });
  const srv = () => prisma.server.findUnique({ where: { id: SID } });
  it("собственикът научава, че преписите ще се изтрият и докога може да ги свали — веднъж", async () => {
    await paid();
    expect((await end()).body).toMatchObject({ revoked: true });
    expect(dm, "чака пълната проверка: може да има и друго платено право").not.toHaveBeenCalled();
    await check();
    await check();
    expect(dm).toHaveBeenCalledTimes(1);
    const [to, embed, opts] = dm.mock.calls[0];
    expect([to, opts]).toEqual([OWNER, { purpose: "PREMIUM_ENDED", serverId: SID }]);
    const until = new Date((await srv()).paidAccessEndedAt.getTime() + 30 * DAY);
    expect(embed.description).toContain(`<t:${Math.floor(until / 1000)}:D>`);
    expect(embed.description).toMatch(/transcripts/i);
    expect(embed.description).toMatch(/deleted/i);
    expect(embed.description).toContain("30 days");
    expect(embed.description).toContain(`/dashboard/${SID}/premium`);
  });
  it("има и второ платено право → планът се връща и никой не казва, че е свършил", async () => {
    await paid({ plan: "whitelabel" });
    await end({ skuId: "sku_wl" });
    expect((await check(ent("ent2", "sku_prem", ahead(20 * DAY)))).body).toMatchObject({ granted: 1 });
    expect(await srv()).toMatchObject({ plan: "premium", isPremium: true, discordEntitlementId: "ent2" });
    expect(dm).not.toHaveBeenCalled();
  });
  it("и право, изтекло без събитие, се казва веднъж", async () => {
    await paid();
    await makeServer({ id: "555555555555555501", name: "Друг", ownerId: ADMIN });
    const other2 = { ...ent("ent9", "sku_prem", ahead(DAY)), guildId: "555555555555555501" };
    expect((await check(other2)).body).toMatchObject({ revoked: 1 });
    await check(other2);
    expect(dm).toHaveBeenCalledTimes(1);
  });
  it("избран по-кратък срок → съобщението казва него, не 30 дни", async () => {
    await paid({ archiveRetentionDays: 7 });
    await end();
    await check();
    expect(dm.mock.calls[0][1].description).toMatch(/\b7 days\b/);
    expect(dm.mock.calls[0][1].description).not.toMatch(/\b30 days\b/);
  });
  it("сървърът остава платен по друг път → няма съобщение", async () => {
    await paid({ grantPlan: "whitelabel", grantUntil: ahead(30 * DAY) });
    expect((await end()).body).toMatchObject({ revoked: true });
    await check();
    expect(dm).not.toHaveBeenCalled();
  });
  it("затворени ЛС не спират проверката и не се пробва пак на всеки шест часа", async () => {
    await paid();
    dm.mockRejectedValue(new Error("Cannot send messages to this user"));
    expect((await end()).status).toBe(200);
    expect((await check()).status).toBe(200);
    expect((await check()).status).toBe(200);
    expect((await srv()).plan).toBe("free");
    expect(dm).toHaveBeenCalledTimes(1);
  });
  it("събитието идва два пъти наведнъж → правото се отнема и се записва веднъж", async () => {
    await paid();
    const rs = await Promise.all([end(), end(), end()]);
    expect(rs.filter((r) => r.body.revoked)).toHaveLength(1);
    expect(await audits("PREMIUM_REVOKED_DISCORD")).toBe(1);
  });

  // Списъкът се чете от Discord ПРЕДИ проверката: купеното междувременно го няма в него, но е платено.
  const DISCORD_EPOCH = 1420070400000;
  const idAt = (date) => String(BigInt(date.getTime() - DISCORD_EPOCH) << 22n);
  const checkAt = (listedAt, ...active) => request(app).post("/api/discord/entitlements/reconcile").send({ entitlements: active, listedAt: listedAt.getTime() });
  it("купено, докато проверката върви → планът остава и никой не казва, че е свършил", async () => {
    await paid({ discordEntitlementId: idAt(ago(1000)) });
    await makeServer({ id: "555555555555555501", name: "Друг", ownerId: ADMIN });
    // Списъкът не е празен: празният се спира от друг предпазител.
    expect((await checkAt(ago(5000), { ...ent(idAt(ago(DAY)), "sku_prem", ahead(DAY)), guildId: "555555555555555501" })).body).toMatchObject({ revoked: 0 });
    expect(await srv()).toMatchObject({ plan: "premium", planSource: "discord" });
    expect(dm).not.toHaveBeenCalled();
  });
  it("по-висок план, купен докато проверката върви, не се сваля от по-ниския в списъка", async () => {
    await paid({ plan: "whitelabel", discordEntitlementId: idAt(ago(1000)) });
    await checkAt(ago(5000), ent(idAt(ago(40 * DAY)), "sku_prem", ahead(DAY)));
    expect((await srv()).plan).toBe("whitelabel");
  });
  it("старо право, което го няма в списъка, се отнема и когато часът е подаден", async () => {
    await paid({ discordEntitlementId: idAt(ago(40 * DAY)) });
    await makeServer({ id: "555555555555555501", name: "Друг", ownerId: ADMIN });
    expect((await checkAt(ago(5000), { ...ent(idAt(ago(DAY)), "sku_prem", ahead(DAY)), guildId: "555555555555555501" })).body).toMatchObject({ revoked: 1 });
  });
  it("две проверки наведнъж → едно съобщение", async () => {
    await paid();
    await end();
    await Promise.all([check(), check(), check()]);
    expect(dm).toHaveBeenCalledTimes(1);
  });
  /** Базата отказва записа на това действие в одита — както при истински срив по средата. */
  const withoutAudit = async (action, run) => {
    await prisma.$executeRawUnsafe(`ALTER TABLE audit_logs ADD CONSTRAINT t3241 CHECK (action <> '${action}') NOT VALID`);
    try { return await run(); } finally { await prisma.$executeRawUnsafe("ALTER TABLE audit_logs DROP CONSTRAINT t3241"); }
  };
  it("отнемането не се записа → нищо не е отнето и повторът на бота го довършва", async () => {
    await paid();
    expect((await withoutAudit("PREMIUM_REVOKED_DISCORD", end)).status).toBe(500);
    expect((await srv()).planSource).toBe("discord");
    expect((await end()).body).toMatchObject({ revoked: true });
    await check();
    expect(dm).toHaveBeenCalledTimes(1);
  });
  it("бележката „казано е“ не се записа → не се праща сега, а при следващата проверка, веднъж", async () => {
    await paid();
    await end();
    await withoutAudit("PLAN_ENDED_NOTICE", check);
    expect(dm).not.toHaveBeenCalled();
    await check();
    await check();
    expect(dm).toHaveBeenCalledTimes(1);
  });
});

describe("преписи отпреди шифроването", () => {
  it("нощната задача ги запечатва; линкът показва същото, а маркерът на изтриването остава", async () => {
    vi.stubEnv("ENCRYPTION_KEY", "0123456789abcdef".repeat(4));
    const html = "<!DOCTYPE html><html><body>Тайна</body></html>", marker = "<!-- anonymized 2026-01-01 -->";
    const updatedAt = ago(40 * DAY);
    await prisma.ticket.update({ where: { id: ticket.id }, data: { archiveHtml: html, updatedAt } });
    const cleared = await prisma.ticket.create({ data: { serverId: SID, creatorId: USER, number: 2, archiveHtml: marker } });
    const { runAtRestBackfill } = await import("../../lib/atRestBackfill.js");
    expect(await runAtRestBackfill({ prisma })).toMatchObject({ sealed: 1, errors: 0 });
    const { openTranscript } = await import("../../lib/transcriptAtRest.js");
    const now = await row();
    expect(now.archiveHtml).not.toContain("Тайна");
    expect(openTranscript(now.archiveHtml)).toBe(html);
    expect(now.updatedAt).toEqual(updatedAt);
    expect((await prisma.ticket.findUnique({ where: { id: cleared.id } })).archiveHtml).toBe(marker);
    expect(await runAtRestBackfill({ prisma })).toMatchObject({ sealed: 0 });
    vi.unstubAllEnvs();
  });
});
