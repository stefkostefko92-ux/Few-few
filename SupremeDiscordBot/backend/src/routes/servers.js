// backend/src/routes/servers.js
import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { fetchUserGuilds } from "../lib/discordRest.js";
import axios from "axios";
import { requireAuth, loadUser, requireServerAdmin } from "../middleware/auth.js";
import { encrypt, decrypt, decryptSafe } from "../lib/crypto.js";
import { notifyBot } from "../services/botNotifier.js";
import { isSupportedLanguage } from "../lib/languages.js";
import { getServerTier } from "../lib/premium.js";
import { guildIconUrl } from "../lib/discordCdn.js";
import { fetchMemberNames } from "../lib/memberNames.js";
import { memberJoinSettingsSchema } from "../lib/serverSettingsSchema.js";

// Категориите на Server Activity Logging — един източник за валидация.
const EVENT_LOG_CATEGORIES = ["voice", "members", "moderation", "messages", "server"];
const SNOWFLAKE = /^\d{17,20}$/;

/**
 * Изчиства per-категория лог каналите от клиентския вход.
 * Пази само познати категории с валиден Discord snowflake; празна/невалидна
 * стойност се ИЗХВЪРЛЯ (категорията пада обратно към общия eventLogChannelId).
 * Връща null при празен резултат, за да не трупаме празни обекти в базата.
 */
function sanitizeEventLogChannels(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const out = {};
  for (const cat of EVENT_LOG_CATEGORIES) {
    const v = input[cat];
    if (typeof v === "string" && SNOWFLAKE.test(v.trim())) out[cat] = v.trim();
  }
  return Object.keys(out).length ? out : null;
}

const router = Router();

// Strip sensitive credentials from server responses.
// customBotToken is write-only — never returned to the client.
function sanitizeServer(server) {
  if (!server) return server;
  // customBotToken е write-only. Stripe идентификаторите също не влизат в
  // отговора: таблото се нуждае от СЪСТОЯНИЕТО (stripeStatus, pastDueSince —
  // past-due банерът), не от id-тата. Изнесен customer/subscription id е удобна
  // отправна точка за социално инженерство към поддръжката на Stripe и няма
  // причина да го вижда всеки с Manage Server (червен екип, 07.08.2026).
  const {
    customBotToken: _token,
    stripeCustomerId: _cus,
    stripeSubscriptionId: _sub,
    ...safe
  } = server;
  // `icon` в базата е СУРОВИЯТ хеш (ботът го записва така). Клиентът рисува
  // `<img src={server.icon}>`, значи оттук излиза адрес или `null` — никога хеш.
  // Хеш в `src` е относителен адрес → SPA fallback-ът връща index.html и
  // иконката е счупено квадратче. (Виж lib/discordCdn.js.)
  safe.icon = guildIconUrl(safe.id, safe.icon);
  return safe;
}


// Apply auth middleware to all routes
router.use(requireAuth, loadUser);

// ─── GET /api/servers ─────────────────────────────────────────────────────────
// Return servers where the user is a member (fetched from Discord + cross-referenced DB)

