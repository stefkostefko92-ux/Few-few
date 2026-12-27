// backend/src/__tests__/discordEntitlements.test.js
// POST /api/discord/entitlement + /entitlements/reconcile — Discord-native
// monetization grant/revoke. Money-critical mutual-exclusion rule: a Discord
// event must NEVER touch a Stripe-provisioned server, and grants/revokes must
// be idempotent (Discord redelivers gateway events).
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.API_SECRET = "bot-secret-test";
process.env.DISCORD_SKU_PREMIUM = "sku_prem";
process.env.DISCORD_SKU_WHITELABEL = "sku_wl";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const discordEntitlementsRouter = (await import("../routes/discordEntitlements.js")).default;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/discord", discordEntitlementsRouter);
  return app;
}

function authed(method, path) {
  return request(buildApp())[method](path).set("x-bot-secret", "bot-secret-test");
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("POST /entitlement — grant", () => {
  it("grants premium to a new, non-Stripe server (idempotent no-op fields set)", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      id: "g1", plan: "free", planSource: null, stripeSubscriptionId: null, discordEntitlementId: null, archiveRetentionDays: 30,
    });

    const res = await authed("post", "/api/discord/entitlement").send({
      type: "create",
      entitlement: { id: "ent1", skuId: "sku_prem", guildId: "g1", userId: "u1", endsAt: null },
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, granted: true, plan: "premium" });
    expect(prismaMock.server.update).toHaveBeenCalledWith({
      where: { id: "g1" },
      // K2 (решение на собственика 16.12.2026): покупката пази избрания срок — без
      // `archiveRetentionDays` в записа; „без срок“ е избор в таблото.
      data: { isPremium: true, plan: "premium", planSource: "discord", discordEntitlementId: "ent1", discordSkuId: "sku_prem", paidAccessEndedAt: null, pastDueSince: null },
    });
  });

  it("RT2: право през Discord чисти стария Stripe маркер pastDueSince (нощният dunning не сваля платения план)", async () => {
    // Мъртъв Stripe абонамент (canceled) с останал pastDueSince от закъсняло легаси събитие.
    prismaMock.server.findUnique.mockResolvedValue({
      id: "g1", plan: "free", planSource: "stripe", stripeSubscriptionId: "sub_old", stripeStatus: "canceled",
      pastDueSince: new Date("2026-11-01T00:00:00.000Z"), discordEntitlementId: null, archiveRetentionDays: 30,
    });

    const res = await authed("post", "/api/discord/entitlement").send({
      type: "create",
      entitlement: { id: "ent9", skuId: "sku_wl", guildId: "g1", userId: "u1", endsAt: null },
    });

    expect(res.status).toBe(200);
    expect(prismaMock.server.update).toHaveBeenCalledTimes(1);
    expect(prismaMock.server.update.mock.calls[0][0].data).toMatchObject({ planSource: "discord", pastDueSince: null });
  });

  it("сървър, чийто Discord план е изтекъл (plan free), при нов абонамент пази срока си", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      id: "g1", plan: "free", planSource: "discord", stripeSubscriptionId: null, discordEntitlementId: null, archiveRetentionDays: 30,
    });
    await authed("post", "/api/discord/entitlement").send({
      type: "create",
      entitlement: { id: "ent2", skuId: "sku_prem", guildId: "g1", userId: "u1", endsAt: null },
    });
    expect(prismaMock.server.update.mock.calls[0][0].data).not.toHaveProperty("archiveRetentionDays");
  });

  // Ревю на Разбивача: срок, различен от подразбиращия се (сложен ръчно от персонала), не се
  // пипа — същото правило като syncServerPaidFlag (иначе двата пътя си противоречат).
  it("нов абонамент НЕ пипа срок, различен от 30 (напр. 7, сложен от персонала)", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      id: "g1", plan: "free", planSource: null, stripeSubscriptionId: null, discordEntitlementId: null, archiveRetentionDays: 7,
    });
    await authed("post", "/api/discord/entitlement").send({
      type: "create",
      entitlement: { id: "ent3", skuId: "sku_prem", guildId: "g1", userId: "u1", endsAt: null },
    });
    expect(prismaMock.server.update.mock.calls[0][0].data).not.toHaveProperty("archiveRetentionDays");
  });

  it("ignores a Stripe-provisioned server (never overwrites a paying Stripe customer)", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      // К15.1 — „плащащ“ = жив статус; без stripeStatus абонаментът е мъртъв и не блокира.
      id: "g1", plan: "whitelabel", planSource: "stripe", stripeSubscriptionId: "sub_1", stripeStatus: "active", discordEntitlementId: null,
    });

    const res = await authed("post", "/api/discord/entitlement").send({
      type: "create",
      entitlement: { id: "ent1", skuId: "sku_prem", guildId: "g1" },
    });

    expect(res.status).toBe(200);
    expect(res.body.ignored).toMatch(/Stripe/i);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("is idempotent — regranting the exact same entitlement+plan is a no-op", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      id: "g1", plan: "premium", planSource: "discord", stripeSubscriptionId: null, discordEntitlementId: "ent1",
    });

    const res = await authed("post", "/api/discord/entitlement").send({
      type: "update",
      entitlement: { id: "ent1", skuId: "sku_prem", guildId: "g1" },
    });

    expect(res.status).toBe(200);
    expect(res.body.alreadyGranted).toBe(true);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });
});

