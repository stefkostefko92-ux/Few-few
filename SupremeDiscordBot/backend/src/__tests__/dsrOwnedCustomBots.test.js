// backend/src/__tests__/dsrOwnedCustomBots.test.js
// 3.18.0, К16.2 и К16.3 (docs/AGENCY_REMOVAL_SPEC.md) — изтриване на акаунт и белият бот.
// Преди: `eraseDiscordUser` не пипаше `Server.customBotToken/Name/Avatar` на сървърите, които човекът
// притежава — ботът продължаваше да тръгва с токена на изтрития клиент, а отговорът на таблото
// наричаше останалото „non-identifying“, макар `User.id` да е самото Discord ID. Писани ПРЕДИ кода.
//
//   К16.2 — и двата обхвата (identity, full) зачистват токена/името/аватара на сървърите с ownerId = uid;
//           броят влиза в `counts.ownedCustomBots` на DSR_ERASED; стъпката е в същата транзакция;
//           сървър на друг собственик си пази токена.
//   К16.3 — отговорът на POST /api/gdpr/delete-account не казва „non-identifying“, казва, че остава
//           Discord ID-то и какво остава за сървърите, които човекът притежава.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const notifyBot = vi.fn();
const reconcileWhitelabel = vi.fn();
vi.mock("../services/botNotifier.js", () => ({ notifyBot, reconcileWhitelabel, dmUser: vi.fn() }));

const USER = { id: "123456789012345678", username: "stefan", discriminator: "0", globalRole: "USER" };
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req, _res, next) => { req.session = { userId: USER.id }; next(); },
  loadUser: (req, _res, next) => { req.user = req.user || { ...USER }; next(); },
}));

const { eraseDiscordUser } = await import("../lib/dsr.js");
const { default: gdprRouter, subjectRightsLimiter } = await import("../routes/gdpr.js");

const gdprApp = () => {
  const a = express();
  a.use(express.json());
  a.use("/api/gdpr", gdprRouter);
  return a;
};

beforeEach(async () => {
  vi.resetAllMocks();
  await subjectRightsLimiter.resetKey(USER.id);
  prismaMock.user.findUnique.mockResolvedValue({ ...USER });
  prismaMock.server.count.mockResolvedValue(0);
  prismaMock.server.findMany.mockResolvedValue([]);
  prismaMock.ticketMessage.findMany.mockResolvedValue([]);
  prismaMock.ticket.findMany.mockResolvedValue([]);
  prismaMock.shopPurchase.findMany.mockResolvedValue([]);
  prismaMock.giveaway.findMany.mockResolvedValue([]);
  prismaMock.server.updateMany.mockResolvedValue({ count: 0 });
  prismaMock.$transaction.mockImplementation(async (arg) => (typeof arg === "function" ? arg(prismaMock) : Promise.all(arg)));
  notifyBot.mockResolvedValue({ ok: true });
});

const ownedClears = () => prismaMock.server.updateMany.mock.calls
  .map((c) => c[0])
  .filter((q) => q?.where?.ownerId === USER.id && q.data?.customBotToken === null);
const auditOf = (action) => prismaMock.auditLog.create.mock.calls.map((c) => c[0].data).find((d) => d.action === action);

