// backend/src/__tests__/integration/tempRoles.integration.test.js
// 3.20.0 — временните роли срещу ЖИВ Postgres: уникалност, избор на просрочените, надпревара с
// удължаване, каскада, изтриване на лични данни. Мокът не може да докаже нито едно от тях.
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";

const bot = vi.hoisted(() => ({ call: vi.fn(async () => null) }));
vi.mock("../../services/botNotifier.js", () => ({ notifyBot: (...a) => bot.call(...a), notifyBotVerbose: (...a) => bot.call(...a) }));
const { settleRemoval } = await import("../../lib/tempRoles.js");
const { saveTempRole, confirmTempRole, rollbackTempRole, syncMember, expireTempRoles } = await import("../../lib/tempRoles.js");
const { expireShopPurchases } = await import("../../lib/game/shopExpiry.js");
const { eraseDiscordUser } = await import("../../lib/dsr.js");

const USER = "123456789012345678", MOD = "223456789012345678", ROLE = "323456789012345678", ROLE2 = "423456789012345678";
const HOUR = 3_600_000;
let SID;

beforeEach(async () => {
  bot.call.mockReset().mockResolvedValue(null);
  await resetDb();
  SID = (await makeServer()).id;
});
afterAll(async () => { await prisma.$disconnect(); });

const put = (o = {}) => saveTempRole(SID, { userId: USER, roleId: ROLE, hours: 2, grantedById: MOD, ...o });
const expired = (o = {}) => prisma.tempRole.create({ data: { serverId: SID, userId: USER, roleId: ROLE, grantedById: MOD, appliedAt: new Date(Date.now() - 2 * HOUR), expiresAt: new Date(Date.now() - 1000), ...o } });
const ok = () => vi.fn(async () => ({ ok: true }));

describe("запис", () => {
  it("второ даване сменя срока на СЪЩИЯ ред", async () => {
    const a = await put();
    await confirmTempRole(SID, a.id, { hours: 2, via: "discord" });
    const b = await put({ hours: 10 });
    expect([a.created, b.created]).toEqual([true, false]);
    expect(b.id).toBe(a.id);
    const rows = await prisma.tempRole.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].expiresAt.getTime()).toBeGreaterThan(Date.now() + 9 * HOUR);
    expect(rows[0].appliedAt, "до новото потвърждение").toBeNull();
  });

  it("две едновременни давания → един ред, без грешка", async () => {
    const out = await Promise.all([put(), put({ hours: 3 }), put({ hours: 4 })]);
    expect(out.every((o) => o.ok)).toBe(true);
    expect(await prisma.tempRole.count()).toBe(1);
  });

  it("връщането възстановява стария срок точно", async () => {
    const a = await put();
    await confirmTempRole(SID, a.id, { hours: 2, via: "discord" });
    const old = await prisma.tempRole.findUnique({ where: { id: a.id } });
    const b = await put({ hours: 100, grantedById: USER });
    await rollbackTempRole(SID, b.id, b);
    const now = await prisma.tempRole.findUnique({ where: { id: a.id } });
    expect([now.expiresAt, now.appliedAt, now.grantedById]).toEqual([old.expiresAt, old.appliedAt, MOD]);
  });

  it("провален опит не връща запис, който вече е на друг (иначе ролята остава без срок)", async () => {
    const failed = await put({ hours: 2 });
    const winner = await put({ hours: 9 });
    await confirmTempRole(SID, winner.id, { hours: 9, via: "discord" });
    await rollbackTempRole(SID, failed.id, failed);
    const [r] = await prisma.tempRole.findMany();
    expect(r?.expiresAt).toEqual(winner.expiresAt);
  });

  it("чужд сървър не пипа реда", async () => {
    const a = await put();
    const other = (await makeServer({ id: "srv_other" })).id;
    await confirmTempRole(other, a.id, { hours: 2, via: "discord" });
    await rollbackTempRole(other, a.id, a);
    const r = await prisma.tempRole.findUnique({ where: { id: a.id } });
    expect(r).not.toBeNull();
    expect(r.appliedAt).toBeNull();
  });
});

describe("сверка след ръчна промяна в Discord", () => {
  it("махната роля → редът си отива; наличната остава", async () => {
    await expired({ expiresAt: new Date(Date.now() + HOUR) });
    await expired({ roleId: ROLE2, expiresAt: new Date(Date.now() + HOUR) });
    await syncMember(SID, USER, { roleIds: [ROLE2], checkedAt: new Date() });
    expect((await prisma.tempRole.findMany()).map((r) => r.roleId)).toEqual([ROLE2]);
  });
  it("дадена СЛЕД проверката (или още непотвърдена) → остава", async () => {
    const checkedAt = new Date(Date.now() - 1000);
    await expired({ appliedAt: new Date(), expiresAt: new Date(Date.now() + HOUR) });
    await expired({ roleId: ROLE2, appliedAt: null, expiresAt: new Date(Date.now() + HOUR) });
    await syncMember(SID, USER, { roleIds: [], checkedAt });
    expect(await prisma.tempRole.count()).toBe(2);
  });
});

