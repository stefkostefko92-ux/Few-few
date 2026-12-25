// 3.22.1 — находките от проверката на 25.12.2026 срещу ЖИВ Postgres: купена роля със срок, снимката на
// ролите, границите за дължина във формите, износът на лични данни.
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import express from "express";
import request from "supertest";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";

process.env.ENCRYPTION_KEY ||= "ab".repeat(32); // само за теста: текстът на сигнала се пази шифрован
const USER = "123456789012345678", MOD = "223456789012345678", ROLE = "323456789012345678", KEEP = "423456789012345678";
const SID = "555555555555555551";
const HOUR = 3_600_000;
const ago = (ms) => new Date(Date.now() - ms), ahead = (ms) => new Date(Date.now() + ms);

vi.mock("../../middleware/auth.js", () => {
  const pass = (_req, _res, next) => next();
  return { requireAuth: (req, _res, next) => { req.user = { id: "223456789012345678" }; next(); }, loadUser: pass, requireServerAdmin: pass, requireBotSecret: pass, requireServerMember: pass };
});
const bot = vi.hoisted(() => ({ call: vi.fn(async () => null) }));
vi.mock("../../services/botNotifier.js", () => ({ notifyBot: (...a) => bot.call(...a), notifyBotVerbose: (...a) => bot.call(...a), dmUser: vi.fn() }));

const { expireShopPurchases } = await import("../../lib/game/shopExpiry.js");
const { expireTempRoles, saveTempRole, confirmTempRole } = await import("../../lib/tempRoles.js");
const mount = async (path, file) => [path, (await import(file)).default];
const routers = [
  await mount("/api/bot", "../../routes/bot_temp_roles.js"), await mount("/api/bot", "../../routes/bot.js"),
  await mount("/api/forms", "../../routes/forms.js"), await mount("/api/gdpr", "../../routes/gdpr.js"),
  await mount("/api/servers", "../../routes/servers.js"),
];
const app = express().use(express.json());
for (const [path, router] of routers) app.use(path, router);
app.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));

beforeEach(async () => {
  bot.call.mockReset().mockResolvedValue({ ok: true });
  await resetDb();
  await makeServer({ id: SID, stickyRolesEnabled: true, plan: "premium", isPremium: true });
});
afterAll(async () => { await prisma.$disconnect(); });

const buy = (o = {}) => prisma.shopPurchase.create({ data: { serverId: SID, userId: USER, itemName: "VIP", itemType: "ROLE", roleId: ROLE, priceSparks: 1, expiresAt: ahead(HOUR), ...o } });
const temp = (o = {}) => prisma.tempRole.create({ data: { serverId: SID, userId: USER, roleId: ROLE, grantedById: MOD, appliedAt: ago(2 * HOUR), expiresAt: ahead(HOUR), ...o } });
const leave = (roleIds = [ROLE, KEEP]) => request(app).post(`/api/bot/member-roles/${SID}/${USER}`).send({ roleIds });
const snapshot = async () => (await prisma.memberRoleSnapshot.findFirst({ where: { serverId: SID, userId: USER } }))?.roleIds ?? null;
const expireNow = () => prisma.shopPurchase.updateMany({ data: { expiresAt: ago(1000) } });

