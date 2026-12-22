// backend/src/__tests__/billingProvider.test.js
// v3.3 — плащанията са САМО през Discord (решение на собственика, 12.09.2026).
//
// Гейтва: (1) lib/billing.js — провайдър по подразбиране discord, Stripe продажба
// само при stripe/both; (2) Stripe checkout (per-server) → 410 при
// Discord-only, позволен при stripe; (3) GET /api/billing/config без тайни;
// (4) GET /api/billing/:serverId — един източник на правата („source“).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.STRIPE_SECRET_KEY = "sk_test_fake";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_fake";
process.env.FRONTEND_URL = "https://supreme.example.com";
process.env.STRIPE_PRICE_PREMIUM_MONTH = "price_pm";
process.env.DISCORD_CLIENT_ID = "app123";
process.env.DISCORD_SKU_PREMIUM = "sku_prem";
process.env.DISCORD_SKU_WHITELABEL = "sku_wl";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const stripeInstance = {
  webhooks: { constructEvent: vi.fn() },
  customers: { create: vi.fn() },
  checkout: { sessions: { create: vi.fn() } },
  // К14 — сесията минава през lib/stripePortal.js, който първо търси конфигурация „само за управление“.
  billingPortal: { sessions: { create: vi.fn() }, configurations: { list: vi.fn(), create: vi.fn() } },
  subscriptions: { retrieve: vi.fn(), cancel: vi.fn() },
};
vi.mock("stripe", () => ({ default: vi.fn(function () { return stripeInstance; }) })); // function, не arrow: vitest ≥4 строи мока с `new`
vi.mock("../services/botNotifier.js", () => ({
  notifyBot: vi.fn(), dmUser: vi.fn(), reconcileWhitelabel: vi.fn(),
}));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req, _res, next) => { req.session = { userId: "u1" }; next(); },
  loadUser: (req, _res, next) => { req.user = { id: "u1", globalRole: "USER" }; next(); },
  requireServerAdmin: (_req, _res, next) => next(),
  requireBotSecret: (_req, _res, next) => next(),
}));

const billing = await import("../lib/billing.js");
const stripeRouter = (await import("../routes/stripe.js")).default;
const billingRouter = (await import("../routes/billing.js")).default;

const app = express();
app.use(express.json());
app.use("/api/stripe", stripeRouter);
app.use("/api/billing", billingRouter);

beforeEach(() => { vi.resetAllMocks(); delete process.env.BILLING_PROVIDER; });
afterEach(() => { delete process.env.BILLING_PROVIDER; });

describe("lib/billing — провайдърът", () => {
  it("по подразбиране е discord; Stripe НЕ продава", () => {
    expect(billing.billingProvider()).toBe("discord");
    expect(billing.stripePurchasesEnabled()).toBe(false);
    expect(billing.discordPurchasesEnabled()).toBe(true);
  });

  it("непозната стойност пада на discord (fail-closed към единствения позволен път)", () => {
    process.env.BILLING_PROVIDER = "paypal";
    expect(billing.billingProvider()).toBe("discord");
    expect(billing.stripePurchasesEnabled()).toBe(false);
  });

  it("stripe/both включват Stripe продажбата; both пази и Discord", () => {
    process.env.BILLING_PROVIDER = "stripe";
    expect(billing.stripePurchasesEnabled()).toBe(true);
    expect(billing.discordPurchasesEnabled()).toBe(false);
    process.env.BILLING_PROVIDER = "BOTH";
    expect(billing.stripePurchasesEnabled()).toBe(true);
    expect(billing.discordPurchasesEnabled()).toBe(true);
  });

  it("каталогът е САМО месечен и само Premium/White-label (Discord няма годишни)", () => {
    expect(Object.keys(billing.DISCORD_PLANS)).toEqual(["premium", "whitelabel"]);
    for (const p of Object.values(billing.DISCORD_PLANS)) {
      expect(Object.keys(p)).toEqual(["label", "monthlyEur"]);
    }
    // Само двата плана имат SKU; всичко друго (вкл. free) → null, не чужд SKU.
    expect(billing.discordSkuFor("free")).toBeNull();
  });

  it("магазинът и SKU адресите са по официалния формат", () => {
    expect(billing.discordStoreUrl()).toBe("https://discord.com/application-directory/app123/store");
    expect(billing.discordSkuUrl("whitelabel")).toBe("https://discord.com/application-directory/app123/store/sku_wl");
  });

  it("missingDiscordBillingConfig изброява точно липсващото", () => {
    const saved = process.env.DISCORD_SKU_WHITELABEL;
    delete process.env.DISCORD_SKU_WHITELABEL;
    expect(billing.missingDiscordBillingConfig()).toEqual(["DISCORD_SKU_WHITELABEL"]);
    process.env.DISCORD_SKU_WHITELABEL = saved;
    expect(billing.missingDiscordBillingConfig()).toEqual([]);
  });
});

