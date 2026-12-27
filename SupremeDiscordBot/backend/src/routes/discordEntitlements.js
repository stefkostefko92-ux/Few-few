// backend/src/routes/discordEntitlements.js
// Internal endpoints called BY the Discord bot for native monetization:
//   POST /entitlement               — single gateway event (CREATE/UPDATE/DELETE)
//   POST /entitlements/reconcile    — startup sweep against the full active set
//
// Discord does NOT redeliver entitlement gateway events after a disconnect, and
// a subscription's natural end arrives only as ENTITLEMENT_UPDATE with a past
// ends_at. If that single event is missed, nothing else would ever flip the
// server back — hence the reconcile endpoint: the bot fetches ALL active
// entitlements on ready (GET /applications/{id}/entitlements) and we converge:
// grant every active one, revoke every Discord-provisioned server whose
// entitlement is no longer in the active set.
//
// Discord subscription SKUs are per-guild → only `premium` and `whitelabel` are
// mappable here (env DISCORD_SKU_PREMIUM / DISCORD_SKU_WHITELABEL); any other
// SKU is ignored.
//
// Only the bot calls this (requireBotSecret). Grants are idempotent and never
// touch Stripe-provisioned servers (mutual exclusivity, both directions).

import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { writeAudit } from "../lib/auditLog.js";
import { requireBotSecret } from "../middleware/auth.js";
import {
  planFromDiscordSku, planConfig, syncServerPaidFlag, hasLiveStripeSubscription, recordStripeDiscordConflict,
  paidAccessEnd, getServerTier, exportWindowUntil, freeRetentionDays, EXPORT_GRACE_DAYS,
} from "../lib/premium.js";
import { alertOwner, ALERT_KINDS } from "../lib/securityAlerts.js";
import { dmUser, reconcileWhitelabel } from "../services/botNotifier.js";

const router = Router();

router.use(requireBotSecret);

// endsAt arrives as entitlement.endsTimestamp (ms number) or null; tolerate a
// string/ISO too. null/undefined ⇒ perpetual entitlement (no expiry).
const entitlementShape = z.object({
  id: z.string().min(1),
  skuId: z.string().min(1),
  guildId: z.string().min(1).nullish(),
  userId: z.string().min(1).nullish(),
  endsAt: z.union([z.number(), z.string()]).nullish(),
  // v3.3 — Discord entitlement type (8 = APPLICATION_SUBSCRIPTION, 1 = PURCHASE,
  // 3/4 = DEVELOPER_GIFT/TEST_MODE_PURCHASE…) и `deleted` (изтрит entitlement,
  // напр. refund). `deleted: true` ⇒ revoke независимо от типа на събитието —
  // Discord го праща и в UPDATE/LIST, не само в DELETE.
  type: z.number().int().nullish(),
  deleted: z.boolean().nullish(),
});

const eventSchema = z.object({
  type: z.enum(["create", "update", "delete"]),
  entitlement: entitlementShape,
});

// v3.3 — SUBSCRIPTION_CREATE/UPDATE/DELETE (Premium App Subscription object).
// Няма guild_id в обекта: сървърът се намира през entitlement_ids ↔
// Server.discordEntitlementId. Статусът е СУРОВОТО число от жицата
// (lib/discordSubscription.js го превежда по документацията).
const subscriptionShape = z.object({
  id: z.string().min(1),
  userId: z.string().min(1).nullish(),
  skuIds: z.array(z.string().min(1)).max(50).default([]),
  entitlementIds: z.array(z.string().min(1)).max(50).default([]),
  renewalSkuIds: z.array(z.string().min(1)).max(50).nullish(),
  status: z.number().int().min(0).max(255).nullish(),
  currentPeriodStart: z.union([z.number(), z.string()]).nullish(),
  currentPeriodEnd: z.union([z.number(), z.string()]).nullish(),
  canceledAt: z.union([z.number(), z.string()]).nullish(),
});

const subscriptionEventSchema = z.object({
  type: z.enum(["create", "update", "delete"]),
  subscription: subscriptionShape,
});