describe("купена за срок роля не става вечна с излизане и влизане", () => {
  it("срокът мина, докато човекът го няма → ролята излиза и от снимката, другите остават", async () => {
    await buy();
    await leave();
    expect(await snapshot()).toEqual([ROLE, KEEP]);
    await expireNow();
    expect(await expireShopPurchases()).toMatchObject({ revoked: 1 });
    expect(await snapshot()).toEqual([KEEP]);
  });
  it("единствената роля в снимката е изтеклата → празна снимка не се пази", async () => {
    await buy();
    await leave([ROLE]);
    await expireNow();
    await expireShopPurchases();
    expect(await snapshot()).toBeNull();
  });
  it("втора, още платена покупка → ролята остава в снимката", async () => {
    await buy();
    await expireNow();
    await buy({ expiresAt: null });
    await leave();
    await expireShopPurchases();
    expect(await snapshot()).toEqual([ROLE, KEEP]);
  });
  it("активна /tr роля не я оставя в снимката: тя се връща по своя ред, със срок", async () => {
    await buy();
    await leave();
    await expireNow();
    await temp();
    expect(await expireShopPurchases()).toMatchObject({ kept: 1 });
    expect(await snapshot()).toEqual([KEEP]);
  });
  it("снимката закъсня и идва след изтичането → ролята не влиза в нея", async () => {
    await buy({ expiresAt: ago(1000) });
    await expireShopPurchases();
    await leave();
    expect(await snapshot()).toEqual([KEEP]);
  });
  it("същото за друг човек или сървър не се пипа", async () => {
    await prisma.memberRoleSnapshot.create({ data: { serverId: SID, userId: MOD, roleIds: [ROLE] } });
    await buy({ expiresAt: ago(1000) });
    await expireShopPurchases();
    expect((await prisma.memberRoleSnapshot.findFirst({ where: { userId: MOD } })).roleIds).toEqual([ROLE]);
  });
});

describe("платена роля не се губи заради /tr", () => {
  it("купена за 30 дни и дадена с /tr за ден → влиза в снимката", async () => {
    await buy({ expiresAt: ahead(30 * 24 * HOUR) });
    await temp();
    await leave();
    expect(await snapshot()).toEqual([ROLE, KEEP]);
  });
  it("само /tr → не влиза (ВР4.3)", async () => {
    await temp();
    await leave();
    expect(await snapshot()).toEqual([KEEP]);
  });
});

describe("ботът не може да свали изтеклата роля → пробва пак, не я оставя завинаги", () => {
  it("отказ заради права → чака като временна роля с причината; щом правото се върне, пада", async () => {
    await buy({ expiresAt: ago(1000) });
    bot.call.mockResolvedValue({ ok: false, code: "ROLE_ABOVE_BOT" });
    await expireShopPurchases();
    expect((await prisma.shopPurchase.findFirst()).revokedAt).not.toBeNull();
    const row = await prisma.tempRole.findFirst();
    expect(row).toMatchObject({ serverId: SID, userId: USER, roleId: ROLE, grantedById: null, attempts: 1, lastError: "ROLE_ABOVE_BOT" });
    expect(row.nextTryAt.getTime()).toBeGreaterThan(Date.now());

    bot.call.mockClear().mockResolvedValue({ ok: true });
    await expireTempRoles({ now: ahead(2 * 60_000) });
    expect(bot.call).toHaveBeenCalledWith("TEMP_ROLE_EXPIRE", { serverId: SID, userId: USER, roleId: ROLE });
    expect(await prisma.tempRole.count()).toBe(0);
  });
  it("ботът не отговаря → покупката чака, нищо не се прехвърля", async () => {
    await buy({ expiresAt: ago(1000) });
    bot.call.mockResolvedValue(null);
    expect(await expireShopPurchases()).toMatchObject({ revoked: 0 });
    expect((await prisma.shopPurchase.findFirst()).revokedAt).toBeNull();
    expect(await prisma.tempRole.count()).toBe(0);
  });
  it("/tr, дадена точно в този миг, не губи срока си", async () => {
    await buy({ expiresAt: ago(1000) });
    const until = ahead(5 * HOUR);
    bot.call.mockImplementationOnce(async () => { await temp({ expiresAt: until }); return { ok: false, code: "BOT_NO_PERMISSION" }; });
    await expireShopPurchases();
    expect((await prisma.tempRole.findMany()).map((r) => r.expiresAt)).toEqual([until]);
  });
  it("ботът е изваден от сървъра → покупките му не се пипат, докато не се върне", async () => {
    await buy({ expiresAt: ago(1000) });
    await prisma.server.update({ where: { id: SID }, data: { botRemovedAt: new Date() } });
    expect(await expireShopPurchases()).toMatchObject({ due: 0 });
    expect(bot.call).not.toHaveBeenCalled();
  });
});

describe("подновена точно докато старата изтича", () => {
  it("ново плащане по време на свалянето → ролята се връща", async () => {
    await buy({ expiresAt: ago(1000) });
    bot.call.mockImplementationOnce(async () => { await buy(); return { ok: true }; });
    await expireShopPurchases();
    expect(bot.call.mock.calls.map((c) => c[0])).toEqual(["GAME_ROLE_REVOKE", "TEMP_ROLE_RESTORE"]);
  });
});

