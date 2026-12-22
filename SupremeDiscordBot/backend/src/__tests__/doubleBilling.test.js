// backend/src/__tests__/doubleBilling.test.js
// 3.18.0 — К15 „Двойно плащане Discord + стар Stripe“ (docs/AGENCY_REMOVAL_SPEC.md).
//
// Договорът:
//   К15.1  hasLiveStripeSubscription(server) в lib/premium.js = има stripeSubscriptionId
//          И stripeStatus е в LIVE_OWN_SUB_STATUSES. Ползват го checkout пазачът и
//          grantEntitlement.
//   К15.2  Мъртъв Stripe (unpaid, paused, incomplete_expired, canceled, refunded,
//          disputed) не спира Discord правото — дава се с planSource "discord".
//   К15.3  Жив Stripe + Discord покупка → правото не се сменя:
//            • точно един одит DISCORD_GRANT_BLOCKED_STRIPE на право на ден;
//            • alertOwner само при нов ред;
//            • GET /api/billing/:serverId връща `conflict` 26 часа.
//          (Таблото с предупреждение на 8 езика е във frontend — не е в този файл.)
//   К15.4  customer.subscription.updated с активен статус на сървър, който е на
//          Discord, не връща planSource "stripe" и вдига същата аларма.
//
// Тестовете са написани ПРЕДИ кода. Одитът е държавен фалшификат в паметта
// (create/findFirst/findMany/count с where по равенство и gte/gt/lt/lte), така че
// тестът не гадае КОЯ заявка ползва кодът за дедупликацията.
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
process.env.MAIN_OWNER_ID = "100000000000000001";

// ─── Мокове ───────────────────────────────────────────────────────────────────
const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const stripeInstance = {
  webhooks: { constructEvent: vi.fn() },
  customers: { create: vi.fn() },
  checkout: { sessions: { create: vi.fn() } },
  billingPortal: { sessions: { create: vi.fn() } },
  subscriptions: { retrieve: vi.fn(), cancel: vi.fn(), list: vi.fn() },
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
// Истинските ALERT_KINDS остават; подменя се само изпращането.
vi.mock("../lib/securityAlerts.js", async (importOriginal) => ({
  ...(await importOriginal()),
  alertOwner: vi.fn(),
}));
// Един и същ помощник за пазача и за дарението (К15.1): обвиваме го в шпионин, който
// вика истинската функция, за да видим КОЙ го вика. Ако помощникът още го няма — undefined.
vi.mock("../lib/premium.js", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    hasLiveStripeSubscription: vi.fn((s) => actual.hasLiveStripeSubscription?.(s)),
  };
});

const { alertOwner } = await import("../lib/securityAlerts.js");
const premium = await import("../lib/premium.js");
const discordRouter = (await import("../routes/discordEntitlements.js")).default;
const stripeRouter = (await import("../routes/stripe.js")).default;
const billingRouter = (await import("../routes/billing.js")).default;

const app = express();
app.use(express.json());
app.use("/api/discord", discordRouter);
app.use("/api/stripe", stripeRouter);
app.use("/api/billing", billingRouter);