// Одит за готовност (14.12.2026): сървър с White-label (W), чийто собственик откаже стария
// си Premium (P), получаваше ENTITLEMENT_UPDATE за P с бъдещ endsAt → grant го сваляше до
// premium, а при изтичане на P revoke-ът го сваляше до free, въпреки че плаща W.
describe("POST /entitlement — по-нисък план не сваля по-висок (ранг)", () => {
  it("update на по-евтин entitlement НЕ презаписва активен по-висок план от друг entitlement", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      id: "g1", plan: "whitelabel", planSource: "discord", stripeSubscriptionId: null, discordEntitlementId: "entW",
    });
    const res = await authed("post", "/api/discord/entitlement").send({
      type: "update",
      entitlement: { id: "entP", skuId: "sku_prem", guildId: "g1", userId: "u1", endsAt: "2099-01-01T00:00:00Z" },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, ignored: "lower plan than the active Discord entitlement" });
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });
  it("по-висок план от нов entitlement надгражда (premium → whitelabel)", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      id: "g1", plan: "premium", planSource: "discord", stripeSubscriptionId: null, discordEntitlementId: "entP",
    });
    const res = await authed("post", "/api/discord/entitlement").send({
      type: "create",
      entitlement: { id: "entW", skuId: "sku_wl", guildId: "g1", userId: "u1", endsAt: null },
    });
    expect(res.body).toMatchObject({ ok: true, granted: true, plan: "whitelabel" });
    expect(prismaMock.server.update.mock.calls[0][0].data).not.toHaveProperty("archiveRetentionDays");
  });
  it("същият план с нов entitlement id (подновяване) сменя id-то", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      id: "g1", plan: "premium", planSource: "discord", stripeSubscriptionId: null, discordEntitlementId: "entOld",
    });
    const res = await authed("post", "/api/discord/entitlement").send({
      type: "create",
      entitlement: { id: "entNew", skuId: "sku_prem", guildId: "g1", userId: "u1", endsAt: null },
    });
    expect(res.body).toMatchObject({ ok: true, granted: true, plan: "premium" });
    expect(prismaMock.server.update.mock.calls[0][0].data.discordEntitlementId).toBe("entNew");
    // Подновяване на вече платен сървър не пипа срока — той може да е избран от оператора.
    expect(prismaMock.server.update.mock.calls[0][0].data).not.toHaveProperty("archiveRetentionDays");
  });
  it("reconcile с два активни entitlement-а на един сървър: печели по-високият, независимо от реда", async () => {
    let server = { id: "g1", plan: "free", planSource: null, stripeSubscriptionId: null, discordEntitlementId: null };
    prismaMock.server.findUnique.mockImplementation(async () => ({ ...server }));
    prismaMock.server.update.mockImplementation(async ({ data }) => { server = { ...server, ...data }; return server; });
    prismaMock.server.findMany.mockImplementation(async () => [{ id: "g1", discordEntitlementId: server.discordEntitlementId }]);
    const res = await authed("post", "/api/discord/entitlements/reconcile").send({
      entitlements: [
        { id: "entW", skuId: "sku_wl", guildId: "g1", userId: "u1", endsAt: null },
        { id: "entP", skuId: "sku_prem", guildId: "g1", userId: "u1", endsAt: null },
      ],
    });
    expect(res.status).toBe(200);
    expect(server.plan).toBe("whitelabel");
    expect(server.discordEntitlementId).toBe("entW");
    expect(res.body.revoked).toBe(0);
  });
});

