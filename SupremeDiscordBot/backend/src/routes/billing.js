// backend/src/routes/billing.js
// Доставчико-неутралният поглед към плащанията за таблото.
//
//   GET /api/billing/config        — публична конфигурация (провайдър, магазин,
//                                    тарифи + SKU) — без тайни, без автентикация
//                                    (същото стои и в URL-а на магазина).
//   GET /api/billing/:serverId     — състоянието на конкретен сървър: ефективен
//                                    план, източник на правата, Discord абонамент,
//                                    гратис, безплатен White-label грант,
//                                    легаси Stripe.
//
// ЗАЩО отделен маршрут, а не `/api/stripe/status`: старият е зад `requireStripe`
// и връща 503, когато няма Stripe ключ. При Discord-only инсталация (решението на
// собственика, 12.09.2026) таблото оставаше без никакъв източник за „платен ли
// е сървърът и откъде“. Тук нищо не зависи от Stripe: четем нашата база, а
// правата идват от проверени Discord entitlement-и (виж discordEntitlements.js).

import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth, loadUser, requireServerAdmin } from "../middleware/auth.js";
import { getServerTier, exportWindowUntil, freeRetentionDays, grantActive, recentStripeDiscordConflict } from "../lib/premium.js";
import { billingConfig, discordSkuUrl } from "../lib/billing.js";
import { discordSubscriptionLabel } from "../lib/discordSubscription.js";

const router = Router();

router.get("/config", (_req, res) => {
  res.json(billingConfig());
});

router.get("/:serverId", requireAuth, loadUser, requireServerAdmin, async (req, res, next) => {
  try {
    const server = await prisma.server.findUnique({
      where: { id: req.params.serverId },
      select: {
        isPremium: true, plan: true, planSource: true, premiumSince: true,
        billingInterval: true,
        // Discord Premium Apps
        discordEntitlementId: true, discordSkuId: true,
        discordSubscriptionId: true, discordSubscriptionStatus: true,
        discordCurrentPeriodEnd: true,
        // Легаси Stripe (само заварени абонати)
        stripeSubscriptionId: true, stripeStatus: true, stripeCustomerId: true,
        // Гратис след отмяна (v40)
        accessUntil: true, gracePlan: true,
        // Котвите на 30-дневния прозорец за експорт (v55: край на абонамент през Discord).
        paidAccessEndedAt: true, trialEndsAt: true,
        // Безплатен White-label грант (3.18.0, бившите многосървърни места). `grantRef`
        // (Stripe id на стария абонамент) нарочно не се чете — таблото няма нужда от него.
        grantPlan: true, grantUntil: true, grantReason: true,
      },
    });
    if (!server) return res.status(404).json({ error: "Server not found" });

    const now = new Date();
    const tier = await getServerTier(req.params.serverId);
    const graceActive = !!(server.accessUntil && server.accessUntil > now);
    // Грантът се показва само докато е активен — честна дата, не история.
    const grant = grantActive(server, now)
      ? { plan: server.grantPlan, until: server.grantUntil, reason: server.grantReason }
      : null;
    const config = billingConfig();

    // Откъде идват правата ДНЕС. Един източник, една дума — таблото не гадае
    // по комбинация от колони (класът „едно правило, N определения“).
    let source = "none";
    if (server.planSource === "discord" && server.discordEntitlementId) source = "discord";
    else if (server.planSource === "stripe" || server.stripeSubscriptionId) source = "stripe";
    else if (server.planSource === "manual") source = "manual";
    else if (grant) source = "grant";
    else if (graceActive) source = "grace";

    // К15.3 — двойно плащане (жив Stripe + Discord покупка, или обратното):
    // последният одит DISCORD_GRANT_BLOCKED_STRIPE в прозореца от 26 ч, иначе null.
    // Изтича сам, щом конфликтът спре да се записва (един ред на ден).
    const conflict = await recentStripeDiscordConflict(req.params.serverId);

    res.json({
      provider: config.provider,
      isPremium: tier.isPremium,
      plan: tier.plan,
      planLabel: tier.planLabel,
      hasWhiteLabel: tier.hasWhiteLabel,
      source,
      premiumSince: server.premiumSince,
      graceActive,
      accessUntil: server.accessUntil,
      gracePlan: server.gracePlan,
      // До кога данните могат да се свалят след края на платения период (ISO или
      // null). Таблото показва експорта по това поле, не по `isPremium`: иначе
      // правото на експорт остава на хартия точно когато е нужно (А1).
      exportUntil: exportWindowUntil(server),
      freeRetentionDays: freeRetentionDays(server),
      // Отделен от собствения план: при собствен абонамент `source` остава неговият,
      // а грантът пак се вижда, за да знае клиентът докога е безплатният период.
      grant,
      conflict,
      discord: {
        entitlementId: server.discordEntitlementId,
        skuId: server.discordSkuId,
        subscriptionId: server.discordSubscriptionId,
        // Само етикет — правата НИКОГА не се извеждат от статуса на абонамента
        // (Discord: entitlement-ът е източникът на истината).
        status: server.discordSubscriptionStatus,
        statusLabel: discordSubscriptionLabel(server.discordSubscriptionStatus),
        currentPeriodEnd: server.discordCurrentPeriodEnd,
        storeUrl: config.discord.storeUrl,
        // Линк към точно този SKU при ъпгрейд/подновяване; при липса — магазина.
        manageUrl: discordSkuUrl(server.plan === "whitelabel" ? "whitelabel" : "premium") || config.discord.storeUrl,
      },
      stripe: {
        legacy: source === "stripe",
        status: server.stripeStatus,
        // Порталът за заварени абонати работи само при конфигуриран Stripe.
        portalAvailable: config.stripe.legacyManagement && Boolean(server.stripeCustomerId),
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
