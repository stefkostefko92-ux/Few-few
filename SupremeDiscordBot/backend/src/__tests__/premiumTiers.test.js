// backend/src/__tests__/premiumTiers.test.js
// Locks in the v3.0 tier gating: which plan unlocks which feature, and the
// Stripe-price / Discord-SKU → plan mappings (money-critical).
import { describe, it, expect, beforeEach } from "vitest";
import {
  planHasFeature, planConfig, planFromStripePrice, planFromDiscordSku, stripePriceId, PLANS,
  missingStripePrices,
} from "../lib/premium.js";

describe("planHasFeature (tier gating)", () => {
  it("free unlocks no premium feature", () => {
    expect(planHasFeature("free", "automation.sticky")).toBe(false);
    expect(planHasFeature("free", "integrations.whiteLabel")).toBe(false);
  });

  it("premium unlocks everything EXCEPT white-label", () => {
    expect(planHasFeature("premium", "automation.recurring")).toBe(true);
    expect(planHasFeature("premium", "integrations.webhooks")).toBe(true);
    expect(planHasFeature("premium", "integrations.whiteLabel")).toBe(false);
  });

  it("white-label unlocks white-label plus everything premium has", () => {
    expect(planHasFeature("whitelabel", "integrations.whiteLabel")).toBe(true);
    expect(planHasFeature("whitelabel", "integrations.webhooks")).toBe(true);
  });

  // 3.18.0 (Е2): многосървърните планове ги няма. Стар низ в базата пада на free
  // при четене — затова миграция v65 ги превежда в whitelabel (Б5).
  it("стълбата е само free · premium · whitelabel", () => {
    expect(Object.keys(PLANS)).toEqual(["free", "premium", "whitelabel"]);
    for (const p of Object.values(PLANS)) expect(p.maxServers).toBe(1);
    expect(planConfig("agency10").rank).toBe(PLANS.free.rank);
  });

  it("unknown plan degrades to free", () => {
    expect(planConfig("bogus").rank).toBe(PLANS.free.rank);
    expect(planHasFeature("bogus", "automation.sticky")).toBe(false);
  });
});

describe("Stripe price ↔ plan mapping", () => {
  beforeEach(() => {
    process.env.STRIPE_PRICE_PREMIUM_MONTH = "price_pm";
    process.env.STRIPE_PRICE_PREMIUM_YEAR = "price_py";
    process.env.STRIPE_PRICE_WHITELABEL_MONTH = "price_wm";
    process.env.STRIPE_PRICE_AGENCY10_YEAR = "price_a10y";
    process.env.STRIPE_PRICE_AGENCY5_MONTH = "price_a5m";
    process.env.STRIPE_PRICE_ID = "price_legacy";
  });

  it("resolves plan + interval from a price id", () => {
    expect(planFromStripePrice("price_pm")).toEqual({ plan: "premium", interval: "month" });
    expect(planFromStripePrice("price_py")).toEqual({ plan: "premium", interval: "year" });
    expect(planFromStripePrice("price_wm")).toEqual({ plan: "whitelabel", interval: "month" });
  });

  // Д6 (3.18.0): STRIPE_PRICE_AGENCY* остават само като легаси маркери. Сървърен
  // абонамент на такава цена (смяна през портала) е White-label — същият ранг,
  // не тихият резервен „premium“ и никога agency5/agency10.
  it("Д6: легаси цените STRIPE_PRICE_AGENCY* дават whitelabel", () => {
    expect(planFromStripePrice("price_a10y")).toEqual({ plan: "whitelabel", interval: "year" });
    expect(planFromStripePrice("price_a5m")).toEqual({ plan: "whitelabel", interval: "month" });
  });

  it("Е2: missingStripePrices не иска агенционни цени", () => {
    for (const k of Object.keys(process.env)) if (k.startsWith("STRIPE_PRICE_")) delete process.env[k];
    expect(missingStripePrices()).toEqual([
      "STRIPE_PRICE_PREMIUM_MONTH", "STRIPE_PRICE_PREMIUM_YEAR",
      "STRIPE_PRICE_WHITELABEL_MONTH", "STRIPE_PRICE_WHITELABEL_YEAR",
    ]);
  });

  it("grandfathers the legacy single price into white-label", () => {
    expect(planFromStripePrice("price_legacy")).toEqual({ plan: "whitelabel", interval: "month" });
  });

  it("returns null for an unknown price", () => {
    expect(planFromStripePrice("price_unknown")).toBeNull();
    expect(planFromStripePrice(undefined)).toBeNull();
  });

  it("stripePriceId looks up the configured env id", () => {
    expect(stripePriceId("premium", "month")).toBe("price_pm");
    expect(stripePriceId("whitelabel", "month")).toBe("price_wm");
  });

  // Ценова промяна (2026-08): env-ът може да носи СПИСЪК "нов,стар" — новата
  // цена е за checkout, старата остава разпознаваема при подновяване на
  // grandfather-нат абонат. Без това webhook-ът „сваля“ стар абонат на
  // default план при всяка фактура.
  it("comma-list env: всички id-та се разпознават, checkout взима първия", () => {
    process.env.STRIPE_PRICE_PREMIUM_MONTH = "price_pm_new, price_pm_old";
    expect(planFromStripePrice("price_pm_new")).toEqual({ plan: "premium", interval: "month" });
    expect(planFromStripePrice("price_pm_old")).toEqual({ plan: "premium", interval: "month" });
    expect(stripePriceId("premium", "month")).toBe("price_pm_new");
  });
});

describe("Discord SKU ↔ plan mapping", () => {
  beforeEach(() => {
    process.env.DISCORD_SKU_PREMIUM = "sku_prem";
    process.env.DISCORD_SKU_WHITELABEL = "sku_wl";
  });
  it("maps SKUs to plans, unknown → null", () => {
    expect(planFromDiscordSku("sku_prem")).toBe("premium");
    expect(planFromDiscordSku("sku_wl")).toBe("whitelabel");
    expect(planFromDiscordSku("sku_other")).toBeNull();
  });

  // Е2: остатъчен DISCORD_SKU_AGENCY* в средата не се мапва към нищо.
  it("Е2: стар агенционен SKU env не дава план", () => {
    process.env.DISCORD_SKU_AGENCY10 = "sku_a10";
    try {
      expect(planFromDiscordSku("sku_a10")).toBeNull();
    } finally {
      delete process.env.DISCORD_SKU_AGENCY10;
    }
  });
});