// Червен екип F1 (14.12.2026): записаният по-висок W е изтекъл, без да дойде събитие; P е активен.
// Гардът по ранг игнорираше P, после същият reconcile отнемаше W → free за до 6 ч.
describe("reconcile: остарял по-висок план не блокира активния по-нисък", () => {
  it("W го няма в активните, P е активен → premium/P, без прозорец до free", async () => {
    let server = { id: "g1", plan: "whitelabel", planSource: "discord", stripeSubscriptionId: null, discordEntitlementId: "entW" };
    prismaMock.server.findUnique.mockImplementation(async () => ({ ...server }));
    prismaMock.server.update.mockImplementation(async ({ data }) => { server = { ...server, ...data }; return server; });
    prismaMock.server.findMany.mockImplementation(async () => [{ id: "g1", discordEntitlementId: server.discordEntitlementId }]);
    const res = await authed("post", "/api/discord/entitlements/reconcile").send({
      entitlements: [{ id: "entP", skuId: "sku_prem", guildId: "g1", userId: "u1", endsAt: null }],
    });
    expect(res.status).toBe(200);
    expect(server.plan).toBe("premium");
    expect(server.discordEntitlementId).toBe("entP");
    expect(res.body.revoked).toBe(0);
  });
});

describe("POST /entitlement — revoke", () => {
  it("revokes only when planSource=discord AND the entitlementId matches exactly", async () => {
    // Стейтфул мок: реалният Prisma чете ОБНОВЕНИЯ ред вътре в транзакцията,
    // затова syncServerPaidFlag вижда planSource=null и сваля premium-а.
    // Статичен мок би върнал planSource="discord" и grandfather защитата
    // (lib/premium.js) щеше да задържи premium — фалшив провал.
    let row = { id: "g1", isPremium: true, plan: "premium", planSource: "discord",
                stripeSubscriptionId: null, discordEntitlementId: "ent1", discordSkuId: "sku_prem" };
    prismaMock.server.findUnique.mockImplementation(async () => ({ ...row }));
    prismaMock.server.update.mockImplementation(async ({ data }) => { row = { ...row, ...data }; return row; });
    prismaMock.server.updateMany.mockImplementation(async ({ data }) => { row = { ...row, ...data }; return { count: 1 }; });

    const res = await authed("post", "/api/discord/entitlement").send({
      type: "delete",
      entitlement: { id: "ent1", skuId: "sku_prem", guildId: "g1" },
    });

    expect(res.status).toBe(200);
    expect(res.body.revoked).toBe(true);
    // Revoke чисти плановите полета; isPremium се пресмята отделно през
    // syncServerPaidFlag (за да не изгаси сървър с безплатен грант) → false тук.
    // А1: плюс котвата за прозореца за експорт (виж launchData.test.js).
    // Условно (3.24.1): две еднакви събития наведнъж не бива да отнемат два пъти.
    expect(prismaMock.server.updateMany).toHaveBeenCalledWith({
      where: { id: "g1", planSource: "discord", discordEntitlementId: "ent1" },
      data: {
        plan: "free", planSource: null, discordEntitlementId: null, discordSkuId: null,
        paidAccessEndedAt: expect.any(Date),
      },
    });
    expect(prismaMock.server.update).toHaveBeenCalledWith({
      where: { id: "g1" },
      data: { isPremium: false },
    });
  });

  // 3.18.0 (В6): краят на собствената Discord покупка не пипа безплатния грант,
  // а сървърът с активен грант остава платен (isPremium не пада).
  it("сървър с активен безплатен грант остава платен и грантът е непокътнат", async () => {
    let row = { id: "g1", isPremium: true, plan: "whitelabel", planSource: "discord",
                stripeSubscriptionId: null, discordEntitlementId: "ent1", discordSkuId: "sku_wl",
                grantPlan: "whitelabel", grantUntil: new Date(Date.now() + 30 * 864e5) };
    prismaMock.server.findUnique.mockImplementation(async () => ({ ...row }));
    prismaMock.server.update.mockImplementation(async ({ data }) => { row = { ...row, ...data }; return row; });
    prismaMock.server.updateMany.mockImplementation(async ({ data }) => { row = { ...row, ...data }; return { count: 1 }; });

    const res = await authed("post", "/api/discord/entitlement").send({
      type: "delete",
      entitlement: { id: "ent1", skuId: "sku_wl", guildId: "g1" },
    });

    expect(res.status).toBe(200);
    expect(res.body.revoked).toBe(true);
    expect(row.isPremium).toBe(true);
    expect(row.grantPlan).toBe("whitelabel");
    for (const [{ data }] of [...prismaMock.server.update.mock.calls, ...prismaMock.server.updateMany.mock.calls]) {
      expect(Object.keys(data).some((k) => k.startsWith("grant"))).toBe(false);
    }
  });

  it("refuses to revoke a server owned by a DIFFERENT entitlement id", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      id: "g1", planSource: "discord", discordEntitlementId: "some-other-entitlement", discordSkuId: "sku_prem",
    });

    const res = await authed("post", "/api/discord/entitlement").send({
      type: "delete",
      entitlement: { id: "ent1", skuId: "sku_prem", guildId: "g1" },
    });

    expect(res.status).toBe(200);
    expect(res.body.ignored).toBeDefined();
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });
});