function toDate(v) {
  if (v === null || v === undefined) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

const reconcileSchema = z.object({
  // The bot's full ACTIVE entitlement list (excludeEnded). Bounded generously —
  // one entry per subscribed guild.
  entitlements: z.array(entitlementShape).max(10000),
  /** Кога ботът е започнал да чете списъка от Discord (3.24.1). */
  listedAt: z.number().int().positive().nullish(),
});

const DISCORD_GRANTABLE = new Set(["premium", "whitelabel"]);

function isExpired(ent, now = new Date()) {
  const endsAt = ent.endsAt != null ? new Date(ent.endsAt) : null;
  return !!(endsAt && !Number.isNaN(endsAt.getTime()) && endsAt <= now);
}

const DISCORD_EPOCH = 1420070400000;
const LIST_MARGIN_MS = 60_000;
/** Кога е създадено правото — от самото ID (docs.discord.com/developers/reference#snowflakes). */
const createdAt = (id) => (/^\d{17,20}$/.test(id) ? Number(BigInt(id) >> 22n) + DISCORD_EPOCH : 0);

/**
 * Grant a plan for one active entitlement. Idempotent; never overwrites a
 * Stripe-provisioned server. Returns a small outcome object for logging.
 */
async function grantEntitlement(ent, via, { isActive = () => true } = {}) {
  const plan = planFromDiscordSku(ent.skuId);
  // Hard-guard: only per-guild SKUs (premium/whitelabel) are Discord-grantable.
  if (!plan || !DISCORD_GRANTABLE.has(plan) || !ent.guildId) {
    return { ignored: !ent.guildId ? "no guildId" : "unmapped or non-guild sku" };
  }

  // Only provision servers that already exist (bot must have joined first).
  const server = await prisma.server.findUnique({
    where: { id: ent.guildId },
    select: {
      id: true, plan: true, planSource: true, stripeSubscriptionId: true, stripeStatus: true,
      discordEntitlementId: true, archiveRetentionDays: true,
    },
  });
  if (!server) return { ignored: "unknown server" };

  // Mutual exclusivity: never let a Discord grant overwrite a server with a LIVE
  // Stripe subscription — otherwise a later ENTITLEMENT_DELETE would (via the
  // planSource==="discord" guard) revoke a still-paying Stripe customer.
  //
  // К15.2 — пита се за ЖИВОСТ, не за наличие на маркери: мъртъв Stripe (unpaid,
  // paused, incomplete_expired, canceled, refunded, disputed) оставя
  // `planSource`/`stripeSubscriptionId` в базата, а клиентът е платил в Discord —
  // правото минава с planSource "discord".
  // К15.3 — жив Stripe + Discord покупка = двойно плащане. Правото не се сменя;
  // един одит на entitlement на UTC ден и аларма към собственика само при нов
  // ред (redelivery и reconcile на 6 ч не плюят). Връщането на пари е ръчно в
  // Discord/Stripe (извън обхвата на кода, спец „Извън обхвата“).
  if (hasLiveStripeSubscription(server)) {
    const fresh = await recordStripeDiscordConflict({
      serverId: server.id, entitlementId: ent.id, via, stripeStatus: server.stripeStatus,
    });
    if (fresh) {
      Promise.resolve(alertOwner(
        `${ALERT_KINDS.BILLING_DOUBLE_SOURCE}:${server.id}:${ent.id}`,
        "Двойно плащане: Discord покупка върху жив Stripe абонамент",
        `Сървър ${server.id} плаща и през Stripe (статус ${server.stripeStatus}), а в Discord е купено право ${ent.id}. ` +
          "Правото НЕ е сменено. Провери и върни едното плащане ръчно.",
      )).catch(() => {});
    }
    return { ignored: "server has a live Stripe subscription", blocked: "stripe" };
  }

  // Idempotent no-op: already granted this exact entitlement + plan (avoids
  // duplicate audit rows on redelivered gateway events / every reconcile).
  if (server.planSource === "discord" && server.discordEntitlementId === ent.id && server.plan === plan) {
    return { alreadyGranted: true };
  }

  // Ранг: друг активен Discord entitlement с ПО-ВИСОК план не се сваля от по-евтин.
  // Иначе отказан стар Premium (ENTITLEMENT_UPDATE с бъдещ endsAt) сваляше платения
  // White-label до premium, а при изтичането си — до free (одит за готовност 14.12.2026).
  // Ако по-високият после изтече, по-ниският се връща при следващия reconcile.
  // В reconcile гардът важи само ако записаният по-висок entitlement е в АКТИВНИЯ набор:
  // изтекъл без събитие W иначе блокираше активния P, а после същият reconcile отнемаше W
  // → сървърът оставаше free до 6 ч (червен екип F1, 14.12.2026).
  if (
    server.planSource === "discord" &&
    server.discordEntitlementId &&
    server.discordEntitlementId !== ent.id &&
    isActive(server.discordEntitlementId) &&
    planConfig(server.plan).rank > planConfig(plan).rank
  ) {
    return { ignored: "lower plan than the active Discord entitlement" };
  }

  // Срокът за транскриптите не се пипа при покупка (K2, решение на собственика 16.12.2026):
  // операторът го избира в таблото (Free 7/14/30; платен и 90/180/365 или без срок).

  try {
    await prisma.server.update({
      where: { id: ent.guildId },
      data: {
        isPremium: true,
        plan,
        planSource: "discord",
        discordEntitlementId: ent.id,
        discordSkuId: ent.skuId,
        // А1: нов платен период — старият прозорец за експорт вече не важи.
        paidAccessEndedAt: null,
        // RT2: старият Stripe маркер за просрочие не важи за право, платено в Discord —
        // иначе нощният dunning сваля платения план по дата от мъртъв абонамент.
        pastDueSince: null,
      },
    });
  } catch (err) {
    if (err?.code === "P2025") return { ignored: "server vanished" };
    throw err;
  }

  // ПАРИЧЕН ПЪТ — `ent.userId` е купувачът от Discord монетизацията, който
  // почти сигурно НЕ е влизал в нашето табло. `auditLog.actorId` е външен ключ
  // към `users`: суровият запис хвърляше СЛЕД като премиумът вече е даден, тоест
  // успешно плащане се отчиташе като провал, а следата се губеше. writeAudit
  // мести непознатия актьор в `actorTag` и никога не проваля дарението на плана.
  await writeAudit({
    actorId: ent.userId || null,
    actorTag: ent.userId ? undefined : "SYSTEM",
    serverId: ent.guildId,
    action: "PREMIUM_GRANTED_DISCORD",
    targetId: ent.guildId,
    metadata: { entitlementId: ent.id, skuId: ent.skuId, plan, via, entitlementType: ent.type ?? null },
  });

  return { granted: true, plan };
}

// ─── POST /api/discord/subscription ──────────────────────────────────────────
// SUBSCRIPTION_* събитие от бота. НИКОГА не дава и не отнема права — това е
// работа на entitlement-а (Discord: „entitlements are the source of truth“).
// Записваме само състоянието („подновява се“ / „изтича на …“) при сървъра,
// чийто Discord entitlement е в subscription.entitlement_ids, и одитираме.
router.post("/subscription", async (req, res, next) => {
  const parsed = subscriptionEventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid subscription payload", details: parsed.error.flatten() });
  }
  const { type, subscription: sub } = parsed.data;

  try {
    if (sub.entitlementIds.length === 0) return res.json({ ok: true, ignored: "no entitlementIds" });

    const servers = await prisma.server.findMany({
      where: { discordEntitlementId: { in: sub.entitlementIds } },
      select: { id: true, discordEntitlementId: true },
    });
    if (servers.length === 0) return res.json({ ok: true, ignored: "no server for these entitlements" });

    const periodEnd = toDate(sub.currentPeriodEnd);
    const status = sub.status ?? null;
    for (const s of servers) {
      await prisma.server.update({
        where: { id: s.id },
        data: {
          discordSubscriptionId: sub.id,
          discordSubscriptionStatus: status,
          discordCurrentPeriodEnd: periodEnd,
        },
      }).catch((err) => { if (err?.code !== "P2025") throw err; });

      await writeAudit({
        actorId: sub.userId || null,
        actorTag: sub.userId ? undefined : "SYSTEM",
        serverId: s.id,
        action: `DISCORD_SUBSCRIPTION_${type.toUpperCase()}`,
        targetId: s.id,
        metadata: {
          subscriptionId: sub.id,
          status,
          skuIds: sub.skuIds,
          renewalSkuIds: sub.renewalSkuIds ?? null,
          currentPeriodEnd: periodEnd,
          canceledAt: toDate(sub.canceledAt),
        },
      });
    }

    return res.json({ ok: true, updated: servers.length });
  } catch (err) {
    next(err);
  }
});

