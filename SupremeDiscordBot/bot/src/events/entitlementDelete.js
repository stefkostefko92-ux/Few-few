// bot/src/events/entitlementDelete.js
// Native Discord monetization: an entitlement was deleted (refund / chargeback /
// Discord-side removal). The backend revokes Premium ONLY if the server is still
// provisioned by exactly this Discord entitlement — Stripe-backed servers are
// never touched.
import { Events } from "discord.js";
// Повторни опити при мрежа/5xx (одит за готовност 14.12.2026) — utils/entitlementForward.js.
import { forwardEntitlement } from "../utils/entitlementForward.js";

export default {
  name: Events.EntitlementDelete,
  once: false,
  async execute(entitlement) {
    try {
      await forwardEntitlement("delete", entitlement);
      console.log(`💎 Entitlement deleted: sku=${entitlement.skuId} guild=${entitlement.guildId}`);
    } catch (err) {
      console.error("Failed to forward entitlementDelete after retries (the 6-hourly reconcile will converge):", err?.response?.data?.error || err.message);
    }
  },
};
