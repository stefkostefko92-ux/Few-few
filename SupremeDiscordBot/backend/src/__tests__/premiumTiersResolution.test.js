// backend/src/__tests__/premiumTiersResolution.test.js
// getServerTier() is the single source of truth every premium gate reads from
// (webhooks, requirePremium middleware, limits). These tests lock in how the
// access paths — own paid plan, active trial, гратис, free grant (3.18.0) — combine,
// plus the legacy isPremium=true grandfather fallback and the raw Prisma
// `where` fragments used by batch/cleanup queries.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const { getServerTier, effectivePremiumWhere, effectiveFreeWhere } = await import("../lib/premium.js");

beforeEach(() => {
  vi.resetAllMocks();
});

describe("getServerTier — own paid plan", () => {
  it("resolves the server's own plan with no trial/grant in play", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: true, plan: "premium", trialEndsAt: null,
    });

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("premium");
    expect(tier.isPremium).toBe(true);
    expect(tier.hasWhiteLabel).toBe(false);
  });
});

describe("getServerTier — trial", () => {
  it("an active trial grants Premium access, NEVER white-label", async () => {
    const future = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: false, plan: "free", trialEndsAt: future,
    });

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("premium");
    expect(tier.isPremium).toBe(true);
    expect(tier.hasWhiteLabel).toBe(false);
    expect(tier.isTrial).toBe(true);
    expect(tier.trialDaysLeft).toBeGreaterThan(0);
  });

  it("an expired trial grants nothing", async () => {
    const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: false, plan: "free", trialEndsAt: past,
    });

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("free");
    expect(tier.isPremium).toBe(false);
    expect(tier.isTrial).toBe(false);
  });
});

// 3.18.0 — безплатният грант (`grantPlan`/`grantUntil`) замества многосървърното
// място. Подробната таблица на истинността е в agencyGrant.test.js.
describe("getServerTier — безплатен грант", () => {
  const DAY = 86_400_000;

  it("активен грант вдига иначе безплатен сървър до whitelabel", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: false, plan: "free", trialEndsAt: null,
      grantPlan: "whitelabel", grantUntil: new Date(Date.now() + 30 * DAY),
    });

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("whitelabel");
    expect(tier.hasWhiteLabel).toBe(true);
    expect(tier.maxServers).toBe(1);
  });

  it("изтекъл грант не покрива сървъра", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: false, plan: "free", trialEndsAt: null,
      grantPlan: "whitelabel", grantUntil: new Date(Date.now() - DAY),
    });

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("free");
    expect(tier.hasWhiteLabel).toBe(false);
  });

  it("грантът никога не сваля собствен по-висок план", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: true, plan: "whitelabel", trialEndsAt: null,
      grantPlan: "premium", grantUntil: new Date(Date.now() + DAY),
    });

    expect((await getServerTier("s1")).plan).toBe("whitelabel");
  });
});

// Тези два теста ПРЕДИ кодираха „isPremium=true → whitelabel“ (наследство от
// стария единствен платен tier). Правилото се смени нарочно на 07.08.2026 и
// подробното защо живее в `gracePlanEscalation.test.js`. Накратко: v40 нарочно
// записва `isPremium: true` + `plan: "free"` при отмяна с гратис, тоест старото
// правило подаряваше White-label на всеки отменен Premium клиент. Истински
// наследени редове тук няма — миграция v27 попълни `plan='whitelabel'` за всеки
// `isPremium=true` ред.
describe("getServerTier — сурово isPremium без по-конкретен източник", () => {
  it("isPremium=true без колона plan → НАЙ-НИСКАТА платена тарифа", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: true, plan: null, trialEndsAt: null,
    });

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("premium");
    expect(tier.isPremium).toBe(true);   // платено Е — достъпът остава
    expect(tier.hasWhiteLabel).toBe(false); // но не подаряваме горната тарифа
  });

  it("isPremium=true с plan='free' → същото: premium, не white-label", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: true, plan: "free", trialEndsAt: null,
    });

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("premium");
  });

  it("записаният plan винаги бие сурового isPremium", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: true, plan: "whitelabel", trialEndsAt: null,
    });

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("whitelabel");
    expect(tier.hasWhiteLabel).toBe(true);
  });
});