describe("Stripe checkout при Discord-only", () => {
  it("per-server create-checkout → 410 + адрес на магазина, без Stripe повикване", async () => {
    const res = await request(app)
      .post("/api/stripe/create-checkout/s1")
      .send({ plan: "premium", interval: "month", withdrawalConsent: true });
    expect(res.status).toBe(410);
    expect(res.body.code).toBe("STRIPE_PURCHASES_DISABLED");
    expect(res.body.store).toBe("https://discord.com/application-directory/app123/store");
    expect(stripeInstance.checkout.sessions.create).not.toHaveBeenCalled();
    expect(prismaMock.server.findUnique).not.toHaveBeenCalled();
  });

  it("при BILLING_PROVIDER=stripe гардът пропуска (стига до валидацията на тялото)", async () => {
    process.env.BILLING_PROVIDER = "stripe";
    const res = await request(app)
      .post("/api/stripe/create-checkout/s1")
      .send({ plan: "premium", interval: "month" }); // без съгласие → 400 от следващия гард
    expect(res.status).toBe(400);
    expect(res.body.code).toBeUndefined();
  });

  it("порталът за заварени абонати НЕ се гейтва от провайдъра (клиентът трябва да може да отмени)", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ id: "s1", stripeCustomerId: "cus_1" });
    stripeInstance.billingPortal.sessions.create.mockResolvedValue({ url: "https://billing.stripe.com/x" });
    // К14 — годна конфигурация „само за управление“ (иначе 503 PORTAL_UNAVAILABLE).
    const manageOnly = {
      id: "bpc_ok", active: true, metadata: { marker: "supreme_manage_only_v1" },
      features: {
        invoice_history: { enabled: true }, payment_method_update: { enabled: true },
        subscription_cancel: { enabled: true, mode: "at_period_end" }, subscription_update: { enabled: false },
      },
    };
    stripeInstance.billingPortal.configurations.list.mockImplementation(() => {
      const page = Promise.resolve({ data: [manageOnly], has_more: false });
      page[Symbol.asyncIterator] = async function* () { yield manageOnly; };
      return page;
    });
    const res = await request(app).post("/api/stripe/portal/s1").send({});
    expect(res.status).not.toBe(410);
    expect(stripeInstance.billingPortal.sessions.create).toHaveBeenCalled();
  });
});

describe("GET /api/billing/config", () => {
  it("публична конфигурация без тайни", async () => {
    const res = await request(app).get("/api/billing/config");
    expect(res.status).toBe(200);
    expect(res.body.provider).toBe("discord");
    expect(res.body.discord.plans.premium).toEqual({
      label: "Premium", monthlyEur: "4.99", skuId: "sku_prem",
      url: "https://discord.com/application-directory/app123/store/sku_prem",
    });
    expect(res.body.stripe.purchasesEnabled).toBe(false);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain("sk_test");
    expect(text).not.toContain("whsec");
  });
});

