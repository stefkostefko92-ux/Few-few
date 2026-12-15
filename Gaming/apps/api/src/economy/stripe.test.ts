import { describe, expect, it } from "vitest";
import { stripeEnabled } from "./stripe.js";

describe("stripeEnabled — магазинът продава само с двата ключа", () => {
  it("само таен ключ (без webhook тайна) → затворен: платеното нямаше да се начисли", () => {
    expect(stripeEnabled({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_WEBHOOK_SECRET: "" })).toBe(
      false,
    );
  });
  it("само webhook тайна → затворен", () => {
    expect(stripeEnabled({ STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: "whsec_x" })).toBe(false);
  });
  it("и двата → отворен", () => {
    expect(
      stripeEnabled({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_WEBHOOK_SECRET: "whsec_x" }),
    ).toBe(true);
  });
});