// ─── Одитът в паметта ─────────────────────────────────────────────────────────
const auditRows = [];
function matchCond(value, cond) {
  if (cond && typeof cond === "object" && !(cond instanceof Date)) {
    if ("equals" in cond && value !== cond.equals) return false;
    if ("in" in cond && !cond.in.includes(value)) return false;
    if ("not" in cond && value === cond.not) return false;
    if ("gte" in cond && !(value >= cond.gte)) return false;
    if ("gt" in cond && !(value > cond.gt)) return false;
    if ("lte" in cond && !(value <= cond.lte)) return false;
    if ("lt" in cond && !(value < cond.lt)) return false;
    return true;
  }
  return value === cond;
}
function matchWhere(row, where) {
  if (!where) return true;
  for (const [k, c] of Object.entries(where)) {
    if (k === "AND") { if (![].concat(c).every((w) => matchWhere(row, w))) return false; continue; }
    if (k === "OR") { if (![].concat(c).some((w) => matchWhere(row, w))) return false; continue; }
    if (k === "NOT") { if ([].concat(c).some((w) => matchWhere(row, w))) return false; continue; }
    if (!matchCond(row[k], c)) return false;
  }
  return true;
}
function wireAuditFake() {
  auditRows.length = 0;
  prismaMock.auditLog.create.mockImplementation(async ({ data }) => {
    const row = { id: `al_${auditRows.length + 1}`, createdAt: new Date(), ...data };
    auditRows.push(row);
    return row;
  });
  const query = (args) => auditRows.filter((r) => matchWhere(r, args?.where)).sort((a, b) => b.createdAt - a.createdAt);
  prismaMock.auditLog.findFirst.mockImplementation(async (args) => query(args)[0] ?? null);
  prismaMock.auditLog.findMany.mockImplementation(async (args) => query(args).slice(0, args?.take ?? undefined));
  prismaMock.auditLog.count.mockImplementation(async (args) => query(args).length);
  prismaMock.user.findUnique.mockResolvedValue(null); // writeAudit: купувачът от Discord не е наш потребител
}
const BLOCKED = "DISCORD_GRANT_BLOCKED_STRIPE";
const blockedRows = () => auditRows.filter((r) => r.action === BLOCKED);

// ─── Фикстури ─────────────────────────────────────────────────────────────────
const T0 = new Date("2026-12-17T10:00:00Z");
const HOUR = 3600 * 1000;

/** Пълен ред на сървър — и за entitlements, и за billing. */
function serverRow(over = {}) {
  return {
    id: "g1", name: "G1", ownerId: "o1", isPremium: false, plan: "free", planSource: null, premiumSince: null,
    billingInterval: null, archiveRetentionDays: 30,
    discordEntitlementId: null, discordSkuId: null, discordSubscriptionId: null,
    discordSubscriptionStatus: null, discordCurrentPeriodEnd: null,
    stripeSubscriptionId: null, stripeStatus: null, stripeCustomerId: null,
    accessUntil: null, gracePlan: null, paidAccessEndedAt: null, trialEndsAt: null,
    grantPlan: null, grantUntil: null, grantReason: null,
    ...over,
  };
}
const liveStripe = (status = "active", over = {}) => serverRow({
  isPremium: true, plan: "premium", planSource: "stripe", stripeSubscriptionId: "sub_1", stripeStatus: status, stripeCustomerId: "cus_1", ...over,
});
const deadStripe = (status, over = {}) => serverRow({
  isPremium: false, plan: "free", planSource: "stripe", stripeSubscriptionId: "sub_1", stripeStatus: status, stripeCustomerId: "cus_1", ...over,
});

const entitlement = (over = {}) => ({
  type: "create",
  entitlement: { id: "ent1", skuId: "sku_prem", guildId: "g1", userId: "u9", endsAt: null, ...over },
});
const postEntitlement = (body = entitlement()) => request(app).post("/api/discord/entitlement").send(body);

