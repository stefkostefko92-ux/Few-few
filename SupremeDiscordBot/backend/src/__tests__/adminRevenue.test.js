// backend/src/__tests__/adminRevenue.test.js
// Заключва приходната аритметика на таблото (money-critical). Регресия срещу
// старото „MRR“ = Σ paymentLog за календарния месец, което смесваше КАСА с
// RUN-RATE (годишна фактура €99 влизаше цяла в месеца си), нулираше се на
// 1-во число. 3.18.0: безплатният грант е извън MRR, в `excluded.transition`.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../middleware/mfa.js", () => ({
  requireMfa: (_req, _res, next) => next(),
  requireFreshMfa: () => (_req, _res, next) => next(),
}));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req, res, next) => next(),
  loadUser: (req, res, next) => { req.user = { id: "admin1", username: "admin", globalRole: "SUPER_USER" }; next(); },
  requireSuperUser: (req, res, next) => next(),
  requireMainOwner: (req, res, next) => next(),
}));

const adminModule = await import("../routes/admin.js");
const { calculateMrr, PLAN_PRICES_EUR } = adminModule;
const adminRouter = adminModule.default;

const NOW = new Date("2026-08-05T12:00:00Z");
const active = (over) => ({ stripeStatus: "active", planSource: "stripe", isPremium: true, ...over });

describe("calculateMrr — run-rate, не каса", () => {
  it("месечните влизат на пълна цена, годишните като цена/12", () => {
    const r = calculateMrr({
      now: NOW,
      servers: [
        active({ plan: "premium", billingInterval: "month" }),    // 4.99
        active({ plan: "premium", billingInterval: "year" }),     // 49/12 = 4.08(3)
        active({ plan: "whitelabel", billingInterval: "month" }), // 9.99
      ],
    });

    expect(r.mrrGross).toBe(19.06);
    expect(r.mrrNet).toBe(15.89); // бруто/1.20 — цените са с включен ДДС
    expect(r.arrGross).toBe(228.76);
    expect(r.paidSubscriptions).toBe(3);
    expect(r.paidServers).toBe(3);
    expect(r).not.toHaveProperty("paidAgencies");
    expect(r.arpuGross).toBe(6.35);
    expect(r.interval).toMatchObject({ monthlyCount: 2, yearlyCount: 1 });

    const premium = r.byTier.find((t) => t.plan === "premium");
    expect(premium).toMatchObject({ count: 2, mrr: 9.07, monthlyCount: 1, yearlyCount: 1 });
  });

  it("годишният НЕ влиза цял (регресия срещу стария calculateMRR)", () => {
    const r = calculateMrr({
      now: NOW,
      servers: [active({ plan: "premium", billingInterval: "year" })],
    });
    expect(r.mrrGross).toBe(4.08);
    expect(r.mrrGross).not.toBe(PLAN_PRICES_EUR.premium.year);
  });
});

describe("calculateMrr — кой НЕ е приход", () => {
  it("trial, подарък, past_due и canceled стоят извън MRR, но се броят отделно", () => {
    const r = calculateMrr({
      now: NOW,
      servers: [
        active({ plan: "premium", billingInterval: "month" }),
        { plan: "premium", billingInterval: "month", planSource: "stripe", stripeStatus: "trialing", isPremium: true },
        { plan: "whitelabel", billingInterval: "month", planSource: "manual", stripeStatus: "manual", isPremium: true },
        { plan: "premium", billingInterval: "month", planSource: "stripe", stripeStatus: "past_due", isPremium: true },
        { plan: "free", billingInterval: null, planSource: null, stripeStatus: "canceled", isPremium: false, updatedAt: NOW },
        { plan: "premium", billingInterval: "month", planSource: "discord", stripeStatus: null, isPremium: true },
      ],
    });

    expect(r.mrrGross).toBe(4.99); // само активният по Stripe
    expect(r.paidSubscriptions).toBe(1);
    expect(r.excluded.trialing).toEqual({ count: 1, potentialMrr: 4.99 });
    expect(r.excluded.gifted).toEqual({ count: 1, listValue: 9.99 });
    expect(r.excluded.pastDue).toEqual({ count: 1, atRiskMrr: 4.99 });
    expect(r.excluded.discord).toEqual({ count: 1, listValue: 4.99 });
    // v3.3 — Discord е главният канал: отделен блок с оценка на нетото
    // (÷1.20 ДДС × 0.85 дял на разработчика) и общ MRR Stripe + Discord.
    expect(r.discord).toEqual({ count: 1, listMrrGross: 4.99, netEstimate: 3.53, developerShare: 0.85 });
    expect(r.totalMrrGross).toBe(9.98);
    expect(r.totalSubscriptions).toBe(2);
  });

  // 3.18.0: грантът вдига isPremium=true, но не е абонамент — не бива да мине за
  // заварен white-label абонат. Собственият абонамент печели пред гранта.
  it("грантът е в transition; грант + собствен активен Stripe/Discord се брои по собствения", () => {
    const grant = { grantPlan: "whitelabel", grantUntil: new Date(NOW.getTime() + 10 * 86400000) };
    const r = calculateMrr({
      now: NOW,
      servers: [
        { plan: "free", billingInterval: null, planSource: null, stripeStatus: null, isPremium: true, ...grant },
        active({ plan: "premium", billingInterval: "month", ...grant }),
        { plan: "premium", billingInterval: "month", planSource: "discord", stripeStatus: null, isPremium: true, ...grant },
      ],
    });

    expect(r.mrrGross).toBe(4.99);
    expect(r.paidSubscriptions).toBe(1);
    expect(r.excluded.discord).toEqual({ count: 1, listValue: 4.99 });
    expect(r.excluded.transition).toEqual({ count: 1, listValue: 9.99 });
    expect(r.diagnostics.grandfathered).toBe(0);
  });

  it("transition присъства и при 0", () => {
    expect(calculateMrr({ now: NOW }).excluded.transition).toEqual({ count: 0, listValue: 0 });
  });
});