describe("К16.2 — изтриването на акаунт зачиства белия бот на притежаваните сървъри", () => {
  it.each(["identity", "full"])("обхват %s: server.updateMany с where ownerId = uid занулява токена, името и аватара", async (scope) => {
    const r = await eraseDiscordUser(USER.id, { scope, via: "admin", requestedBy: null });
    expect(r.ok).toBe(true);
    const calls = ownedClears();
    expect(calls, "няма server.updateMany за притежаваните сървъри").toHaveLength(1);
    expect(calls[0].data).toMatchObject({ customBotToken: null, customBotName: null, customBotAvatar: null });
  });

  it("scope-ът е САМО по собственик: никога по чужд ownerId и без широк where", async () => {
    await eraseDiscordUser(USER.id, { scope: "identity", via: "bot", requestedBy: USER.id });
    for (const q of ownedClears()) {
      expect(q.where.ownerId).toBe(USER.id);
      expect(q.where).not.toHaveProperty("OR");
    }
    // нито един запис, който занулява токен, не е без ownerId (сървър на друг собственик си пази токена)
    const anyClear = prismaMock.server.updateMany.mock.calls.map((c) => c[0]).filter((q) => q?.data?.customBotToken === null);
    expect(anyClear.every((q) => q.where?.ownerId === USER.id)).toBe(true);
    expect(anyClear.length).toBeGreaterThan(0);
  });

  // LR10: броят е на сървърите с бял токен (ownedBotServerIds), не на всички притежавани сървъри.
  const ownedBots = (ids) => prismaMock.server.findMany.mockImplementation(async (q) =>
    (q?.where?.ownerId === USER.id && q.where.customBotToken ? ids.map((id) => ({ id })) : []));

  it("броят отива в counts.ownedCustomBots (резултат и метаданни на DSR_ERASED)", async () => {
    ownedBots(["s1", "s2"]);
    prismaMock.server.updateMany.mockResolvedValue({ count: 2 });
    const r = await eraseDiscordUser(USER.id, { scope: "identity", via: "dashboard", requestedBy: USER.id });
    expect(r.counts.ownedCustomBots).toBe(2);
    expect(auditOf("DSR_ERASED").metadata.counts.ownedCustomBots).toBe(2);
  });

  it("LR10: 5 притежавани сървъра, само 1 с бял токен → ownedCustomBots е 1, не 5", async () => {
    ownedBots(["s1"]);
    prismaMock.server.updateMany.mockResolvedValue({ count: 5 });
    const r = await eraseDiscordUser(USER.id, { scope: "identity", via: "dashboard", requestedBy: USER.id });
    expect(r.counts.ownedCustomBots).toBe(1);
    expect(auditOf("DSR_ERASED").metadata.counts.ownedCustomBots).toBe(1);
  });

  it("човек без сървъри: ownedCustomBots е 0 и изтриването пак минава", async () => {
    prismaMock.server.updateMany.mockResolvedValue({ count: 0 });
    const r = await eraseDiscordUser(USER.id, { scope: "identity", via: "dashboard", requestedBy: USER.id });
    expect(r.ok).toBe(true);
    expect(r.counts.ownedCustomBots).toBe(0);
  });

  it("стъпката е в СЪЩАТА транзакция (върху tx обекта, не върху глобалния prisma)", async () => {
    const tx = createPrismaMock();
    tx.server.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.$transaction.mockImplementation(async (fn) => fn(tx));
    const r = await eraseDiscordUser(USER.id, { scope: "identity", via: "admin", requestedBy: null });
    expect(r.ok).toBe(true);
    const inTx = tx.server.updateMany.mock.calls.map((c) => c[0]).filter((q) => q?.data?.customBotToken === null);
    expect(inTx, "токенът не е зачистен през tx").toHaveLength(1);
    expect(inTx[0].where.ownerId).toBe(USER.id);
    const outside = prismaMock.server.updateMany.mock.calls.map((c) => c[0]).filter((q) => q?.data?.customBotToken === null);
    expect(outside, "зачистване извън транзакцията").toHaveLength(0);
  });

  it("всичко или нищо: провал на стъпката → ERASE_FAILED, одит DSR_ERASE_FAILED със стъпка ownedCustomBots, без DSR_ERASED", async () => {
    prismaMock.server.updateMany.mockRejectedValue(new Error("connection reset"));
    const r = await eraseDiscordUser(USER.id, { scope: "identity", via: "dashboard", requestedBy: USER.id });
    expect(r).toMatchObject({ ok: false, code: "ERASE_FAILED" });
    expect(auditOf("DSR_ERASED"), "одитът не бива да твърди успех").toBeUndefined();
    const failed = auditOf("DSR_ERASE_FAILED");
    expect(failed.metadata.step).toBe("ownedCustomBots");
    expect(JSON.stringify(failed.metadata)).not.toContain("connection reset");
  });
});