describe("махане след срока", () => {
  it("само просрочените; активните и чакащите опит не се пипат", async () => {
    await expired();
    await expired({ roleId: ROLE2, expiresAt: new Date(Date.now() + HOUR) });
    await expired({ userId: MOD, nextTryAt: new Date(Date.now() + HOUR), attempts: 3, lastError: "ROLE_ABOVE_BOT" });
    const notify = ok();
    const out = await expireTempRoles({ notify });
    expect(out).toMatchObject({ removed: 1, failed: 0 });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(await prisma.tempRole.count()).toBe(2);
  });

  it("удължена по средата на махането → редът остава и ролята се връща", async () => {
    await expired();
    const notify = vi.fn(async (event) => { if (event === "TEMP_ROLE_EXPIRE") await put({ hours: 5 }); return { ok: true }; });
    await expireTempRoles({ notify });
    expect(notify.mock.calls.map((c) => c[0])).toEqual(["TEMP_ROLE_EXPIRE", "TEMP_ROLE_RESTORE"]);
    const [r] = await prisma.tempRole.findMany();
    expect(r.expiresAt.getTime()).toBeGreaterThan(Date.now() + 4 * HOUR);
  });

  it("ботът е махнат от сървъра → чака; върне ли се, просрочената се маха", async () => {
    await expired();
    await prisma.server.update({ where: { id: SID }, data: { botRemovedAt: new Date() } });
    const notify = ok();
    await expireTempRoles({ notify });
    expect(notify).not.toHaveBeenCalled();
    await prisma.server.update({ where: { id: SID }, data: { botRemovedAt: null } });
    await expireTempRoles({ notify });
    expect(await prisma.tempRole.count()).toBe(0);
  });

  it("сървър с 60 просрочени не спира друг с една (ВР3.5)", async () => {
    const other = (await makeServer({ id: "srv_small" })).id;
    await prisma.tempRole.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ serverId: SID, userId: `9${String(i).padStart(17, "0")}`, roleId: ROLE, appliedAt: new Date(), expiresAt: new Date(Date.now() - 10 * HOUR) })) });
    await expired({ serverId: other });
    const notify = ok();
    await expireTempRoles({ notify, perServer: 25 });
    expect(notify.mock.calls.some((c) => c[1].serverId === other)).toBe(true);
    expect(await prisma.tempRole.count()).toBe(35);
  });

  it("магазинът и временната роля се пазят взаимно", async () => {
    await prisma.shopPurchase.create({ data: { serverId: SID, userId: USER, itemName: "VIP", itemType: "ROLE", roleId: ROLE, priceSparks: 1, expiresAt: new Date(Date.now() + HOUR) } });
    await expired();
    const notify = ok();
    expect(await expireTempRoles({ notify })).toMatchObject({ kept: 1 });
    await prisma.shopPurchase.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await expired({ expiresAt: new Date(Date.now() + HOUR) });
    expect(await expireShopPurchases({ notify })).toMatchObject({ kept: 1 });
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("махане, което съвпада с ново /tr (роля без срок не бива да остава)", () => {
  it("подновен между свалянето и триенето → редът остава, ролята се връща", async () => {
    const a = await put();
    const old = await prisma.tempRole.findUnique({ where: { id: a.id } });
    const b = await put({ hours: 10 });
    const notify = ok();
    expect(await settleRemoval(old, { notify })).toBe("restored");
    expect(notify.mock.calls).toEqual([["TEMP_ROLE_RESTORE", { serverId: SID, userId: USER, roleId: ROLE }]]);
    expect((await prisma.tempRole.findUnique({ where: { id: a.id } })).expiresAt).toEqual(b.expiresAt);
  });
  it("редът е изтрит между записа и потвърждението → потвърждението казва „няма го“, за да свали ботът ролята", async () => {
    const a = await put();
    await settleRemoval(await prisma.tempRole.findUnique({ where: { id: a.id } }), { notify: ok() });
    expect(await confirmTempRole(SID, a.id, { hours: 2, via: "discord" })).toEqual({ ok: false });
  });
  it("провалено връщане се повтаря на следващата минута и потвърждение го спира", async () => {
    await expired();
    let up = false;
    const notify = vi.fn(async (event) => {
      if (event === "TEMP_ROLE_EXPIRE") { await put({ hours: 5 }); return { ok: true }; }
      return up ? { ok: true } : { botError: "timeout", botStatus: null };
    });
    await expireTempRoles({ notify });
    let [r] = await prisma.tempRole.findMany();
    expect([r.appliedAt, r.lastError]).toEqual([null, "BOT_OFFLINE"]);
    up = true;
    await expireTempRoles({ notify, now: new Date(Date.now() + 61_000) });
    [r] = await prisma.tempRole.findMany();
    expect(r.appliedAt).not.toBeNull();
    expect([r.lastError, r.nextTryAt, r.attempts]).toEqual([null, null, 0]);
    notify.mockClear();
    await expireTempRoles({ notify, now: new Date(Date.now() + 122_000) });
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("връщането има същата надпревара като махането", () => {
  // Истински „Discord“: какво държи човекът след всяка заявка на бота.
  const world = (hook = async () => {}) => {
    const has = new Set();
    return { has, notify: vi.fn(async (event, { userId }) => {
      if (event === "TEMP_ROLE_RESTORE") has.add(userId); else has.delete(userId);
      await hook(event, userId);
      return { ok: true };
    }) };
  };
  const waiting = (userId, ago) => expired({ userId, appliedAt: null, expiresAt: new Date(Date.now() + HOUR), nextTryAt: new Date(Date.now() - ago), lastError: "BOT_OFFLINE", attempts: 1 });

  it("редът е махнат, докато чака в опашката → ролята не се дава", async () => {
    await waiting(MOD, 2000); await waiting(USER, 1000);
    const w = world(async (_e, userId) => { if (userId === MOD) await prisma.tempRole.deleteMany({ where: { userId: USER } }); });
    await expireTempRoles({ notify: w.notify });
    expect([...w.has]).toEqual([MOD]);
  });
  it("редът е изтрит, докато ботът я дава → ролята пада пак", async () => {
    await waiting(USER, 1000);
    const w = world(async (event) => { if (event === "TEMP_ROLE_RESTORE") await prisma.tempRole.deleteMany(); });
    await expireTempRoles({ notify: w.notify });
    expect([...w.has]).toEqual([]);
  });
  it("същото при махане от таблото → отговорът е „махната“, а не „подновена“", async () => {
    const a = await put();
    const old = await prisma.tempRole.findUnique({ where: { id: a.id } });
    await put({ hours: 10 });
    const w = world(async (event) => { if (event === "TEMP_ROLE_RESTORE") await prisma.tempRole.deleteMany(); });
    expect(await settleRemoval(old, { notify: w.notify })).toBe("removed");
    expect([...w.has]).toEqual([]);
  });
  it("изтрит и веднага даден наново (нов ред) → не се пипа: ролята е на новия", async () => {
    await waiting(USER, 1000);
    const w = world(async (event) => { if (event === "TEMP_ROLE_RESTORE") { await prisma.tempRole.deleteMany(); await put({ hours: 7 }); } });
    await expireTempRoles({ notify: w.notify });
    expect([...w.has]).toEqual([USER]);
    expect(await prisma.tempRole.count()).toBe(1);
  });
  it("собственият бот още се свързва → само този ред чака; другите роли и сървъри вървят", async () => {
    const other = (await makeServer({ id: "srv_other" })).id;
    await expired({ expiresAt: new Date(Date.now() - 5000) });
    await expired({ roleId: ROLE2 });
    await waiting(MOD, 2000);
    await prisma.tempRole.create({ data: { serverId: other, userId: USER, roleId: ROLE, expiresAt: new Date(Date.now() + HOUR), nextTryAt: new Date(Date.now() - 1000) } });
    const notify = vi.fn(async (_e, { serverId, roleId }) => (serverId === SID && roleId === ROLE ? { ok: false, code: "BOT_CONNECTING" } : { ok: true }));
    expect(await expireTempRoles({ notify })).toMatchObject({ removed: 1, restored: 1, failed: 2 });
    const r = await prisma.tempRole.findFirst({ where: { serverId: SID, userId: USER, roleId: ROLE } });
    expect([r.lastError, r.attempts]).toEqual(["BOT_CONNECTING", 0]);
    expect(r.nextTryAt.getTime()).toBeGreaterThan(Date.now());
  });
});

describe("лични данни", () => {
  it("изтриване: роля, дадена, докато то върви, също се сваля", async () => {
    await expired({ expiresAt: new Date(Date.now() + HOUR) });
    let again = true;
    bot.call.mockImplementation(async (event) => {
      if (event === "TEMP_ROLE_EXPIRE" && again) { again = false; const x = await put({ hours: 9 }); await confirmTempRole(SID, x.id, { hours: 9, via: "discord" }); }
      return { ok: true };
    });
    const r = await eraseDiscordUser(USER, { scope: "identity", via: "bot", requestedBy: USER });
    expect(r.ok).toBe(true);
    expect(await prisma.tempRole.count()).toBe(0);
    expect(bot.call.mock.calls.filter(([e]) => e === "TEMP_ROLE_EXPIRE")).toHaveLength(2);
    expect(r.counts.tempRoleRevoked).toBe(2);
  });
  it("изтриване: редовете на човека ги няма, а в чуждите „дал я“ е празно", async () => {
    await makeUser(USER);
    await expired({ expiresAt: new Date(Date.now() + HOUR) });
    await expired({ userId: MOD, grantedById: USER, expiresAt: new Date(Date.now() + HOUR) });
    const r = await eraseDiscordUser(USER, { scope: "identity", via: "bot", requestedBy: USER });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const rows = await prisma.tempRole.findMany();
    expect(rows.map((x) => [x.userId, x.grantedById])).toEqual([[MOD, null]]);
    expect(r.counts.tempRoles).toBe(1);
  });
  it("изтрит сървър → редовете падат по каскада", async () => {
    await expired();
    await prisma.server.delete({ where: { id: SID } });
    expect(await prisma.tempRole.count()).toBe(0);
  });
});