describe("effectivePremiumWhere / effectiveFreeWhere", () => {
  it("effectivePremiumWhere ORs isPremium, active trial, гратис и активен грант", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    expect(effectivePremiumWhere(now)).toEqual({
      OR: [
        { isPremium: true },
        { trialEndsAt: { gt: now } },
        // v40 — отменен, но платен до края: суровата колона е false, достъпът не.
        { accessUntil: { gt: now } },
        // 3.18.0 — безплатният грант не пише в `plan`.
        { grantPlan: { not: null }, grantUntil: { gt: now } },
      ],
    });
  });

  it("effectiveFreeWhere is the AND-negation (not just !isPremium)", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    expect(effectiveFreeWhere(now)).toEqual({
      AND: [
        { isPremium: false },
        { OR: [{ trialEndsAt: null }, { trialEndsAt: { lte: now } }] },
        { OR: [{ accessUntil: null }, { accessUntil: { lte: now } }] },
        { OR: [{ grantPlan: null }, { grantUntil: null }, { grantUntil: { lte: now } }] },
      ],
    });
  });
});

describe("getServerTier — гратис след отмяна (v40)", () => {
  const DAY = 86_400_000;

  it("отмененият клиент пази ПЛАТЕНАТА тарифа до accessUntil, макар plan да е free", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: false, plan: "free", trialEndsAt: null,
      accessUntil: new Date(Date.now() + 10 * DAY), gracePlan: "whitelabel",
      planSource: null, stripeStatus: "canceled",
    });

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("whitelabel");
    expect(tier.isPremium).toBe(true);
    // Платил е за white-label — гратисът връща точно него, не „premium“.
    expect(tier.hasWhiteLabel).toBe(true);
  });

  it("изтекъл accessUntil не дава нищо", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: false, plan: "free", trialEndsAt: null,
      accessUntil: new Date(Date.now() - DAY), gracePlan: "whitelabel",
      planSource: null, stripeStatus: "canceled",
    });

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("free");
    expect(tier.isPremium).toBe(false);
  });

  it("липсващ gracePlan пада на premium, не на free (не наказваме стар ред)", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: false, plan: "free", trialEndsAt: null,
      accessUntil: new Date(Date.now() + DAY), gracePlan: null,
      planSource: null, stripeStatus: "canceled",
    });

    expect((await getServerTier("s1")).plan).toBe("premium");
  });

  it("гратисът НИКОГА не сваля жив по-висок план", async () => {
    // Отмени premium, после купи white-label: остатъчният
    // gracePlan не бива да смъква новия план.
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: true, plan: "whitelabel", trialEndsAt: null,
      accessUntil: new Date(Date.now() + DAY), gracePlan: "premium",
      planSource: "stripe", stripeStatus: "active",
    });

    expect((await getServerTier("s1")).plan).toBe("whitelabel");
  });

  it("refund зануляваше accessUntil → никакъв гратис (парите са върнати)", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      isPremium: false, plan: "free", trialEndsAt: null,
      accessUntil: null, gracePlan: null, planSource: null, stripeStatus: "refunded",
    });

    expect((await getServerTier("s1")).isPremium).toBe(false);
  });

  it("effectivePremiumWhere/effectiveFreeWhere знаят за accessUntil", async () => {
    const now = new Date();
    expect(effectivePremiumWhere(now).OR).toContainEqual({ accessUntil: { gt: now } });
    expect(effectiveFreeWhere(now).AND).toContainEqual({
      OR: [{ accessUntil: null }, { accessUntil: { lte: now } }],
    });
  });
});