describe("ролята пада точно докато човекът напуска (ботът праща снимката секунда по-късно)", () => {
  it("временна роля → не влиза в снимката и не става вечна", async () => {
    await temp({ expiresAt: ago(1000) });
    await expireTempRoles();
    await leave();
    expect(await snapshot()).toEqual([KEEP]);
  });
  it("роля от магазина, чакала дълго → също", async () => {
    await buy({ expiresAt: ago(24 * HOUR), revokedAt: ago(24 * HOUR) });
    await temp({ expiresAt: ago(24 * HOUR), grantedById: null });
    await expireTempRoles();
    await leave();
    expect(await snapshot()).toEqual([KEEP]);
  });
  it("купена пак веднага след това → влиза; след две минути паметта изтича", async () => {
    await temp({ expiresAt: ago(1000) });
    await expireTempRoles();
    const paid = await buy();
    await leave();
    expect(await snapshot()).toEqual([ROLE, KEEP]);
    await prisma.shopPurchase.delete({ where: { id: paid.id } });
    const real = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(real + 3 * 60_000);
    try { await leave(); } finally { clock.mockRestore(); }
    expect(await snapshot()).toEqual([ROLE, KEEP]); // дадена завинаги на ръка
  });
});

describe("купена пак, докато чакащата роля пада", () => {
  const waiting = () => temp({ expiresAt: ago(HOUR), grantedById: null });
  it("ролята се връща и редът не остава", async () => {
    await waiting();
    bot.call.mockImplementationOnce(async () => { await buy(); return { ok: true }; });
    await expireTempRoles();
    expect(bot.call.mock.calls.map((c) => c[0])).toEqual(["TEMP_ROLE_EXPIRE", "TEMP_ROLE_RESTORE"]);
    expect(await prisma.tempRole.count()).toBe(0);
  });
  it("без нова покупка нищо не се връща", async () => {
    await waiting();
    await expireTempRoles();
    expect(bot.call.mock.calls.map((c) => c[0])).toEqual(["TEMP_ROLE_EXPIRE"]);
  });
  it.each([["от магазина", () => buy({ expiresAt: ago(1000) }), () => expireShopPurchases()], ["от чакащия ред", waiting, () => expireTempRoles()]])(
    "връщането не става (%s) → остава следа в лога, без ID на човека", async (_n, start, run) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      await start();
      bot.call.mockImplementationOnce(async () => { await buy(); return { ok: true }; }).mockResolvedValueOnce({ ok: false, code: "BOT_NO_PERMISSION" });
      await run();
      const lines = log.mock.calls.map((c) => c.join(" ")).join("\n");
      log.mockRestore();
      expect(lines).toMatch(/BOT_NO_PERMISSION/);
      expect(lines).not.toContain(USER);
    });
});

describe("временна роля, която не се върна при влизане, се пробва пак", () => {
  const missing = (roleIds) => request(app).post(`/api/bot/temp-roles/${SID}/member/${USER}/missing`).send({ roleIds });
  it("редът чака връщане и следващата минута ботът я дава", async () => {
    const { id } = await saveTempRole(SID, { userId: USER, roleId: ROLE, hours: 5, grantedById: MOD });
    await confirmTempRole(SID, id, { hours: 5, via: "discord" });
    expect((await missing([ROLE])).body).toEqual({ ok: true, waiting: 1 });
    expect((await prisma.tempRole.findUnique({ where: { id } })).appliedAt).toBeNull();
    await expireTempRoles({ now: ahead(1000) });
    expect(bot.call).toHaveBeenCalledWith("TEMP_ROLE_RESTORE", { serverId: SID, userId: USER, roleId: ROLE });
    expect((await prisma.tempRole.findUnique({ where: { id } })).appliedAt).not.toBeNull();
  });
  it("просрочена роля не се буди; лоша заявка → 400", async () => {
    await temp({ expiresAt: ago(1000) });
    expect((await missing([ROLE])).body).toEqual({ ok: true, waiting: 0 });
    expect((await missing(["x"])).status).toBe(400);
    expect((await missing([])).status).toBe(400);
  });
});