// KB2/DC1 (ревю на 3.18.0): токенът се трие от базата, но работещият бял клиент оставаше логнат до
// метлата на бота (6 ч). След commit — reconcileWhitelabel(serverId) за всеки притежаван сървър, който
// е имал бял токен, без чакане (същият път като jobs/dunning.js и routes/stripe.js).
describe("KB2/DC1 — след изтриването ботът сваля белия клиент веднага", () => {
  const OWNED = [{ id: "srv_a" }, { id: "srv_b" }];
  const ownedWithTokenQuery = (q) => q?.where?.ownerId === USER.id && q?.where?.customBotToken && "not" in q.where.customBotToken;

  function wireOwned(rows = OWNED, client = prismaMock) {
    client.server.findMany.mockImplementation(async (q) => (ownedWithTokenQuery(q) ? rows : []));
  }

  it("reconcileWhitelabel(serverId) за всеки притежаван сървър с бял токен", async () => {
    wireOwned();
    const r = await eraseDiscordUser(USER.id, { scope: "identity", via: "admin", requestedBy: null });
    expect(r.ok).toBe(true);
    expect(reconcileWhitelabel.mock.calls.map((c) => c[0]).sort()).toEqual(["srv_a", "srv_b"]);
  });

  it("списъкът се взима В транзакцията (през tx), преди зануляването", async () => {
    const tx = createPrismaMock();
    tx.server.updateMany.mockResolvedValue({ count: 2 });
    const order = [];
    tx.server.findMany.mockImplementation(async (q) => { if (ownedWithTokenQuery(q)) { order.push("find"); return OWNED; } return []; });
    tx.server.updateMany.mockImplementation(async (q) => { if (q?.data?.customBotToken === null) order.push("clear"); return { count: 2 }; });
    prismaMock.$transaction.mockImplementation(async (fn) => fn(tx));
    await eraseDiscordUser(USER.id, { scope: "identity", via: "admin", requestedBy: null });
    expect(order).toEqual(["find", "clear"]);
    expect(prismaMock.server.findMany.mock.calls.filter((c) => ownedWithTokenQuery(c[0]))).toHaveLength(0);
  });

  it("извикването е СЛЕД commit: по време на транзакцията ботът не е викан", async () => {
    wireOwned();
    let calledInsideTx = false;
    prismaMock.$transaction.mockImplementation(async (fn) => {
      const out = await fn(prismaMock);
      calledInsideTx = reconcileWhitelabel.mock.calls.length > 0;
      return out;
    });
    await eraseDiscordUser(USER.id, { scope: "identity", via: "admin", requestedBy: null });
    expect(calledInsideTx).toBe(false);
    expect(reconcileWhitelabel).toHaveBeenCalledTimes(2);
  });

  it("транзакцията се провали → ботът НЕ се вика (токенът си е в базата)", async () => {
    wireOwned();
    prismaMock.server.updateMany.mockRejectedValue(new Error("connection reset"));
    const r = await eraseDiscordUser(USER.id, { scope: "identity", via: "admin", requestedBy: null });
    expect(r.ok).toBe(false);
    expect(reconcileWhitelabel).not.toHaveBeenCalled();
  });

  it("без чакане: бавен/увиснал бот не задържа изтриването", async () => {
    wireOwned();
    reconcileWhitelabel.mockImplementation(() => new Promise(() => {})); // никога не свършва
    const r = await eraseDiscordUser(USER.id, { scope: "identity", via: "admin", requestedBy: null });
    expect(r.ok).toBe(true);
  });

  it("отхвърлен reconcile не проваля изтриването", async () => {
    wireOwned();
    reconcileWhitelabel.mockRejectedValue(new Error("bot down"));
    const r = await eraseDiscordUser(USER.id, { scope: "identity", via: "admin", requestedBy: null });
    expect(r.ok).toBe(true);
  });

  it("никакви сървъри с бял токен → ботът не се вика", async () => {
    wireOwned([]);
    await eraseDiscordUser(USER.id, { scope: "identity", via: "admin", requestedBy: null });
    expect(reconcileWhitelabel).not.toHaveBeenCalled();
  });
});

describe("К16.3 — отговорът на изтриването казва истината за останалото", () => {
  const del = async () => {
    prismaMock.server.updateMany.mockResolvedValue({ count: 1 });
    return request(gdprApp()).post("/api/gdpr/delete-account").send({ confirmDiscordId: USER.id });
  };

  it("успех: 200 с ok:true и съобщение", async () => {
    const res = await del();
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.message).toEqual(expect.any(String));
  });

  it("съобщението не нарича остатъка „non-identifying“", async () => {
    const res = await del();
    expect(res.body.message).not.toMatch(/non-?identifying/i);
  });

  it("съобщението казва, че остава самото Discord ID", async () => {
    const res = await del();
    expect(res.body.message).toMatch(/Discord (user )?ID/i);
  });

  it("съобщението казва какво остава за сървърите, които човекът притежава", async () => {
    const res = await del();
    expect(res.body.message).toMatch(/servers?/i);
    expect(res.body.message).toMatch(/\bown(s|ed)?\b|\bowner/i);
  });
});