const REVOKED = "PREMIUM_REVOKED_DISCORD";
const NOTICE = "PLAN_ENDED_NOTICE";

/**
 * 3.24.1 — собственикът научава, че планът е свършил и какво ще се изтрие: на Free затворените тикети пазят
 * съобщенията и преписите си най-много 30 дни (jobs/dataRetention.js, lib/archiveCleanup.js), а досега го казваше
 * само таблото. Вика се САМО от пълната проверка, след като всички действащи права са дадени: в мига на самото
 * събитие не се знае има ли сървърът второ платено право и съобщението лъжеше клиент, който още плаща.
 * Одитът помни на кого е казано. Записва се ПРЕДИ пращането: затворени ЛС не бива да се пробват на всеки 6 часа.
 */
async function sendEndedNotices() {
  const last = await prisma.auditLog.findMany({
    where: { action: { in: [REVOKED, NOTICE] }, createdAt: { gte: new Date(Date.now() - EXPORT_GRACE_DAYS * 86_400_000) } },
    orderBy: { createdAt: "asc" }, select: { serverId: true, action: true, createdAt: true },
  });
  const at = { [REVOKED]: new Map(), [NOTICE]: new Map() };
  for (const r of last) at[r.action].set(r.serverId, r.createdAt);
  for (const [serverId, revokedAt] of at[REVOKED]) {
    const told = at[NOTICE].get(serverId);
    if (serverId && !(told && told >= revokedAt)) await notifyPlanEnded(serverId);
  }
}