describe("calculateMrr — churn", () => {
  it("churn брои отказите в прозореца, не по-старите", () => {
    const inWindow = new Date(NOW.getTime() - 5 * 24 * 3600 * 1000);
    const old = new Date(NOW.getTime() - 60 * 24 * 3600 * 1000);
    const r = calculateMrr({
      now: NOW,
      servers: [
        active({ plan: "premium", billingInterval: "month" }),
        active({ plan: "premium", billingInterval: "month" }),
        active({ plan: "premium", billingInterval: "month" }),
        { plan: "free", stripeStatus: "canceled", isPremium: false, updatedAt: inWindow },
        { plan: "free", stripeStatus: "canceled", isPremium: false, updatedAt: old },
      ],
    });

    expect(r.churn.canceled).toBe(1);
    expect(r.churn.activeNow).toBe(3);
    expect(r.churn.rate).toBe(25); // 1 / (3 + 1)
  });
});

describe("calculateMrr — заварени/повредени редове", () => {
  it("заварен isPremium без plan се третира като white-label (както getServerTier)", () => {
    const r = calculateMrr({
      now: NOW,
      servers: [{ plan: "free", isPremium: true, billingInterval: "month", planSource: "stripe", stripeStatus: "active" }],
    });
    expect(r.mrrGross).toBe(9.99);
    expect(r.diagnostics.grandfathered).toBe(1);
  });

  it("активен абонамент без billingInterval се брои като месечен и се сигнализира", () => {
    const r = calculateMrr({
      now: NOW,
      servers: [active({ plan: "premium", billingInterval: null })],
    });
    expect(r.mrrGross).toBe(4.99);
    expect(r.diagnostics.unknownInterval).toBe(1);
  });

  it("празна база не дели на нула", () => {
    const r = calculateMrr({ now: NOW });
    expect(r).toMatchObject({ mrrGross: 0, mrrNet: 0, arpuGross: 0 });
    expect(r.churn.rate).toBe(0);
  });
});

describe("GET /api/admin/revenue", () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it("връща числата от състоянието на абонаментите + касата на месеца", async () => {
    prismaMock.server.findMany.mockResolvedValue([
      { plan: "premium", billingInterval: "year", planSource: "stripe", stripeStatus: "active", isPremium: true, trialUsed: true, trialEndsAt: null, updatedAt: new Date() },
    ]);
    prismaMock.paymentLog.aggregate.mockResolvedValue({ _sum: { amount: 12345 } });

    const app = express();
    app.use(express.json());
    app.use("/api/admin", adminRouter);

    const res = await request(app).get("/api/admin/revenue");

    expect(res.status).toBe(200);
    expect(res.body.currency).toBe("EUR");
    expect(res.body.mrrGross).toBe(4.08); // 49/12
    expect(res.body.paidServers).toBe(1);
    expect(res.body).not.toHaveProperty("paidAgencies");
    // Касата е отделно число и НЕ участва в MRR.
    expect(res.body.cashCollectedThisMonth).toBe(123.45);
  });
});