describe("POST /entitlements/reconcile", () => {
  it("grants entitlements missed while the bot was offline", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      id: "g1", plan: "free", planSource: null, stripeSubscriptionId: null, discordEntitlementId: null,
    });
    prismaMock.server.findMany.mockResolvedValue([]); // no discord-provisioned servers to consider for revoke

    const res = await authed("post", "/api/discord/entitlements/reconcile").send({
      entitlements: [{ id: "ent1", skuId: "sku_prem", guildId: "g1", endsAt: null }],
    });

    expect(res.status).toBe(200);
    expect(res.body.granted).toBe(1);
    expect(prismaMock.server.update).toHaveBeenCalledWith({
      where: { id: "g1" },
      data: expect.objectContaining({ isPremium: true, plan: "premium", planSource: "discord" }),
    });
  });

  it("revokes discord-provisioned servers whose entitlement disappeared from the active set", async () => {
    // One active entitlement (g1, granted no-op) + one discord-provisioned
    // server (g2) whose entitlement is no longer active → revoked.
    // Стейтфул (както при revoke по-горе): syncServerPaidFlag чете реда СЛЕД
    // update-а в същата транзакция, затова planSource вече е null и grandfather
    // защитата не се задейства.
    const rows = {
      g1: { id: "g1", isPremium: true, plan: "premium", planSource: "discord",
            stripeSubscriptionId: null, discordEntitlementId: "ent1" },
      g2: { id: "g2", isPremium: true, plan: "premium", planSource: "discord",
            stripeSubscriptionId: null, discordEntitlementId: "ent-gone", discordSkuId: "sku_prem", },
    };
    prismaMock.server.findUnique.mockImplementation(async ({ where }) =>
      rows[where.id] ? { ...rows[where.id] } : null);
    prismaMock.server.update.mockImplementation(async ({ where, data }) => {
      rows[where.id] = { ...rows[where.id], ...data };
      return rows[where.id];
    });
    prismaMock.server.updateMany.mockImplementation(async ({ where, data }) => {
      rows[where.id] = { ...rows[where.id], ...data };
      return { count: 1 };
    });
    prismaMock.server.findMany.mockResolvedValue([{ id: "g2", discordEntitlementId: "ent-gone" }]);

    const res = await authed("post", "/api/discord/entitlements/reconcile").send({
      entitlements: [{ id: "ent1", skuId: "sku_prem", guildId: "g1", endsAt: null }],
    });

    expect(res.status).toBe(200);
    expect(res.body.revoked).toBe(1);
    expect(prismaMock.server.updateMany).toHaveBeenCalledWith({
      where: { id: "g2", planSource: "discord", discordEntitlementId: "ent-gone" },
      data: expect.objectContaining({ plan: "free", planSource: null }),
    });
    expect(prismaMock.server.update).toHaveBeenCalledWith({
      where: { id: "g2" },
      data: { isPremium: false },
    });
  });

  it("the empty-active guard skips revoke when the active list is empty but discord-provisioned servers exist", async () => {
    prismaMock.server.findMany.mockResolvedValue([{ id: "g2", discordEntitlementId: "ent-x" }]);

    const res = await authed("post", "/api/discord/entitlements/reconcile").send({ entitlements: [] });

    expect(res.status).toBe(200);
    expect(res.body.skipped).toBe("empty-active-guard");
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });
});
