// backend/src/__tests__/integration/roleCheck.integration.test.js
// 3.23.0 (docs/TEMP_ROLES_SPEC.md, ВР8) срещу ЖИВ Postgres: какво има да се проверява след рестарт на бота,
// потвърждаване на върнати роли, точно изтриване, повторен опит за платена роля.
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import express from "express";
import request from "supertest";
import { prisma, resetDb, makeServer } from "./db.js";

const USER = "123456789012345678", OTHER = "123456789012345679", MOD = "223456789012345678", ROLE = "323456789012345678", ROLE2 = "423456789012345678";
const SID = "555555555555555551", SID2 = "555555555555555552";
const HOUR = 3_600_000;
const ago = (ms) => new Date(Date.now() - ms), ahead = (ms) => new Date(Date.now() + ms);

const bot = vi.hoisted(() => ({ call: vi.fn(async () => null) }));
vi.mock("../../services/botNotifier.js", () => ({ notifyBot: (...a) => bot.call(...a), notifyBotVerbose: (...a) => bot.call(...a), dmUser: vi.fn() }));
vi.mock("../../middleware/auth.js", () => {
  const pass = (_req, _res, next) => next();
  return { requireAuth: pass, loadUser: pass, requireServerAdmin: pass, requireServerMember: pass, requireBotSecret: pass };
});
const lib = await import("../../lib/tempRoles.js");
const { expireShopPurchases } = await import("../../lib/game/shopExpiry.js");
const app = express().use(express.json());
app.use("/api/bot", (await import("../../routes/bot_temp_roles.js")).default);
app.use("/api/bot", (await import("../../routes/bot.js")).default);
app.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));

beforeEach(async () => {
  bot.call.mockReset().mockResolvedValue({ ok: true });
  lib.__test?.reset();
  await resetDb();
  await makeServer({ id: SID, stickyRolesEnabled: true });
  await makeServer({ id: SID2, stickyRolesEnabled: false });
});
afterEach(() => { vi.restoreAllMocks(); });
afterAll(async () => { await prisma.$disconnect(); });

const temp = (o = {}) => prisma.tempRole.create({ data: { serverId: SID, userId: USER, roleId: ROLE, grantedById: MOD, appliedAt: ago(2 * HOUR), expiresAt: ahead(HOUR), ...o } });
const snap = (o = {}) => prisma.memberRoleSnapshot.create({ data: { serverId: SID, userId: USER, roleIds: [ROLE], capturedAt: ago(HOUR), ...o } });
const servers = async () => (await request(app).get("/api/bot/role-check/servers")).body.serverIds?.sort();
const member = (path, body, sid = SID) => request(app).post(`/api/bot/temp-roles/${sid}/member/${USER}/${path}`).send(body);