describe("GET /api/billing/:serverId — един източник на правата", () => {
  const base = {
    isPremium: false, plan: "free", planSource: null, premiumSince: null, billingInterval: null,
    discordEntitlementId: null, discordSkuId: null, discordSubscriptionId: null,
    discordSubscriptionStatus: null, discordCurrentPeriodEnd: null,
    stripeSubscriptionId: null, stripeStatus: null, stripeCustomerId: null,
    accessUntil: null, gracePlan: null,
    grantPlan: null, grantUntil: null, grantReason: null,
  };

  it("discord → source=discord, статусът е етикет по документацията", async () => {
    const end = new Date(Date.now() + 10 * 86400000);
    const row = { ...base, isPremium: true, plan: "whitelabel", planSource: "discord",
      discordEntitlementId: "ent1", discordSkuId: "sku_wl", discordSubscriptionId: "subs1",
      discordSubscriptionStatus: 2, discordCurrentPeriodEnd: end };
    prismaMock.server.findUnique.mockResolvedValue(row);
    const res = await request(app).get("/api/billing/s1");
    expect(res.status).toBe(200);
    expect(res.body.source).toBe("discord");
    expect(res.body.plan).toBe("whitelabel");
    expect(res.body.discord.statusLabel).toBe("ending");
    expect(res.body.discord.manageUrl).toBe("https://discord.com/application-directory/app123/store/sku_wl");
    expect(res.body.stripe.legacy).toBe(false);
  });

  it("заварен Stripe абонат → source=stripe, порталът е наличен", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ ...base, isPremium: true, plan: "premium",
      planSource: "stripe", stripeSubscriptionId: "sub_1", stripeStatus: "active", stripeCustomerId: "cus_1" });
    const res = await request(app).get("/api/billing/s1");
    expect(res.body.source).toBe("stripe");
    expect(res.body.stripe).toMatchObject({ legacy: true, status: "active", portalAvailable: true });
  });

  it("гратис след отмяна → source=grace; безплатен White-label грант → source=grant (3.18.0)", async () => {
    const future = new Date(Date.now() + 86400000);
    prismaMock.server.findUnique.mockResolvedValue({ ...base, isPremium: true, accessUntil: future, gracePlan: "premium" });
    let res = await request(app).get("/api/billing/s1");
    expect(res.body.source).toBe("grace");
    expect(res.body.graceActive).toBe(true);
    expect(res.body.grant).toBeNull();

    prismaMock.server.findUnique.mockResolvedValue({ ...base, isPremium: true, grantPlan: "whitelabel", grantUntil: future, grantReason: "agency_ended" });
    res = await request(app).get("/api/billing/s1");
    expect(res.body.source).toBe("grant");
    expect(res.body.grant).toEqual({ plan: "whitelabel", until: future.toISOString(), reason: "agency_ended" });
  });

  // А1 (docs/LAUNCH_READINESS_SPEC.md): таблото показва експорта, докато трае
  // 30-дневният прозорец след края на абонамент през Discord.
  it("А1: приключил абонамент през Discord → exportUntil е 30 дни след края, планът е free", async () => {
    const ended = new Date(Date.now() - 5 * 86400000);
    prismaMock.server.findUnique.mockResolvedValue({ ...base, paidAccessEndedAt: ended, trialEndsAt: null });
    const res = await request(app).get("/api/billing/s1");
    expect(res.body.isPremium).toBe(false);
    expect(res.body.plan).toBe("free");
    expect(res.body.exportUntil).toBe(new Date(ended.getTime() + 30 * 86400000).toISOString());
    // Заявката наистина иска полето от базата — иначе в продукция щеше да е undefined.
    expect(prismaMock.server.findUnique.mock.calls.some(([q]) => q?.select?.paidAccessEndedAt === true)).toBe(true);
  });

  it("А1: след 30-те дни и за сървър без платен период → exportUntil е null", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ ...base, paidAccessEndedAt: new Date(Date.now() - 31 * 86400000), trialEndsAt: null });
    let res = await request(app).get("/api/billing/s1");
    expect(res.body.exportUntil).toBeNull();
    prismaMock.server.findUnique.mockResolvedValue({ ...base });
    res = await request(app).get("/api/billing/s1");
    expect(res.body.exportUntil).toBeNull();
  });

  it("непознат сървър → 404", async () => {
    prismaMock.server.findUnique.mockResolvedValue(null);
    const res = await request(app).get("/api/billing/nope");
    expect(res.status).toBe(404);
  });
});