describe("форма не може да се запише така, че никой да не може да я попълни", () => {
  const post = (q) => request(app).post(`/api/forms/${SID}`).send({ name: "Ф", questions: [{ label: "Добър" }, { label: "Въпрос", ...q }] });
  it.each([
    ["минимумът е над максимума", { minLength: 100, maxLength: 50 }],
    ["отрицателен минимум", { minLength: -5 }],
    ["минимум над 4000", { minLength: 4001 }],
    ["максимум 0", { maxLength: 0 }],
    ["максимум извън числата на базата", { maxLength: 3_000_000_000 }],
  ])("%s → 400 с номера на въпроса, нищо не се записва", async (_n, q) => {
    const r = await post(q);
    expect(r.status, JSON.stringify(r.body)).toBe(400);
    expect(r.body).toMatchObject({ code: "INVALID_LENGTH", question: 1 });
    expect(await prisma.form.count()).toBe(0);
  });
  it("границите 0 и 4000 и равни числа минават", async () => {
    expect((await post({ minLength: 0, maxLength: 4000 })).status).toBe(201);
    expect((await post({ minLength: 10, maxLength: 10 })).status).toBe(201);
  });
  it("заварени стойности, които не са пипани, не спират записа на друго", async () => {
    const f = (await post({ maxLength: 4000 })).body;
    await prisma.formQuestion.update({ where: { id: f.questions[1].id }, data: { maxLength: 9000 } });
    const same = { id: f.questions[1].id, label: "Сменен", maxLength: 9000 };
    const put = (q) => request(app).put(`/api/forms/${SID}/${f.id}`).send({ questions: [q] });
    expect((await put(same)).status).toBe(200);
    expect((await put({ ...same, maxLength: 9001 })).body.code).toBe("INVALID_LENGTH");
  });
});

describe("износът на лични данни не носи ID на друг човек от временните роли", () => {
  it("дадената роля е без получателя; получената и другите записи остават", async () => {
    await makeUser(MOD);
    const audit = (action, actorId, targetId) => prisma.auditLog.create({ data: { action, actorId, targetId, serverId: SID, metadata: { roleId: ROLE } } });
    await audit("TEMP_ROLE_GRANTED", MOD, USER);
    await audit("TEMP_ROLE_REMOVED", MOD, MOD);
    await audit("PANEL_CREATED", MOD, "panel_1");
    const r = await request(app).get("/api/gdpr/export");
    expect(r.status).toBe(200);
    const rows = Object.fromEntries(r.body.data.audit_log_entries.map((l) => [l.action, l.targetId]));
    expect(rows).toMatchObject({ TEMP_ROLE_GRANTED: null, TEMP_ROLE_REMOVED: MOD, PANEL_CREATED: "panel_1" });
    expect(JSON.stringify(r.body)).not.toContain(USER);
  });
});

describe("невалиден вход → 400, не 500", () => {
  it.each(["logChannelId", "archiveChannelId", "welcomerChannelId", "eventLogChannelId"])("настройка %s приема само канал или празно", async (field) => {
    const patch = (v) => request(app).patch(`/api/servers/${SID}`).send({ [field]: v });
    for (const bad of [{}, "не е канал", 5]) expect((await patch(bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await patch(KEEP)).status).toBe(200);
    expect((await prisma.server.findUnique({ where: { id: SID } }))[field]).toBe(KEEP);
    for (const empty of ["", null]) expect((await patch(empty)).status).toBe(200);
    expect((await prisma.server.findUnique({ where: { id: SID } }))[field]).toBeNull();
  });
  it("сигнал за злоупотреба с обект вместо ID", async () => {
    await makeUser(MOD);
    const report = (targetId) => request(app).post("/api/gdpr/report-abuse").send({ targetType: "user", targetId, reason: "достатъчно дълга причина" });
    expect((await report({})).status).toBe(400);
    expect((await report("x".repeat(201))).status).toBe(400);
    const ok = await report(USER);
    expect(ok.status, JSON.stringify(ok.body)).toBeLessThan(300);
  });
});