describe("кои сървъри и хора има да се проверяват", () => {
  it("само с активна временна роля или със запазени роли при включена функция", async () => {
    expect(await servers()).toEqual([]);
    await temp({ serverId: SID2 });
    expect(await servers()).toEqual([SID2]);
    await snap(); await snap({ userId: OTHER });
    expect(await servers()).toEqual([SID, SID2]);
  });
  it("роля, която още се опитваме да върнем, също: човекът може да е бил изгонен междувременно", async () => {
    const t = await temp({ appliedAt: null, lastError: "UNAVAILABLE", nextTryAt: new Date() });
    expect(await servers()).toEqual([SID]);
    const { body } = await request(app).get(`/api/bot/role-check/${SID}`);
    expect(body.temp).toEqual([{ userId: USER, roleId: ROLE, appliedAt: null, createdAt: t.createdAt.toISOString() }]);
  });
  it("опитът да я върнем завари човека вън → часът не става „сега“: изгонването отпреди това остава видимо", async () => {
    const t = await temp({ appliedAt: null, lastError: "UNAVAILABLE", nextTryAt: ago(1000), createdAt: ago(2 * HOUR) });
    bot.call.mockResolvedValue({ ok: false, code: "MEMBER_MISSING" });
    await lib.expireTempRoles();
    const row = await prisma.tempRole.findFirst();
    expect(row).toMatchObject({ appliedAt: t.createdAt, lastError: null, nextTryAt: null });
  });
  it("просрочена роля, изключена функция и даване, което още върви, не влизат", async () => {
    await temp({ expiresAt: ago(1000) }); await temp({ userId: OTHER, appliedAt: null });
    await snap({ serverId: SID2 });
    expect(await servers()).toEqual([]);
  });
  it("поканен, докато ботът е бил спрян: сървърът още се води напуснат, но пак се проверява", async () => {
    await temp();
    await prisma.server.update({ where: { id: SID }, data: { botRemovedAt: new Date() } });
    expect(await servers()).toEqual([SID]);
  });
  it("за сървъра: потвърдените временни роли и снимките; без ролите в снимката и без чужди редове", async () => {
    const t = await temp(), s = await snap();
    await temp({ roleId: ROLE2, appliedAt: null }); await temp({ userId: OTHER, expiresAt: ago(1000) }); await temp({ serverId: SID2, userId: OTHER });
    const { body } = await request(app).get(`/api/bot/role-check/${SID}`);
    expect(body).toEqual({
      temp: [{ userId: USER, roleId: ROLE, appliedAt: t.appliedAt.toISOString(), createdAt: t.createdAt.toISOString() }],
      saved: [{ userId: USER, capturedAt: s.capturedAt.toISOString() }],
    });
  });
  it("само за един човек (при влизане): без записите на другите; лошо ID → 400", async () => {
    await temp(); await temp({ userId: OTHER }); await snap(); await snap({ userId: OTHER });
    const { body } = await request(app).get(`/api/bot/role-check/${SID}?userId=${OTHER}`);
    expect([body.temp.map((x) => x.userId), body.saved.map((x) => x.userId)]).toEqual([[OTHER], [OTHER]]);
    for (const bad of ["x", "", `${OTHER}&userId=${USER}`]) expect((await request(app).get(`/api/bot/role-check/${SID}?userId=${bad}`)).status).toBe(400);
  });
  it("изключена функция → снимките не се четат; лошо ID → 400", async () => {
    await snap({ serverId: SID2 });
    expect((await request(app).get(`/api/bot/role-check/${SID2}`)).body).toEqual({ temp: [], saved: [] });
    expect((await request(app).get("/api/bot/role-check/xyz")).status).toBe(400);
  });
  it("ролите на човека идват с часа на потвърждение", async () => {
    const t = await temp();
    const { body } = await request(app).get(`/api/bot/temp-roles/${SID}/member/${USER}`);
    expect(body.roles).toEqual([{ roleId: ROLE, expiresAt: t.expiresAt.toISOString(), appliedAt: t.appliedAt.toISOString() }]);
  });
});