let eventSeq = 0;
function fireWebhook(type, object) {
  const event = { id: `evt_${++eventSeq}`, type, data: { object } };
  stripeInstance.webhooks.constructEvent.mockReturnValue(event);
  return request(app).post("/api/stripe/webhook").set("stripe-signature", "t=1,v1=fake").send({});
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now: T0 });
  eventSeq = 0;
  delete process.env.BILLING_PROVIDER;
  wireAuditFake();
  prismaMock.server.update.mockResolvedValue({});
  prismaMock.server.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.server.findMany.mockResolvedValue([]);
  premium.hasLiveStripeSubscription.mockImplementation((s) => {
    const live = new Set(["active", "trialing", "past_due"]);
    return !!s?.stripeSubscriptionId && live.has(String(s?.stripeStatus || "").toLowerCase());
  });
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.BILLING_PROVIDER;
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К15.1 — hasLiveStripeSubscription(server)", () => {
  async function actualHelper() {
    const actual = await vi.importActual("../lib/premium.js");
    return actual.hasLiveStripeSubscription;
  }

  it.each(["active", "trialing", "past_due"])("stripeSubscriptionId + статус %s → жив", async (status) => {
    const fn = await actualHelper();
    expect(fn({ stripeSubscriptionId: "sub_1", stripeStatus: status })).toBe(true);
  });

  it.each(["unpaid", "paused", "incomplete_expired", "canceled", "refunded", "disputed"])(
    "stripeSubscriptionId + статус %s → мъртъв",
    async (status) => {
      const fn = await actualHelper();
      expect(fn({ stripeSubscriptionId: "sub_1", stripeStatus: status })).toBe(false);
    },
  );

  it("жив статус, но без stripeSubscriptionId → не е жив; без статус → не е жив", async () => {
    const fn = await actualHelper();
    expect(fn({ stripeSubscriptionId: null, stripeStatus: "active" })).toBe(false);
    expect(fn({ stripeSubscriptionId: "sub_1", stripeStatus: null })).toBe(false);
  });

  it("checkout пазачът го ползва: жив → USE_PORTAL; мъртъв → не е USE_PORTAL (и помощникът е питан и в двата случая)", async () => {
    process.env.BILLING_PROVIDER = "stripe";
    stripeInstance.customers.create.mockResolvedValue({ id: "cus_n" });
    stripeInstance.checkout.sessions.create.mockResolvedValue({ id: "cs_1", url: "https://checkout.stripe.com/x" });
    const body = { plan: "premium", interval: "month", withdrawalConsent: true };

    prismaMock.server.findUnique.mockResolvedValue(liveStripe("active"));
    let res = await request(app).post("/api/stripe/create-checkout/g1").send(body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("USE_PORTAL");
    expect(premium.hasLiveStripeSubscription).toHaveBeenCalled();

    premium.hasLiveStripeSubscription.mockClear();
    prismaMock.server.findUnique.mockResolvedValue(deadStripe("unpaid"));
    res = await request(app).post("/api/stripe/create-checkout/g1").send(body);
    expect(res.body.code).not.toBe("USE_PORTAL");
    expect(premium.hasLiveStripeSubscription).toHaveBeenCalled();
  });

  it("grantEntitlement го ползва за сървър с жив Stripe", async () => {
    prismaMock.server.findUnique.mockResolvedValue(liveStripe("active"));
    await postEntitlement();
    expect(premium.hasLiveStripeSubscription).toHaveBeenCalled();
    expect(premium.hasLiveStripeSubscription.mock.calls[0][0]).toMatchObject({ stripeSubscriptionId: "sub_1", stripeStatus: "active" });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К15.2 — мъртъв Stripe не спира Discord правото", () => {
  it.each(["unpaid", "paused", "incomplete_expired", "canceled", "refunded", "disputed"])(
    "Stripe статус %s (маркерите остават) + Discord покупка → грантът минава с planSource discord",
    async (status) => {
      prismaMock.server.findUnique.mockResolvedValue(deadStripe(status));
      const res = await postEntitlement();
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ ok: true, granted: true, plan: "premium" });
      expect(prismaMock.server.update).toHaveBeenCalledTimes(1);
      expect(prismaMock.server.update.mock.calls[0][0]).toMatchObject({
        where: { id: "g1" },
        data: { isPremium: true, plan: "premium", planSource: "discord", discordEntitlementId: "ent1", discordSkuId: "sku_prem" },
      });
      // нищо не е блокирано — няма одит за конфликт и няма аларма
      expect(blockedRows()).toHaveLength(0);
      expect(alertOwner).not.toHaveBeenCalled();
    },
  );
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К15.3 — жив Stripe + Discord покупка → правото не се сменя", () => {
  it.each(["active", "trialing", "past_due"])("Stripe статус %s → без промяна на сървъра, един одит, една аларма", async (status) => {
    prismaMock.server.findUnique.mockResolvedValue(liveStripe(status));
    const res = await postEntitlement();
    expect(res.status).toBe(200);
    expect(res.body.granted).toBeFalsy();
    expect(prismaMock.server.update).not.toHaveBeenCalled();
    expect(blockedRows()).toHaveLength(1);
    expect(blockedRows()[0]).toMatchObject({ serverId: "g1" });
    expect(alertOwner).toHaveBeenCalledTimes(1);
  });

  it("повторено събитие през същия ден (redelivery/reconcile) → пак един ред и една аларма", async () => {
    prismaMock.server.findUnique.mockResolvedValue(liveStripe("active"));
    await postEntitlement();
    vi.setSystemTime(new Date("2026-12-17T21:30:00Z")); // същият UTC ден
    await postEntitlement();
    await postEntitlement(entitlement({ id: "ent1" }));
    expect(blockedRows()).toHaveLength(1);
    expect(alertOwner).toHaveBeenCalledTimes(1);
  });

  it("на следващия UTC ден конфликтът, който още стои, дава нов ред и нова аларма", async () => {
    prismaMock.server.findUnique.mockResolvedValue(liveStripe("active"));
    await postEntitlement();
    vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
    await postEntitlement();
    expect(blockedRows()).toHaveLength(2);
    expect(alertOwner).toHaveBeenCalledTimes(2);
  });

  it("ДРУГО право (друг entitlement) на същия сървър е отделен ред в същия ден", async () => {
    prismaMock.server.findUnique.mockResolvedValue(liveStripe("active"));
    await postEntitlement(entitlement({ id: "ent1" }));
    await postEntitlement(entitlement({ id: "ent2" }));
    expect(blockedRows()).toHaveLength(2);
  });

  it("reconcile (на всеки 6 ч): блокираното право се брои като пропуснато, не хвърля и не плюе одит", async () => {
    prismaMock.server.findUnique.mockResolvedValue(liveStripe("active"));
    const body = { entitlements: [{ id: "ent1", skuId: "sku_prem", guildId: "g1", userId: "u9", endsAt: null }] };
    const r1 = await request(app).post("/api/discord/entitlements/reconcile").send(body);
    vi.setSystemTime(new Date(T0.getTime() + 6 * HOUR));
    const r2 = await request(app).post("/api/discord/entitlements/reconcile").send(body);
    for (const r of [r1, r2]) {
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ granted: 0, ignored: 1 });
    }
    expect(prismaMock.server.update).not.toHaveBeenCalled();
    expect(blockedRows()).toHaveLength(1);
    expect(alertOwner).toHaveBeenCalledTimes(1);
  });

  describe("GET /api/billing/:serverId → conflict 26 часа", () => {
    const get = () => request(app).get("/api/billing/g1");
    const seedBlocked = (hoursAgo) => auditRows.push({
      id: "al_seed", action: BLOCKED, serverId: "g1", targetId: "ent1", actorId: null, actorTag: "SYSTEM",
      createdAt: new Date(T0.getTime() - hoursAgo * HOUR), metadata: {},
    });

    it("при Stripe източник и блокиран ред отпреди 25 ч → conflict има", async () => {
      prismaMock.server.findUnique.mockResolvedValue(liveStripe("active"));
      seedBlocked(25);
      const res = await get();
      expect(res.status).toBe(200);
      expect(res.body.source).toBe("stripe");
      expect(res.body.conflict).toBeTruthy();
    });

    it("блокиран ред отпреди 27 ч → conflict го няма (изтича сам)", async () => {
      prismaMock.server.findUnique.mockResolvedValue(liveStripe("active"));
      seedBlocked(27);
      const res = await get();
      expect(res.status).toBe(200);
      expect(res.body.conflict ?? null).toBeNull();
    });

    it("без блокиран ред → conflict го няма", async () => {
      prismaMock.server.findUnique.mockResolvedValue(liveStripe("active"));
      const res = await get();
      expect(res.body.conflict ?? null).toBeNull();
    });

    it("блокиран ред на ДРУГ сървър не е конфликт за този", async () => {
      prismaMock.server.findUnique.mockResolvedValue(liveStripe("active"));
      seedBlocked(1);
      auditRows[0].serverId = "other";
      const res = await get();
      expect(res.body.conflict ?? null).toBeNull();
    });

    it("от край до край: блокирано събитие → conflict; 27 ч по-късно → изчезва", async () => {
      prismaMock.server.findUnique.mockResolvedValue(liveStripe("active"));
      await postEntitlement();
      expect((await get()).body.conflict).toBeTruthy();
      vi.setSystemTime(new Date(T0.getTime() + 27 * HOUR));
      expect((await get()).body.conflict ?? null).toBeNull();
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К15.4 — customer.subscription.updated не връща Stripe върху сървър на Discord", () => {
  const discordOwned = (over = {}) => serverRow({
    isPremium: true, plan: "premium", planSource: "discord", discordEntitlementId: "e1", discordSkuId: "sku_prem",
    stripeSubscriptionId: "sub_1", stripeStatus: "past_due", stripeCustomerId: "cus_1", ...over,
  });
  const subscription = (status) => ({
    id: "sub_1", status, customer: "cus_1", metadata: { serverId: "g1" },
    items: { data: [{ price: { id: "price_pm" }, current_period_end: Math.floor(T0.getTime() / 1000) + 30 * 86400 }] },
  });
  const updatedData = () => [
    ...prismaMock.server.update.mock.calls.map(([a]) => a?.data),
    ...prismaMock.server.updateMany.mock.calls.map(([a]) => a?.data),
  ].filter(Boolean);

  it("активен статус на сървър с planSource discord → никога planSource stripe, и се вдига аларма", async () => {
    prismaMock.server.findFirst.mockResolvedValue(discordOwned());
    prismaMock.server.findUnique.mockResolvedValue(discordOwned());
    // MO4 — статусът се чете от Stripe СЕГА; тук и той е „active“.
    stripeInstance.subscriptions.retrieve.mockResolvedValue(subscription("active"));
    const res = await fireWebhook("customer.subscription.updated", subscription("active"));
    expect(res.status).toBe(200);
    expect(updatedData().some((d) => d.planSource === "stripe")).toBe(false);
    expect(alertOwner).toHaveBeenCalled();
    // KH — видът е от ALERT_KINDS, с id-тата като суфикс.
    expect(alertOwner.mock.calls[0][0]).toBe("billing-double-source:g1:e1");
  });

  // Контрола: пазачът не бива да разваля нормалния път за сървър, който наистина е на Stripe.
  it("контрола: сървър с planSource stripe при активен статус си остава на Stripe, без аларма", async () => {
    const own = liveStripe("past_due");
    prismaMock.server.findFirst.mockResolvedValue(own);
    prismaMock.server.findUnique.mockResolvedValue(own);
    const res = await fireWebhook("customer.subscription.updated", subscription("active"));
    expect(res.status).toBe(200);
    expect(updatedData().some((d) => d.planSource === "stripe")).toBe(true);
    expect(alertOwner).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 3.18.0, кръг 2 (MO1, MO2/RT2, MO4): сървър, който СЕГА плаща през Discord, не се
// сваля от събитие по стария си Stripe абонамент. Пишат се само Stripe маркерите;
// `plan`, `planSource`, `isPremium` и `accessUntil` са на Discord и не се пипат.
describe("MO1/MO2/MO4 — стар Stripe не сваля сървър, платен през Discord", () => {
  const discordPaid = (over = {}) => serverRow({
    isPremium: true, plan: "whitelabel", planSource: "discord", discordEntitlementId: "e1", discordSkuId: "sku_wl",
    stripeSubscriptionId: "sub_1", stripeStatus: "active", stripeCustomerId: "cus_1", ...over,
  });
  const RIGHTS = ["isPremium", "plan", "planSource", "billingInterval", "accessUntil", "gracePlan"];
  const updates = () => prismaMock.server.update.mock.calls.map(([a]) => a);
  const touchedRights = () => updates().flatMap((u) => RIGHTS.filter((k) => k in (u?.data || {})));
  const subscription = (status) => ({
    id: "sub_1", status, customer: "cus_1", metadata: { serverId: "g1" },
    items: { data: [{ price: { id: "price_pm" }, current_period_end: Math.floor(T0.getTime() / 1000) + 30 * 86400 }] },
  });

  function seat(row) {
    prismaMock.server.findFirst.mockResolvedValue(row);
    prismaMock.server.findUnique.mockResolvedValue(row);
  }

  it("MO1: пълен refund по стар Stripe платеж → само stripeStatus „refunded“ + одит; правата остават; старият абонамент се отменя", async () => {
    seat(discordPaid());
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_1", status: "active" });
    stripeInstance.subscriptions.cancel.mockResolvedValue({ id: "sub_1", status: "canceled" });
    const { reconcileWhitelabel } = await import("../services/botNotifier.js");

    const res = await fireWebhook("charge.refunded", { id: "ch_1", customer: "cus_1", amount: 999, amount_refunded: 999 });

    expect(res.status).toBe(200);
    expect(touchedRights()).toEqual([]);
    expect(updates().map((u) => u.data.stripeStatus)).toEqual(["refunded"]);
    expect(auditRows.some((r) => r.serverId === "g1" && /REFUND/.test(r.action))).toBe(true);
    expect(stripeInstance.subscriptions.cancel).toHaveBeenCalledWith("sub_1");
    expect(reconcileWhitelabel).not.toHaveBeenCalled();
  });

  it("MO1: chargeback (dispute.created) → само stripeStatus „disputed“ + одит; правата остават; старият абонамент се отменя", async () => {
    seat(discordPaid());
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_1", status: "active" });
    stripeInstance.subscriptions.cancel.mockResolvedValue({ id: "sub_1", status: "canceled" });
    const { reconcileWhitelabel } = await import("../services/botNotifier.js");

    const res = await fireWebhook("charge.dispute.created", { id: "dp_1", customer: "cus_1", charge: "ch_1" });

    expect(res.status).toBe(200);
    expect(touchedRights()).toEqual([]);
    expect(updates().map((u) => u.data.stripeStatus)).toEqual(["disputed"]);
    expect(auditRows.some((r) => r.serverId === "g1" && /DISPUTE/.test(r.action))).toBe(true);
    expect(stripeInstance.subscriptions.cancel).toHaveBeenCalledWith("sub_1");
    expect(reconcileWhitelabel).not.toHaveBeenCalled();
  });

  it("MO1: спечелен спор → не връща planSource „stripe“ и не пипа плана на Discord сървъра", async () => {
    seat(discordPaid({ stripeStatus: "disputed" }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue(subscription("active"));

    const res = await fireWebhook("charge.dispute.closed", { id: "dp_1", customer: "cus_1", status: "won" });

    expect(res.status).toBe(200);
    expect(touchedRights()).toEqual([]);
  });

  it("контрола: пълен refund на сървър, който е на Stripe, пак сваля достъпа", async () => {
    seat(liveStripe("active"));
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_1", status: "active" });
    stripeInstance.subscriptions.cancel.mockResolvedValue({ id: "sub_1", status: "canceled" });

    const res = await fireWebhook("charge.refunded", { id: "ch_1", customer: "cus_1", amount: 499, amount_refunded: 499 });

    expect(res.status).toBe(200);
    expect(updates()[0].data).toMatchObject({ isPremium: false, plan: "free", stripeStatus: "refunded" });
  });

  it("MO2: invoice.payment_failed → само stripeStatus; без pastDueSince, без платежен лог и без ЛС „плащането пропадна“", async () => {
    seat(discordPaid({ stripeStatus: "active" }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_1", status: "past_due" });
    const { dmUser } = await import("../services/botNotifier.js");

    const res = await fireWebhook("invoice.payment_failed", {
      id: "in_1", customer: "cus_1", amount_due: 999, currency: "eur",
      parent: { subscription_details: { subscription: "sub_1" } },
    });

    expect(res.status).toBe(200);
    expect(touchedRights()).toEqual([]);
    expect(updates()).toHaveLength(1);
    expect(updates()[0].data).not.toHaveProperty("pastDueSince");
    expect(updates()[0].data.stripeStatus).toBe("past_due");
    expect(prismaMock.paymentLog.upsert).not.toHaveBeenCalled();
    expect(dmUser).not.toHaveBeenCalled();
  });

  it("RT2: клонът К15.4 нулира pastDueSince (останал от стария Stripe), за да не го хване дунингът", async () => {
    seat(discordPaid({ stripeStatus: "past_due", pastDueSince: new Date("2026-11-01") }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue(subscription("unpaid"));

    const res = await fireWebhook("customer.subscription.updated", subscription("unpaid"));

    expect(res.status).toBe(200);
    expect(touchedRights()).toEqual([]);
    expect(updates()[0].data.pastDueSince).toBeNull();
  });

  it("MO4: закъсняло updated „active“, а абонаментът в Stripe вече е canceled → пише се живият статус, id не се възкресява, без аларма", async () => {
    seat(discordPaid({ stripeSubscriptionId: null, stripeStatus: "canceled" }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue(subscription("canceled"));

    const res = await fireWebhook("customer.subscription.updated", subscription("active"));

    expect(res.status).toBe(200);
    expect(stripeInstance.subscriptions.retrieve).toHaveBeenCalledWith("sub_1");
    expect(updates()[0].data.stripeStatus).toBe("canceled");
    expect(updates()[0].data).not.toHaveProperty("stripeSubscriptionId");
    expect(alertOwner).not.toHaveBeenCalled();
    expect(blockedRows()).toHaveLength(0);
  });

  it("MO4: абонаментът го няма в Stripe (resource_missing) → статус „canceled“, не 500", async () => {
    seat(discordPaid({ stripeSubscriptionId: null, stripeStatus: null }));
    stripeInstance.subscriptions.retrieve.mockRejectedValue(Object.assign(new Error("No such subscription"), { code: "resource_missing", statusCode: 404 }));

    const res = await fireWebhook("customer.subscription.updated", subscription("active"));

    expect(res.status).toBe(200);
    expect(updates()[0].data.stripeStatus).toBe("canceled");
    expect(alertOwner).not.toHaveBeenCalled();
  });

  it("MO4: залепналият сигнал (refunded) не се презаписва от живия статус", async () => {
    seat(discordPaid({ stripeStatus: "refunded" }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue(subscription("past_due"));

    const res = await fireWebhook("customer.subscription.updated", subscription("past_due"));

    expect(res.status).toBe(200);
    expect(updates()[0].data.stripeStatus).toBe("refunded");
  });

  it("MO4: мрежова грешка при четенето → 500 (Stripe ретрайва), нищо не е записано", async () => {
    seat(discordPaid());
    stripeInstance.subscriptions.retrieve.mockRejectedValue(Object.assign(new Error("ECONNRESET"), { type: "StripeConnectionError" }));

    const res = await fireWebhook("customer.subscription.updated", subscription("active"));

    expect(res.status).toBe(500);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  // RT318-2 — събитие за ЧУЖД абонамент (сървърът пази друг sub_…) не пише нищо
  // по сървъра: нито stripeStatus, нито pastDueSince. Жив чужд абонамент върху
  // сървър на Discord е двойно плащане → само алармата за конфликт.
  const otherSub = (status) => ({ ...subscription(status), id: "sub_other" });

  it("RT318-2: invoice.payment_failed за чужд абонамент (жив, past_due) → без запис по сървъра, с аларма за конфликт", async () => {
    seat(discordPaid({ stripeStatus: "canceled" }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_other", status: "past_due" });

    const res = await fireWebhook("invoice.payment_failed", {
      id: "in_9", customer: "cus_1", amount_due: 999, currency: "eur",
      parent: { subscription_details: { subscription: "sub_other" } },
    });

    expect(res.status).toBe(200);
    expect(updates()).toEqual([]);
    expect(prismaMock.paymentLog.upsert).not.toHaveBeenCalled();
    expect(alertOwner).toHaveBeenCalled();
  });

  it("RT318-2: customer.subscription.updated за чужд мъртъв абонамент → без запис по сървъра и без аларма", async () => {
    seat(discordPaid({ stripeStatus: "active" }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue(otherSub("canceled"));

    const res = await fireWebhook("customer.subscription.updated", otherSub("canceled"));

    expect(res.status).toBe(200);
    expect(updates()).toEqual([]);
    expect(alertOwner).not.toHaveBeenCalled();
  });

  it("RT318-2: customer.subscription.updated за чужд жив абонамент → без запис по сървъра, с аларма за конфликт", async () => {
    seat(discordPaid({ stripeStatus: "canceled" }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue(otherSub("active"));

    const res = await fireWebhook("customer.subscription.updated", otherSub("active"));

    expect(res.status).toBe(200);
    expect(updates()).toEqual([]);
    expect(alertOwner).toHaveBeenCalled();
  });
});

// RT3-1 — customer.subscription.deleted за ЧУЖД абонамент (сървърът пази друг
// sub_…, намерен е по metadata.serverId) не пише нищо по сървъра. Иначе живият
// stripeSubscriptionId се губи: hasLiveStripeSubscription го не вижда, а
// charge.refunded/charge.dispute.created четат празно поле и не отменят живия
// абонамент → Stripe продължава да таксува. Повторната доставка е no-op.
describe("RT3-1 — subscription.deleted за чужд абонамент не губи живия", () => {
  const updates = () => prismaMock.server.update.mock.calls.map(([a]) => a);
  const foreignDeleted = {
    id: "sub_B", status: "canceled", customer: "cus_1", metadata: { serverId: "g1" },
    items: { data: [{ price: { id: "price_pm" }, current_period_end: Math.floor(T0.getTime() / 1000) + 30 * 86400 }] },
  };

  // Реалистичен lookup: по stripeSubscriptionId намира само собствения sub_A,
  // а чуждият sub_B стига до сървъра само през metadata.serverId (findUnique).
  function seatById(row) {
    prismaMock.server.findFirst.mockImplementation(async ({ where } = {}) =>
      where?.stripeSubscriptionId && where.stripeSubscriptionId !== row.stripeSubscriptionId ? null : row);
    prismaMock.server.findUnique.mockResolvedValue(row);
  }

  // Маркерът на събитието като в базата: второ create за същия id → P2002,
  // а findUnique го намира (committed) → runOnce връща false.
  function wireEventMarker() {
    const seen = new Set();
    prismaMock.processedStripeEvent.create.mockImplementation(async ({ data }) => {
      if (seen.has(data.id)) throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
      seen.add(data.id);
      return data;
    });
    prismaMock.processedStripeEvent.findUnique.mockImplementation(async ({ where }) => (seen.has(where.id) ? { id: where.id } : null));
  }

  function deliver(event) {
    stripeInstance.webhooks.constructEvent.mockReturnValue(event);
    return request(app).post("/api/stripe/webhook").set("stripe-signature", "t=1,v1=fake").send({});
  }

  it("сървър на Discord със sub_A, deleted за sub_B → sub_A остава, без update; повторното събитие е no-op", async () => {
    seatById(serverRow({
      isPremium: true, plan: "whitelabel", planSource: "discord", discordEntitlementId: "e1", discordSkuId: "sku_wl",
      stripeSubscriptionId: "sub_A", stripeStatus: "active", stripeCustomerId: "cus_1",
    }));
    wireEventMarker();
    const event = { id: "evt_rt31_discord", type: "customer.subscription.deleted", data: { object: foreignDeleted } };

    const first = await deliver(event);
    expect(first.status).toBe(200);
    expect(updates()).toEqual([]);
    expect(prismaMock.processedStripeEvent.create).toHaveBeenCalledTimes(1);

    const again = await deliver(event);
    expect(again.status).toBe(200);
    expect(updates()).toEqual([]);
    expect(prismaMock.processedStripeEvent.create).toHaveBeenCalledTimes(2);
    expect(alertOwner).not.toHaveBeenCalled();
  });

  it("сървър на Stripe с жив sub_A, deleted за sub_B → без сваляне на плана и без нулиране на sub_A", async () => {
    seatById(liveStripe("active", { stripeSubscriptionId: "sub_A" }));
    wireEventMarker();
    const { reconcileWhitelabel } = await import("../services/botNotifier.js");

    const res = await deliver({ id: "evt_rt31_stripe", type: "customer.subscription.deleted", data: { object: foreignDeleted } });

    expect(res.status).toBe(200);
    expect(updates()).toEqual([]);
    expect(reconcileWhitelabel).not.toHaveBeenCalled();
  });

  it("контрола: deleted за СОБСТВЕНИЯ sub_A на сървър на Discord → чисти Stripe маркерите", async () => {
    seatById(serverRow({
      isPremium: true, plan: "whitelabel", planSource: "discord", discordEntitlementId: "e1",
      stripeSubscriptionId: "sub_B", stripeStatus: "active", stripeCustomerId: "cus_1",
    }));
    wireEventMarker();

    const res = await deliver({ id: "evt_rt31_own", type: "customer.subscription.deleted", data: { object: foreignDeleted } });

    expect(res.status).toBe(200);
    expect(updates()).toHaveLength(1);
    expect(updates()[0].data).toMatchObject({ stripeSubscriptionId: null, stripeStatus: "canceled" });
  });
});