// Една след друга: две проверки наведнъж (таймерът и бутонът в конзолата) иначе пращат едно и също два пъти.
let notices = Promise.resolve();
const notifyEndedPlans = () => (notices = notices.then(sendEndedNotices)
  .catch((err) => console.warn(`[entitlements] известията за край на плана: ${err?.message}`)));

async function notifyPlanEnded(serverId) {
  try {
    if ((await getServerTier(serverId)).isPremium) return; // остава платен по друг път (грант, Stripe, друго право)
    const server = await prisma.server.findUnique({
      where: { id: serverId },
      select: { name: true, ownerId: true, accessUntil: true, trialEndsAt: true, paidAccessEndedAt: true, archiveRetentionDays: true },
    });
    const until = exportWindowUntil(server);
    if (!until) return; // прозорецът е минал: няма какво да се спаси
    // Не се ли запише, следващата проверка опитва пак — иначе съобщението би идвало на всеки шест часа.
    if (!(await writeAudit({ actorTag: "SYSTEM", serverId, action: NOTICE, targetId: serverId, metadata: { until } }))) return;
    const day = `<t:${Math.floor(Date.parse(until) / 1000)}:D>`;
    dmUser(server.ownerId, {
      title: "Your paid plan has ended",
      description:
        `**${server.name ?? serverId}** is now on the Free plan. Your settings are kept.\n\n` +
        `The Free plan keeps the messages and transcripts of closed tickets for ${freeRetentionDays(server)} days. Older ones will be deleted after ${day}. ` +
        `Until then you can download your data:\n` +
        `${process.env.FRONTEND_URL || ""}/dashboard/${serverId}/premium`,
      color: 0xf0b232,
    }, { purpose: "PREMIUM_ENDED", serverId })?.catch?.((err) => console.warn(`[entitlements] ЛС до собственика на ${serverId} не мина: ${err?.message}`));
  } catch (err) {
    console.warn(`[entitlements] известието за ${serverId} не беше изпратено: ${err?.message}`);
  }
}

/**
 * Revoke a server's Discord-provisioned plan — only when it is provisioned by
 * exactly `entitlementId`. Never downgrades a Stripe-backed server.
 */
async function revokeServer(serverId, entitlementId, reason, endedAt = null) {
  const server = await prisma.server.findUnique({
    where: { id: serverId },
    select: { id: true, planSource: true, discordEntitlementId: true, discordSkuId: true, paidAccessEndedAt: true },
  });
  if (!server) return { ignored: "unknown server" };
  if (server.planSource !== "discord" || server.discordEntitlementId !== entitlementId) {
    return { ignored: "not owned by this discord entitlement" };
  }

  let revoked;
  try {
    revoked = await prisma.$transaction(async (tx) => {
      // Условно: същото събитие и пълната проверка може да дойдат наведнъж — отнема и записва само единият.
      const { count } = await tx.server.updateMany({
        where: { id: serverId, planSource: "discord", discordEntitlementId: entitlementId },
        data: {
          plan: "free",
          planSource: null,
          discordEntitlementId: null,
          discordSkuId: null,
          // А1: котва САМО за прозореца за експорт (30 дни). НЕ accessUntil —
          // то вдига плана; тук планът остава free.
          // Никога в бъдещето: при възстановена сума `endsAt` е краят на периода,
          // който още не е дошъл — прозорецът щеше да стане endsAt + 30 дни.
          paidAccessEndedAt: paidAccessEnd(server, endedAt),
        },
      });
      // НЕ хардкодвай isPremium:false — сървърът може да има активен безплатен
      // грант (3.18.0, `grantPlan`/`grantUntil`), който не зависи от Discord
      // entitlement-а и не се пипа тук. Recompute-ни: остава платен при грант,
      // иначе → free.
      if (!count) return false;
      await syncServerPaidFlag(serverId, tx);
      // В същата транзакция: без този ред известието не тръгва, а повторът на бота вече не би намерил какво да отнеме.
      await tx.auditLog.create({
        data: {
          actorId: null,
          actorTag: "SYSTEM",
          serverId,
          action: REVOKED,
          targetId: serverId,
          metadata: { entitlementId, reason },
        },
      });
      return true;
    });
  } catch (err) {
    if (err?.code === "P2025") return { ignored: "server vanished" };
    throw err;
  }
  if (!revoked) return { ignored: "not owned by this discord entitlement" };


  // Discord entitlement отпадна → ако сървърът е ползвал бранд бот през него,
  // клиентът трябва да СЛЕЗЕ (освен ако не е покрит по друг път — reconcile-ът
  // чете ефективния tier, не приема сляпо, че пада).
  reconcileWhitelabel(serverId);

  return { revoked: true };
}