router.get("/", async (req, res, next) => {
  try {
    // Get user's Discord guilds using their access token from DB session
    const session = await prisma.session.findFirst({
      where: { userId: req.user.id },
      orderBy: { createdAt: "desc" },
    });

    if (!session) return res.json([]);

    let discordGuilds;
    try {
      // Кеширано 30s + уважава Retry-After — виж lib/discordRest.js.
      discordGuilds = await fetchUserGuilds(decryptSafe(session.accessToken));
    } catch (discordErr) {
      if (discordErr?.response?.status === 401) {
        return res.status(401).json({ error: "Discord token expired — please log in again" });
      }
      if (discordErr?.response?.status === 429) {
        const retry = Number(discordErr.response.headers?.["retry-after"]) || 5;
        res.set("Retry-After", String(Math.ceil(retry)));
        return res.status(503).json({ error: "Discord is rate limiting us — try again shortly" });
      }
      throw discordErr;
    }

    // Filter to guilds where user is admin (has MANAGE_GUILD permission = bit 0x20)
    const adminGuilds = discordGuilds.filter((g) => {
      try {
        return g.permissions && (BigInt(g.permissions) & BigInt(0x20)) !== BigInt(0);
      } catch {
        return false; // malformed permissions value
      }
    });

    // Cross-reference with our DB to get premium status etc.
    // Exclude servers where the bot has been kicked (botRemovedAt != null).
    const serverIds = adminGuilds.map((g) => g.id);
    // Ефективно premium в списъка: собствен план ИЛИ активен trial ИЛИ активна
    // агенция (agency seat не сетва суровия isPremium — виж premium.js). Без
    // agency/trial проверката badge-ът липсваше на платени сървъри.
    const now = new Date();
    const dbServers = await prisma.server.findMany({
      where: { id: { in: serverIds }, botRemovedAt: null },
      select: {
        id: true, isPremium: true, stripeStatus: true, trialEndsAt: true,
        accessUntil: true,
        agencyId: true, agency: { select: { active: true } },
      },
    });
    const dbMap = Object.fromEntries(dbServers.map((s) => [s.id, s]));

    // Огледало на effectivePremiumWhere (premium.js): собствен план ИЛИ активен
    // trial ИЛИ v40 гратис ИЛИ активна агенция. Без `accessUntil` отменен-но-
    // платен сървър (gracePlan) се показваше като безплатен в списъка.
    const effectivePremium = (s) =>
      !!s && (s.isPremium
        || (s.trialEndsAt && s.trialEndsAt > now)
        || (s.accessUntil && s.accessUntil > now)
        || (s.agencyId && s.agency?.active));

    const result = adminGuilds.map((g) => ({
      id: g.id,
      name: g.name,
      icon: guildIconUrl(g.id, g.icon),
      botAdded: !!dbMap[g.id],
      isPremium: !!effectivePremium(dbMap[g.id]),
    }));

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/servers/:serverId ───────────────────────────────────────────────

router.get("/:serverId", requireServerAdmin, async (req, res, next) => {
  try {
    const server = await prisma.server.findUnique({
      where: { id: req.params.serverId },
      include: {
        _count: { select: { tickets: true, panels: true, forms: true } },
      },
    });

    if (!server) return res.status(404).json({ error: "Server not found" });

    // v2.0 — Enrich with computed tier state. getServerTier резолвира
    // собствен план + активен trial + AGENCY seat — суровият isPremium
    // изпускаше agency-покритите сървъри (dashboard ги показваше безплатни
    // дори платената функция да работи; при стара колона — обратното).
    const tier = await getServerTier(req.params.serverId);

    const response = sanitizeServer(server);
    response.isPremium = tier.isPremium;     // собствен план ИЛИ гратис ИЛИ agency
    response.plan = tier.plan;
    response.hasWhiteLabel = tier.hasWhiteLabel;
    // v3.3 — trial полетата (isTrial/trialDaysLeft/trialUsed/trialEndsAt) вече
    // не се излъчват: продуктът няма пробен период. Източникът на правата
    // (Discord/Stripe-легаси/агенция) се чете от GET /api/billing/:serverId.
    response.planSource = server.planSource;

    // Покритие от агенция + заетост на местата. Гербът на командния екран го
    // показва поименно („3/5 места“) — числото е РЕАЛНО, брои се тук, не се
    // догажда в клиента. Само за покрит сървър: за останалите е излишна заявка.
    if (server.agencyId) {
      const agency = await prisma.agency.findUnique({
        where: { id: server.agencyId },
        select: { active: true, plan: true, seatLimit: true },
      });
      response.agencyCovered = !!agency?.active;
      if (agency?.active) {
        response.agencyPlan = agency.plan;
        response.agencySeatLimit = agency.seatLimit;
        response.agencySeatsUsed = await prisma.server.count({ where: { agencyId: server.agencyId } });
      }
    } else {
      response.agencyCovered = false;
    }

    res.json(response);
  } catch (err) {
    next(err);
  }
});

// ─── PATCH /api/servers/:serverId ─────────────────────────────────────────────

// Р3.3 (3.17.0): срокът за транскриптите (archiveHtml) е избор на оператора —
// контролерът на тикетите. Free: до 30 дни; платен: и 90/180/365 и безсрочно (null).
export const RETENTION_FREE = [7, 14, 30];
export const RETENTION_PAID = [7, 14, 30, 90, 180, 365, null];
// Р5.1 (3.17.0): изричен списък с хора за разпределяне по ред — само ID-та, до 25.
const roundRobinStaffSchema = z.array(z.string().regex(/^\d{17,20}$/)).max(25);

router.patch("/:serverId", requireServerAdmin, async (req, res, next) => {
  const {
    logChannelId, archiveChannelId,
    customBotToken, customBotName, customBotAvatar,
    // Round-Robin (roundRobinRoleId остава в схемата до махането на колоната — кодът
    // вече не го чете; разпределя се по roundRobinStaffIds)
    roundRobinEnabled, roundRobinRoleId, roundRobinStaffIds,
    // v1.6 — appy.bot parity
    welcomerEnabled, welcomerChannelId, welcomerMessage, welcomerEmbedColor,
    welcomerDmEnabled, welcomerDmMessage,
    autoroleIds, autoroleBotIds,
    // v45 — „лепкави роли" (ролите се връщат при повторно присъединяване)
    stickyRolesEnabled,
    // Server event logging
    eventLogEnabled, eventLogChannelId, eventLogCategories, eventLogChannels,
    // Език на бота за ТОЗИ сървър — резервен, когато Discord клиентският
    // locale на потребителя не е сред поддържаните (виж bot/src/i18n).
    language,
  } = req.body;

  // З8: роли за автоматично даване и текстове за посрещане — валидират се ПРЕДИ
  // всякаква работа с базата.
  const joinSettings = memberJoinSettingsSchema.safeParse({
    autoroleIds, autoroleBotIds, welcomerMessage, welcomerDmMessage, welcomerEmbedColor,
  });
  if (!joinSettings.success) return res.status(400).json({ error: joinSettings.error.flatten() });

  const hasRetention = Object.prototype.hasOwnProperty.call(req.body ?? {}, "archiveRetentionDays");
  const archiveRetentionDays = req.body?.archiveRetentionDays;
  if (hasRetention && !RETENTION_PAID.includes(archiveRetentionDays)) {
    return res.status(400).json({ error: "archiveRetentionDays must be one of 7, 14, 30, 90, 180, 365 or null", code: "INVALID_RETENTION" });
  }
  let staffIds;
  if (roundRobinStaffIds !== undefined) {
    const parsed = roundRobinStaffSchema.safeParse(roundRobinStaffIds);
    if (!parsed.success) return res.status(400).json({ error: "roundRobinStaffIds must be up to 25 Discord user IDs", code: "INVALID_STAFF_LIST" });
    staffIds = [...new Set(parsed.data)];
  }

  try {
    const server = await prisma.server.findUnique({ where: { id: req.params.serverId } });
    if (!server) return res.status(404).json({ error: "Server not found" });

    // Tier guards — uses getServerTier() which honors active trial + agency.
    // White-label (custom bot) needs the White-label/Agency tier; round-robin
    // needs Premium or above.
    const tier = await getServerTier(req.params.serverId);
    const whiteLabelFields = [customBotToken, customBotName, customBotAvatar];
    if (whiteLabelFields.some((v) => v !== undefined) && !tier.hasWhiteLabel) {
      return res.status(403).json({
        error: "White-label custom bot requires the White-label or Agency plan.",
        code: "PREMIUM_REQUIRED", requiredPlan: "whitelabel", currentPlan: tier.plan,
      });
    }
    const premiumFields = [roundRobinEnabled, roundRobinStaffIds];
    const paidRetention = hasRetention && !RETENTION_FREE.includes(archiveRetentionDays);
    if ((premiumFields.some((v) => v !== undefined) || paidRetention) && !tier.isPremium) {
      return res.status(403).json({
        error: "This feature requires Premium.",
        code: "PREMIUM_REQUIRED", requiredPlan: "premium", currentPlan: tier.plan,
      });
    }

    const updated = await prisma.server.update({
      where: { id: req.params.serverId },
      data: {
        ...(logChannelId !== undefined && { logChannelId: logChannelId || null }),
        ...(archiveChannelId !== undefined && { archiveChannelId: archiveChannelId || null }),
        ...(customBotToken !== undefined && { customBotToken: customBotToken ? encrypt(customBotToken) : null }),
        ...(customBotName !== undefined && { customBotName: customBotName || null }),
        ...(customBotAvatar !== undefined && { customBotAvatar: customBotAvatar || null }),
        ...(roundRobinEnabled !== undefined && { roundRobinEnabled: Boolean(roundRobinEnabled) }),
        ...(roundRobinRoleId !== undefined && { roundRobinRoleId: roundRobinRoleId || null }),
        ...(staffIds !== undefined && { roundRobinStaffIds: staffIds }),
        ...(hasRetention && { archiveRetentionDays }),
        // v1.6 appy.bot fields
        ...(welcomerEnabled !== undefined && { welcomerEnabled: Boolean(welcomerEnabled) }),
        ...(welcomerChannelId !== undefined && { welcomerChannelId: welcomerChannelId || null }),
        ...(welcomerMessage !== undefined && { welcomerMessage: welcomerMessage || null }),
        ...(welcomerEmbedColor !== undefined && { welcomerEmbedColor: welcomerEmbedColor || null }),
        ...(welcomerDmEnabled !== undefined && { welcomerDmEnabled: Boolean(welcomerDmEnabled) }),
        ...(welcomerDmMessage !== undefined && { welcomerDmMessage: welcomerDmMessage || null }),
        ...(Array.isArray(autoroleIds) && { autoroleIds }),
        ...(Array.isArray(autoroleBotIds) && { autoroleBotIds }),
        // v45 — „лепкави роли". Изрично opt-in: автоматичното връщане на роли
        // има сигурностна тежест, затова се включва съзнателно, не по подразбиране.
        ...(stickyRolesEnabled !== undefined && { stickyRolesEnabled: Boolean(stickyRolesEnabled) }),
        // `stickyMessagesEnabled` е МАХНАТО от приеманите полета: нищо не го
        // четеше. Реалният превключвател е `enabled` на всяко sticky съобщение
        // (StickyMessage.enabled) и той РАБОТИ. Сървърният ключ беше замислен
        // като главен прекъсвач, но никога не се стигна до свързването му —
        // API-то го приемаше и го игнорираше. Колоната остава в базата (данните
        // не се пипат), просто вече не се преструваме, че значи нещо.
        // Server event logging (free feature — no premium gate)
        ...(eventLogEnabled !== undefined && { eventLogEnabled: Boolean(eventLogEnabled) }),
        ...(eventLogChannelId !== undefined && { eventLogChannelId: eventLogChannelId || null }),
        ...(Array.isArray(eventLogCategories) && {
          eventLogCategories: eventLogCategories.filter((c) => EVENT_LOG_CATEGORIES.includes(c)),
        }),
        // v37 — по избор СВОЙ канал за всяка категория. Приемаме само познати
        // категории и валидни Discord snowflake-и; празна стойност изчиства
        // записа (значи „ползвай общия канал“). Клиентски вход → не се вярва.
        ...(eventLogChannels !== undefined && {
          eventLogChannels: sanitizeEventLogChannels(eventLogChannels),
        }),
        // Език на бота за сървъра — валидиран срещу поддържаните; невалиден се
        // игнорира тихо, вместо да записва боклук.
        ...(language !== undefined && isSupportedLanguage(language) && { language }),
      },
    });

    // З10: изключеното „запазване на роли“ трие снимките на сървъра. Иначе
    // стари снимки оставаха до 180 дни и се връщаха при повторно включване —
    // данни без цел (GDPR чл. 5(1)(в)). Идемпотентно, скоупът е от пътя.
    if (stickyRolesEnabled !== undefined && !Boolean(stickyRolesEnabled)) {
      await prisma.memberRoleSnapshot.deleteMany({ where: { serverId: req.params.serverId } });
    }

    // If custom bot token was updated, tell the bot to restart the white-label client
    if (customBotToken !== undefined) {
      notifyBot("WHITELABEL_UPDATE", { serverId: req.params.serverId }).catch(() => {});
    }

    res.json(sanitizeServer(updated));
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/servers/:serverId/stats ─────────────────────────────────────────

router.get("/:serverId/stats", requireServerAdmin, async (req, res, next) => {
  try {
    const [ticketCount, openTickets, applications, closedThisWeek] = await Promise.all([
      prisma.ticket.count({ where: { serverId: req.params.serverId } }),
      prisma.ticket.count({ where: { serverId: req.params.serverId, status: "OPEN" } }),
      prisma.application.count({ where: { serverId: req.params.serverId } }),
      prisma.ticket.count({
        where: {
          serverId: req.params.serverId,
          status: "CLOSED",
          closedAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
        },
      }),
    ]);

    res.json({ ticketCount, openTickets, applications, closedThisWeek });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/servers/:serverId/member-names?ids=… ───────────────────────────
// Имената на членовете за страницата „Игра“ (класация, покупки, колекционери,
// куестове, trivia) вместо сурови Discord ID (преглед 10.10.2026). Живо от
// бота, нищо не се пази. Скоупът е `requireServerAdmin` + guildId от ПЪТЯ;
// ботът връща само членове на същия guild. Само снежинки, без дубли, до 100.
// Без бота таблото пак работи — празен отговор, UI-ят показва кратко ID.
router.get("/:serverId/member-names", requireServerAdmin, async (req, res) => {
  const out = await fetchMemberNames(req.params.serverId, String(req.query.ids || "").split(","));
  res.json(out.unavailable ? { members: {}, unavailable: true } : { members: out.members });
});

// ─── GET /api/servers/:serverId/directory ─────────────────────────────────────
// Каналите, категориите И ролите на сървъра — за да може таблото да ги ПРЕДЛОЖИ
// вместо да иска снежинка, изписана на ръка (при ролите: СПИСЪК от снежинки,
// разделени със запетаи).
//
// `requireServerAdmin` е гардът срещу междуклиентско надничане: guildId идва от
// пътя, но middleware-ът вече е доказал, че този потребител е админ на ТОЗИ
// сървър. Ботът не проверява повторно — затова маршрутът НЕ приема guildId от
// тялото и не прокарва нищо друго нататък.
router.get("/:serverId/directory", requireServerAdmin, async (req, res, next) => {
  const BOT_API_URL = process.env.BOT_API_URL || "http://bot:3001";
  try {
    const { data } = await axios.get(
      `${BOT_API_URL}/internal/guild/${req.params.serverId}/directory`,
      { headers: { "x-bot-secret": process.env.API_SECRET }, timeout: 8000 },
    );
    res.json(data);
  } catch (err) {
    // Падне ли ботът, таблото трябва да ПРОДЪЛЖИ да работи с ръчно въведен ID —
    // затова 503 с ясен маркер, а не 500. Клиентът показва текстово поле.
    const status = err?.response?.status === 404 ? 404 : 503;
    res.status(status).json({
      ok: false,
      error: status === 404
        ? "Ботът не е в този сървър."
        : "Ботът е недостъпен — въведи ID ръчно.",
    });
  }
});

export default router;