describe("върнатата роля се потвърждава", () => {
  it("часът става „сега“, а отговорът казва кои редове още ги има", async () => {
    const t = await temp();
    const r = await member("restored", { roleIds: [ROLE, ROLE2] });
    expect(r.body).toEqual({ ok: true, roleIds: [ROLE] });
    expect((await prisma.tempRole.findUnique({ where: { id: t.id } })).appliedAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
  });
  it("просрочен ред или ред в друг сървър не се потвърждава", async () => {
    await temp({ expiresAt: ago(1000) }); await temp({ serverId: SID2 });
    expect((await member("restored", { roleIds: [ROLE] })).body).toEqual({ ok: true, roleIds: [] });
  });
});

describe("изтриване точно на това, което ботът е видял", () => {
  const seen = (t) => ({ roles: [{ roleId: t.roleId, appliedAt: t.appliedAt.toISOString() }] });
  it("редът се трие; другите роли и хора остават", async () => {
    const t = await temp(); await temp({ roleId: ROLE2 }); await temp({ userId: OTHER });
    expect((await member("drop", seen(t))).body).toEqual({ ok: true, deleted: 1 });
    expect(await prisma.tempRole.count()).toBe(2);
  });
  it("дадена наново междувременно → остава", async () => {
    const t = await temp();
    await prisma.tempRole.update({ where: { id: t.id }, data: { appliedAt: new Date() } });
    expect((await member("drop", seen(t))).body.deleted).toBe(0);
    await prisma.tempRole.update({ where: { id: t.id }, data: { appliedAt: null } });
    expect((await member("drop", seen(t))).body.deleted).toBe(0);
  });
  it("чужд сървър не пипа реда; лоша заявка → 400", async () => {
    const t = await temp();
    expect((await member("drop", seen(t), SID2)).body.deleted).toBe(0);
    for (const body of [{}, { roles: [] }, { roles: [{ roleId: "x", appliedAt: "y" }] }]) expect((await member("drop", body)).status).toBe(400);
    expect((await member("restored", { roleIds: [] })).status).toBe(400);
  });
});

describe("наказание, за което бекендът научава със закъснение", () => {
  const forget = (q, sid = SID) => request(app).delete(`/api/bot/temp-roles/${sid}/member/${USER}${q}`);
  it("трие даденото преди него; даденото след него остава", async () => {
    await temp({ appliedAt: ago(2 * HOUR) });
    await temp({ roleId: ROLE2, appliedAt: ago(60_000) });
    await temp({ userId: OTHER }); await temp({ serverId: SID2 });
    expect((await forget(`?before=${ago(HOUR).toISOString()}`)).status).toBe(200);
    const left = await prisma.tempRole.findMany({ orderBy: { appliedAt: "asc" } });
    expect(left.map((x) => [x.serverId, x.userId, x.roleId]).sort()).toEqual([[SID, OTHER, ROLE], [SID, USER, ROLE2], [SID2, USER, ROLE]].sort());
  });
  it("непотвърден ред се мери по създаването си", async () => {
    await temp({ appliedAt: null, lastError: "UNAVAILABLE", createdAt: ago(2 * HOUR) });
    await temp({ roleId: ROLE2, appliedAt: null, createdAt: ago(60_000) });
    await forget(`?before=${ago(HOUR).toISOString()}`);
    expect((await prisma.tempRole.findMany()).map((x) => x.roleId)).toEqual([ROLE2]);
  });
  it("без час → всички; лош час → 400 и нищо не се трие", async () => {
    await temp(); await temp({ roleId: ROLE2, appliedAt: null });
    expect((await forget("?before=vchera")).status).toBe(400);
    expect(await prisma.tempRole.count()).toBe(2);
    await forget("");
    expect(await prisma.tempRole.count()).toBe(0);
  });
});

describe("закъсняла снимка на ролите (ВР8.8)", () => {
  const save = (body) => request(app).post(`/api/bot/member-roles/${SID}/${USER}`).send(body);
  const snapshot = () => prisma.memberRoleSnapshot.findFirst({ where: { serverId: SID, userId: USER } });
  it("срокът на ролята е изтекъл, след като човекът е излязъл → тя не влиза, дори час по-късно", async () => {
    await temp({ expiresAt: ago(1000) });
    const leftAt = new Date();
    await lib.expireTempRoles();
    expect(await prisma.tempRole.count()).toBe(0);
    vi.useFakeTimers({ now: Date.now() + HOUR, toFake: ["Date"] });
    try { await save({ roleIds: [ROLE, ROLE2], leftAt }); } finally { vi.useRealTimers(); }
    expect((await snapshot()).roleIds).toEqual([ROLE2]);
  });
  it("паднала отдавна и дадена пак завинаги → влиза", async () => {
    await temp({ expiresAt: ago(1000) });
    await lib.expireTempRoles();
    vi.useFakeTimers({ now: Date.now() + 10 * 60_000, toFake: ["Date"] });
    try { await save({ roleIds: [ROLE], leftAt: new Date() }); } finally { vi.useRealTimers(); }
    expect((await snapshot()).roleIds).toEqual([ROLE]);
  });
  it("часът на снимката е часът на напускането: наказание след него се вижда", async () => {
    const leftAt = ago(HOUR);
    await save({ roleIds: [ROLE], leftAt });
    expect((await snapshot()).capturedAt).toEqual(leftAt);
    await save({ roleIds: [ROLE2], leftAt: ago(HOUR / 2) });
    expect(Date.now() - (await snapshot()).capturedAt).toBeGreaterThan(HOUR / 3);
  });
  it("без час, с лош или с бъдещ час → сега", async () => {
    for (const leftAt of [undefined, "vchera", 5, ahead(HOUR)]) {
      await save({ roleIds: [ROLE], leftAt });
      expect(Math.abs(Date.now() - (await snapshot()).capturedAt)).toBeLessThan(5000);
    }
  });
});

describe("остатъкът от снимката, която тъкмо се връща", () => {
  const url = `/api/bot/member-roles/${SID}/${USER}`;
  const read = async () => (await request(app).get(url)).body;
  const snapshot = () => prisma.memberRoleSnapshot.findFirst({ where: { serverId: SID, userId: USER } });
  it("същата снимка → записва се остатъкът, часът ѝ остава", async () => {
    await snap(); const { capturedAt } = await read();
    await request(app).post(url).send({ roleIds: [ROLE], capturedAt });
    expect(await snapshot()).toMatchObject({ roleIds: [ROLE], capturedAt: new Date(capturedAt) });
    await request(app).delete(`${url}?capturedAt=${capturedAt}`);
    expect(await snapshot()).toBeNull();
  });
  it("изтрита междувременно (изгонване) → не се създава наново", async () => {
    await snap(); const { capturedAt } = await read();
    await request(app).delete(url);
    await request(app).post(url).send({ roleIds: [ROLE], capturedAt });
    expect(await snapshot()).toBeNull();
  });
  it("нова междувременно (второ напускане) → нито се презаписва, нито се трие", async () => {
    await snap({ capturedAt: ago(HOUR) }); const { capturedAt } = await read();
    await request(app).post(url).send({ roleIds: [ROLE2] });
    await request(app).post(url).send({ roleIds: [ROLE], capturedAt });
    await request(app).post(url).send({ roleIds: [], capturedAt });
    await request(app).delete(`${url}?capturedAt=${capturedAt}`);
    expect((await snapshot()).roleIds).toEqual([ROLE2]);
  });
  it("лош час → 400 и нищо не се пипа", async () => {
    await snap();
    expect((await request(app).post(url).send({ roleIds: [ROLE2], capturedAt: "vchera" })).status).toBe(400);
    expect((await request(app).delete(`${url}?capturedAt=vchera`)).status).toBe(400);
    expect(await snapshot()).not.toBeNull();
  });
});

describe("платена роля, подновена докато пада, а Discord отказва да я върне (ВР8.12)", () => {
  const buy = (o = {}) => prisma.shopPurchase.create({ data: { serverId: SID, userId: USER, itemName: "VIP", itemType: "ROLE", roleId: ROLE, priceSparks: 1, expiresAt: ahead(5 * HOUR), ...o } });
  const calls = () => bot.call.mock.calls.filter(([e]) => e === "TEMP_ROLE_RESTORE").length;
  /** Временната роля изтича, човекът я купува точно тогава, а връщането пада. */
  async function refused(code = "UNAVAILABLE", purchase = {}) {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await temp({ expiresAt: ago(1000) });
    bot.call.mockImplementationOnce(async () => { await buy(purchase); return { ok: true }; }).mockResolvedValueOnce({ ok: false, code });
    await lib.expireTempRoles();
    expect(calls()).toBe(1);
  }
  it("следващата минута се пробва пак; стане ли — край", async () => {
    await refused();
    await lib.expireTempRoles({ now: ahead(61_000) });
    expect(calls()).toBe(2);
    await lib.expireTempRoles({ now: ahead(HOUR) });
    expect(calls()).toBe(2);
  });
  it("пак отказ → изчакването расте, не се пита всяка минута", async () => {
    await refused("ROLE_ABOVE_BOT");
    bot.call.mockResolvedValue({ ok: false, code: "ROLE_ABOVE_BOT" });
    for (let m = 1; m <= 30; m++) await lib.expireTempRoles({ now: ahead(m * 60_000 + 500) });
    expect(calls()).toBeGreaterThan(3);
    expect(calls()).toBeLessThan(8);
  });
  it("покупката е върната или е изтекла → не се дава нищо", async () => {
    await refused();
    await prisma.shopPurchase.updateMany({ data: { revokedAt: new Date(), refundedAt: new Date() } });
    await lib.expireTempRoles({ now: ahead(61_000) });
    expect(calls()).toBe(1);
  });
  it("базата не отговори веднага след свалянето → платената роля пак се връща", async () => {
    const { prisma: inApp } = await import("../../lib/prisma.js");
    await temp({ expiresAt: ago(1000) });
    let removed = false;
    bot.call.mockImplementation(async (type) => {
      if (type === "TEMP_ROLE_EXPIRE") { removed = true; await prisma.shopPurchase.create({ data: { serverId: SID, userId: USER, itemName: "VIP", itemType: "ROLE", roleId: ROLE, priceSparks: 1, expiresAt: ahead(24 * HOUR) } }); }
      return { ok: true };
    });
    const real = inApp.shopPurchase.count.bind(inApp.shopPurchase);
    let failed = false;
    vi.spyOn(inApp.shopPurchase, "count").mockImplementation((q) => {
      if (removed && !failed) { failed = true; return Promise.reject(new Error("db")); }
      return real(q);
    });
    await lib.expireTempRoles();
    expect([failed, calls()]).toEqual([true, 0]);
    await lib.expireTempRoles({ now: ahead(10 * 60_000) });
    expect(calls()).toBe(1);
  });
  it("базата не отговори при новия опит → платената роля не се забравя", async () => {
    await refused();
    const { prisma: inApp } = await import("../../lib/prisma.js"); // отделен клиент от този на тестовете
    const down = vi.spyOn(inApp.shopPurchase, "count").mockRejectedValueOnce(new Error("db"));
    await lib.expireTempRoles({ now: ahead(61_000) }).catch(() => {});
    expect(down).toHaveBeenCalled();
    expect(calls()).toBe(1);
    await lib.expireTempRoles({ now: ahead(10 * 60_000) });
    expect(calls()).toBe(2);
  });
  it("човекът е излязъл → не се пробва пак", async () => {
    await refused("MEMBER_MISSING");
    await lib.expireTempRoles({ now: ahead(61_000) });
    expect(calls()).toBe(1);
  });
  it("същото за покупка, която изтича, и нова, направена в същия миг", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await buy({ expiresAt: ago(1000) });
    bot.call.mockImplementationOnce(async () => { await buy(); return { ok: true }; }).mockResolvedValueOnce(null);
    await expireShopPurchases();
    await lib.expireTempRoles({ now: ahead(61_000) });
    expect(calls()).toBe(2);
  });
});