// ─── POST /api/discord/entitlement ───────────────────────────────────────────
// Single gateway event forwarded live by the bot.
router.post("/entitlement", async (req, res, next) => {
  const parsed = eventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid entitlement payload", details: parsed.error.flatten() });
  }
  const { type, entitlement: ent } = parsed.data;

  try {
    // A delete event, a `deleted` flag OR an entitlement that has already
    // lapsed ⇒ revoke.
    if (type === "delete" || ent.deleted === true || isExpired(ent)) {
      if (!ent.guildId) return res.json({ ok: true, ignored: "no guildId" });
      const reason = type === "delete" ? "delete" : ent.deleted ? "deleted-flag" : "expired";
      const outcome = await revokeServer(ent.guildId, ent.id, reason, toDate(ent.endsAt));
      return res.json({ ok: true, ...outcome });
    }

    const outcome = await grantEntitlement(ent, type);
    return res.json({ ok: true, ...outcome });
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/discord/entitlements/reconcile ────────────────────────────────
// Startup convergence sweep: body carries the application's FULL active
// entitlement list. Grants anything active we missed; revokes any
// Discord-provisioned server whose entitlement is no longer active.
router.post("/entitlements/reconcile", async (req, res, next) => {
  const parsed = reconcileSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid reconcile payload", details: parsed.error.flatten() });
  }

  try {
    const now = new Date();
    const active = parsed.data.entitlements.filter((e) => e.guildId && e.deleted !== true && !isExpired(e, now));
    const activeIds = new Set(active.map((e) => e.id));
    // Купено, след като ботът е прочел списъка, го няма в него, но е платено: не се отнема и не се сваля (3.24.1).
    const { listedAt } = parsed.data;
    const isActive = (id) => activeIds.has(id) || (!!listedAt && createdAt(id) >= listedAt - LIST_MARGIN_MS);

    const result = { granted: 0, revoked: 0, ignored: 0 };

    // 1) Grant every active entitlement (idempotent per server).
    for (const ent of active) {
      const outcome = await grantEntitlement(ent, "reconcile", { isActive });
      if (outcome.granted) result.granted++;
      else result.ignored++;
    }

    // 2) Revoke Discord-provisioned servers whose entitlement disappeared
    //    (expired/refunded while the bot was offline — the one signal Discord
    //    never redelivers).
    const discordProvisioned = await prisma.server.findMany({
      where: { planSource: "discord", discordEntitlementId: { not: null } },
      select: { id: true, discordEntitlementId: true },
    });

    // Предпазител срещу масов погрешен revoke: празен активен списък при
    // налични Discord-обезпечени сървъри е по-вероятно fetch/pagination
    // проблем (или частичен Discord outage), отколкото „всички изтекоха
    // едновременно". Grant-овете по-горе са безвредни; revoke пропускаме.
    if (active.length === 0 && discordProvisioned.length > 0) {
      console.warn(
        `⚠️ Reconcile: active=0 но discordProvisioned=${discordProvisioned.length} — пропускам revoke (вероятен fetch проблем)`
      );
      return res.json({ ok: true, ...result, active: 0, skipped: "empty-active-guard" });
    }

    for (const server of discordProvisioned) {
      if (isActive(server.discordEntitlementId)) continue;
      const outcome = await revokeServer(server.id, server.discordEntitlementId, "reconcile-missing");
      if (outcome.revoked) result.revoked++;
    }

    // 3) Чак сега се знае кой наистина е останал без план.
    await notifyEndedPlans();

    console.log(
      `🔄 Discord entitlement reconcile: active=${active.length} granted=${result.granted} revoked=${result.revoked}`
    );
    return res.json({ ok: true, ...result, active: active.length });
  } catch (err) {
    next(err);
  }
});

export default router;
