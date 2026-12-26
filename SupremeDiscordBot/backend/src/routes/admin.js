// backend/src/routes/admin.js
import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { openAuditMetadata } from "../lib/auditLog.js";
import { guildIconUrl } from "../lib/discordCdn.js";
import { planConfig, effectivePremiumWhere, grantActive, accessEndPatch } from "../lib/premium.js";
import { adminChannelsSchema } from "../lib/serverSettingsSchema.js";
import { requireAuth, loadUser, requireSuperUser, requireMainOwner } from "../middleware/auth.js";
import { requireMfa, requireFreshMfa } from "../middleware/mfa.js";
import { adminIpAllowlist } from "../middleware/adminIpAllowlist.js";

// Активен ПЛАТЕН собствен абонамент (Stripe или Discord). Ръчните админски
// действия не бива да го презаписват: клиентът продължава да плаща, а
// planSource="manual" го изважда от MRR и разкачва Stripe синхрона.
//
// Логиката живееше САМО в /plan. Близнакът /premium я нямаше — класически
// „поправено на единия близнак". (Кодаджията, 07.08.2026)
// Безплатният грант (3.18.0) не е платен абонамент и не блокира ръчната смяна.
function activePaidSubscription(server) {
  const LIVE = ["active", "trialing", "past_due"];
  const own =
    (server.planSource === "stripe" && LIVE.includes(server.stripeStatus)) ||
    server.planSource === "discord";
  return own ? server.planSource : null;
}

// Е3 (3.18.0): ръчните планове са само тези три — непознат план е 400, не
// тихо сваляне до premium.
const MANUAL_PLANS = Object.freeze(["free", "premium", "whitelabel"]);

const router = Router();

// Одитни записи, които „Purge Old“ НИКОГА не трие: всичко, което staff прави
// през конзолата, промени в достъпа и заявки по GDPR. Списъкът пазеше 7 вида,
// а UI обещаваше „always preserved“ — трийха се ръчни смени на план, DSR,
// нулиране на MFA и дори предишните purge записи (одит 26.09.2026).
export const PRESERVED_AUDIT_ACTIONS = Object.freeze([
  "USER_BLACKLISTED", "USER_UNBLACKLISTED", "USER_DELETED", "USER_ROLE_CHANGED", "USER_SESSIONS_REVOKED", "USER_NOTE_UPDATED", "USERS_EXPORTED",
  "SERVER_DELETED", "SERVER_RESET", "SERVER_EDITED_ADMIN", "ADMIN_BROADCAST",
  "PREMIUM_GRANTED_MANUAL", "PREMIUM_REVOKED_MANUAL", "PLAN_CHANGED_MANUAL", "PAYMENT_LOG_DELETED",
  "ENTITLEMENT_RECONCILE_MANUAL", "WHITELABEL_RECONCILE_MANUAL",
  "WHITELABEL_PAUSE_BY_ADMIN", "WHITELABEL_RESUME_BY_ADMIN", "WHITELABEL_RESTART_BY_ADMIN", "WHITELABEL_BRANDING_BY_ADMIN", "WHITELABEL_TOKEN_REMOVED_BY_ADMIN",
  "MFA_RESET_BY_ADMIN", "MFA_DISABLED", "SECURITY_UNBLOCK", "API_KEY_REVOKED_ADMIN",
  "DSR_ERASED", "GDPR_ACCOUNT_DELETED", "GDPR_DATA_EXPORT", "GDPR_CONSENT_WITHDRAWN",
  "GAME_SEASON_CREATED", "GAME_SEASON_UPDATED", "GAME_SEASON_DELETED", "GAME_RESET_BY_ADMIN",
  "GAME_MEMBER_ADJUSTED", "GAME_COMPANION_GRANTED", "GAME_COMPANION_REVOKED", "TICKET_DELETED_BY_ADMIN",
  "PANEL_DELETED_BY_ADMIN", "FORM_DELETED_BY_ADMIN",
  "SUPPORT_INVITE_CHANGED",
  "AUDIT_LOG_PURGE",
]);

// ?page=0 / ?page=abc давали отрицателен или NaN skip → 500, а limit нямаше
// таван (одит 26.09.2026). Едно нормализиране за всички списъци.
function paging(query, { def = 50, max = 100 } = {}) {
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  const limit = Math.min(max, Math.max(1, Math.floor(Number(query.limit)) || def));
  return { page, limit, skip: (page - 1) * limit };
}

// Какво от потребителя излиза в админ конзолата. НИКОГА mfaSecret,
// mfaBackupCodes, mfaLastUsedStep или имейл: детайлът и отговорите на
// role/blacklist връщаха целия ред (include / res.json(updated)), тоест
// шифрованата TOTP тайна и хешовете на резервните кодове стигаха до браузъра на
// всеки SUPER_USER (одит 26.09.2026).
export const ADMIN_USER_FIELDS = Object.freeze({
  id: true, username: true, discriminator: true, avatar: true, globalRole: true, language: true,
  isBlacklisted: true, blacklistReason: true, blacklistedAt: true, blacklistedUntil: true, adminNote: true,
  mfaEnabledAt: true, createdAt: true, updatedAt: true,
});

// v3.4 — админ конзолата иска записан + потвърден втори фактор (TOTP) за всяка
// staff роля; разрушителните маршрути по-долу искат и СВЕЖО потвърждение
// (step-up ≤10 min) — виж middleware/mfa.js.
router.use(requireAuth, loadUser, adminIpAllowlist, requireSuperUser, requireMfa);
const stepUp = requireFreshMfa();

// Р3.4 + K2 (16.12.2026): при ръчно отнемане само платеният избор (без срок или над 30) става 30;
// избран 7/14/30 остава — същото правило като syncServerPaidFlag и нощната метла.
function freeRetentionPatch(server) {
  const days = server.archiveRetentionDays;
  return days === null || days === undefined || days > 30 ? { archiveRetentionDays: 30 } : {};
}

// ─── GET /api/admin/analytics ─────────────────────────────────────────────────

router.get("/analytics", async (req, res, next) => {
  try {
    const [
      totalServers,
      premiumServers,
      totalTickets,
      totalUsers,
      openTickets,
      totalForms,
      totalApplications,
      totalPanels,
      recentTicketsRaw,
    ] = await Promise.all([
      prisma.server.count(),
      // ЕФЕКТИВНО premium: собствен план ИЛИ trial ИЛИ гратис ИЛИ активен
      // грант. Суровият `isPremium: true` изпускаше trial и покритите
      // сървъри → админ статистиката за платени под-отчиташе. (Одит 07.08.2026)
      prisma.server.count({ where: effectivePremiumWhere() }),
      prisma.ticket.count(),
      prisma.user.count(),
      prisma.ticket.count({ where: { status: "OPEN" } }),
      prisma.form.count(),
      prisma.application.count(),
      prisma.panel.count(),
      // Tickets per day for last 30 days
      // NOTE: column is "createdAt" (double-quoted camelCase), NOT created_at
      // ::int cast avoids BigInt serialization errors
      prisma.$queryRaw`
        SELECT DATE("createdAt") AS date, COUNT(*)::int AS count
        FROM tickets
        WHERE "createdAt" >= NOW() - INTERVAL '30 days'
        GROUP BY DATE("createdAt")
        ORDER BY date ASC
      `,
    ]);

    // JS Date objects don't serialize to proper ISO in raw results reliably across Node.js versions
    const recentTickets = (recentTicketsRaw || []).map((r) => ({
      date: r.date instanceof Date ? r.date.toISOString().slice(0, 10) : String(r.date),
      count: Number(r.count) || 0,
    }));

    // MRR НЕ се връща тук — единственият източник на приходни числа е
    // GET /api/admin/revenue (виж секция REVENUE по-долу). Две „MRR“ числа на
    // две места = гарантирано разминаване.
    res.json({
      totalServers,
      premiumServers,
      baseServers: totalServers - premiumServers,
      premiumPercentage: totalServers > 0 ? Number(((premiumServers / totalServers) * 100).toFixed(1)) : 0,
      totalTickets,
      openTickets,
      totalUsers,
      totalForms,
      totalApplications,
      totalPanels,
      recentTickets,
    });
  } catch (err) {
    console.error("[analytics] error:", err);
    next(err);
  }
});

// ─── GET /api/admin/users ─────────────────────────────────────────────────────

router.get("/users", async (req, res, next) => {
  // Таван на limit: без него `?limit=1000000` изтегля цялата таблица в паметта.
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const { query, role } = req.query;
  // v51: ?blacklisted=true — само потребителите в черния списък (вкл. изтекли
  // срокове, за да се виждат и чистят).
  const onlyBlacklisted = req.query.blacklisted === "true";

  try {
    const where = {
      ...(query && {
        OR: [
          { username: { contains: query, mode: "insensitive" } },
          { id: { contains: query } },
        ],
      }),
      ...(role && { globalRole: role }),
      ...(onlyBlacklisted && { isBlacklisted: true }),
    };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        // Изричен select: досега `include` връщаше ЦЕЛИЯ ред, тоест имейлите на
        // всички потребители влизаха в отговора, без някой да ги е поискал.
        // Минимизация на данните — админският списък има нужда от профил и
        // броячи, не от контактите.
        select: {
          id: true, username: true, discriminator: true, avatar: true,
          globalRole: true, isBlacklisted: true, blacklistReason: true, blacklistedAt: true, blacklistedUntil: true,
          language: true, createdAt: true,
          _count: { select: { tickets: true, applications: true, serverMembers: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.user.count({ where }),
    ]);

    res.json({ users, total });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/admin/users/:userId ─────────────────────────────────────────────

router.get("/users/:userId", async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.params.userId },
      select: {
        ...ADMIN_USER_FIELDS,
        serverMembers: {
          include: { server: { select: { id: true, name: true, isPremium: true } } },
        },
        tickets: { take: 5, orderBy: { createdAt: "desc" }, select: { id: true, serverId: true, number: true, status: true, createdAt: true, closedAt: true } },
        sessions: { select: { createdAt: true, expiresAt: true }, take: 5 },
      },
    });

    if (!user) return res.status(404).json({ error: "User not found" });

    // Get stripe payments for servers this user owns
    const ownedServerIds = user.serverMembers
      .filter((m) => m.serverRole === "ADMIN")
      .map((m) => m.serverId);

    const payments = await prisma.paymentLog.findMany({
      where: { serverId: { in: ownedServerIds } },
      orderBy: { createdAt: "desc" },
      take: 20,
    });

    res.json({ ...user, payments });
  } catch (err) {
    next(err);
  }
});

// ─── PATCH /api/admin/users/:userId/role ──────────────────────────────────────

router.patch("/users/:userId/role", requireMainOwner, stepUp, async (req, res, next) => {
  const { role } = req.body;
  const validRoles = ["SUPER_USER", "SUPPORT_STAFF", "USER"];

  if (!validRoles.includes(role)) {
    return res.status(400).json({ error: `role must be one of: ${validRoles.join(", ")}` });
  }

  if (req.query.confirm !== "true") {
    return res.status(400).json({
      error: "Destructive action requires confirmation",
      hint: "Add ?confirm=true to confirm",
      action: "role_change",
      newRole: role,
      targetId: req.params.userId,
    });
  }

  try {
    const target = await prisma.user.findUnique({ where: { id: req.params.userId } });
    if (!target) return res.status(404).json({ error: "User not found" });

    // Cannot modify Main Owner
    if (target.globalRole === "MAIN_OWNER") {
      return res.status(403).json({ error: "Cannot modify the Main Owner" });
    }

    const updated = await prisma.user.update({
      where: { id: req.params.userId },
      data: { globalRole: role },
      select: ADMIN_USER_FIELDS,
    });

    await prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "USER_ROLE_CHANGED",
        targetId: req.params.userId,
        metadata: { oldRole: target.globalRole, newRole: role },
      },
    });

        // v3.4 — staff роля без записан втори фактор: собственикът научава веднага
    // (човекът няма достъп до конзолата, докато не запише TOTP, но това е
    // сигнал за онбординг и за одит).
    if (["MAIN_OWNER", "SUPER_USER", "SUPPORT_STAFF"].includes(role)) {
      Promise.resolve().then(async () => {
        const u = await prisma.user.findUnique({ where: { id: req.params.userId }, select: { username: true, mfaEnabledAt: true } });
        if (u && !u.mfaEnabledAt) {
          const { alertOwner, ALERT_KINDS } = await import("../lib/securityAlerts.js");
          await alertOwner(ALERT_KINDS.STAFF_WITHOUT_MFA, "Staff role granted to an account without a second factor",
            `${u.username} (${req.params.userId}) is now ${role} and has NOT enrolled TOTP. The admin console stays closed to them until they do (Account security page).`);
        }
      }).catch(() => {});
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// ─── PATCH /api/admin/users/:userId/blacklist ─────────────────────────────────

router.patch("/users/:userId/blacklist", requireMainOwner, stepUp, async (req, res, next) => {
  // v51: причина и срок. `until` = ISO дата в бъдещето или null (безсрочно).
  const body = z.object({
    blacklisted: z.boolean(),
    reason: z.string().trim().max(500).optional().nullable(),
    until: z.string().datetime({ offset: true }).optional().nullable(),
  }).safeParse(req.body || {});
  if (!body.success) return res.status(400).json({ error: "blacklisted (boolean), optional reason (≤500) and until (ISO date) are expected" });
  const { blacklisted, reason = null, until = null } = body.data;
  if (blacklisted && until && new Date(until) <= new Date()) {
    return res.status(400).json({ error: "until must be in the future", code: "UNTIL_IN_PAST" });
  }

  if (req.query.confirm !== "true") {
    return res.status(400).json({
      error: "Destructive action requires confirmation",
      hint: "Add ?confirm=true to confirm",
      action: blacklisted ? "blacklist" : "unblacklist",
      targetId: req.params.userId,
    });
  }

  try {
    const target = await prisma.user.findUnique({ where: { id: req.params.userId }, select: { id: true, globalRole: true } });
    if (!target) return res.status(404).json({ error: "User not found" });

    if (target.globalRole === "MAIN_OWNER") {
      return res.status(403).json({ error: "Cannot blacklist the Main Owner" });
    }
    if (target.id === req.user.id) {
      return res.status(400).json({ error: "You cannot blacklist yourself", code: "SELF" });
    }

    const updated = await prisma.user.update({
      where: { id: req.params.userId },
      data: blacklisted
        ? { isBlacklisted: true, blacklistReason: reason || null, blacklistedUntil: until ? new Date(until) : null, blacklistedAt: new Date() }
        : { isBlacklisted: false, blacklistReason: null, blacklistedUntil: null, blacklistedAt: null },
      select: ADMIN_USER_FIELDS,
    });

    // Живите сесии падат веднага — иначе вече влезлият потребител продължава
    // до изтичане на бисквитката (loadUser го спира при СЛЕДВАЩАТА заявка, но
    // сесията остава в таблицата и се брои като активна).
    const sessionsRevoked = blacklisted
      ? Number(await prisma.$executeRaw`DELETE FROM express_sessions WHERE sess->>'userId' = ${target.id}`.catch(() => 0)) || 0
      : 0;

    await prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: blacklisted ? "USER_BLACKLISTED" : "USER_UNBLACKLISTED",
        targetId: req.params.userId,
        // Самата причина е лични данни и живее в User, докато блокирането важи; одитът се пази 2 години (Д18.3).
        metadata: blacklisted ? { hasReason: Boolean(reason), until: until || null, sessionsRevoked } : {},
      },
    });

    res.json({ ...updated, sessionsRevoked });
  } catch (err) {
    next(err);
  }
});

// Админският изглед на сървър: без тайни, с адрес за иконката.
// Едно определение — ползва се от списъка, детайла и трите PATCH маршрута (К3.1).
// grantRef е Stripe абонаментът на бившата агенция — следата му е в одита (Д5).
function adminServerView(server) {
  if (!server) return server;
  const {
    customBotToken: _token,
    stripeCustomerId: _cus,
    stripeSubscriptionId: _sub,
    grantRef: _ref,
    ...safe
  } = server;
  safe.icon = guildIconUrl(safe.id, safe.icon);
  return safe;
}

// ─── GET /api/admin/servers ───────────────────────────────────────────────────

router.get("/servers", async (req, res, next) => {
  const { premium } = req.query;
  const { page, limit, skip } = paging(req.query);
  // Търсене по име или id — над 100 сървъра по-старите не можеха да се
  // намерят и управляват от конзолата (одит 26.09.2026).
  const q = String(req.query.query || "").trim().slice(0, 100);

  try {
    const where = {
      ...(premium !== undefined && { isPremium: premium === "true" }),
      ...(q && { OR: [{ name: { contains: q, mode: "insensitive" } }, { id: { contains: q } }] }),
    };

    const [servers, total] = await Promise.all([
      prisma.server.findMany({
        where,
        include: { _count: { select: { tickets: true, panels: true, forms: true, members: true } } },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.server.count({ where }),
    ]);

    // Списъкът връщаше ЦЕЛИЯ запис — включително `customBotToken` (криптиран, но
    // пак таен) и Stripe идентификаторите. Детайлният маршрут по-долу ги маха, а
    // списъкът не: същият клас „едно правило, две определения". И `icon` излиза
    // като АДРЕС, за да не строи всеки клиент URL сам. (07.08.2026)
    res.json({ servers: servers.map(adminServerView), total, page, limit });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/admin/payments ──────────────────────────────────────────────────

router.get("/payments", async (req, res, next) => {
  const { status } = req.query;
  const { page, limit, skip } = paging(req.query);

  try {
    const where = { ...(status && { status }) };

    const [payments, total, collectedThisMonth] = await Promise.all([
      prisma.paymentLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.paymentLog.count({ where }),
      cashCollectedThisMonth(),
    ]);

    // `collectedThisMonth` е КАСА (реално платени фактури този календарен месец),
    // НЕ MRR. Преди се връщаше под името `mrr` — грешно: сумата подскача при
    // годишни фактури и се нулира на 1-во число.
    res.json({ payments, total, collectedThisMonth, page, limit });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/admin/audit-logs ────────────────────────────────────────────────

router.get("/audit-logs", async (req, res, next) => {
  const { action, actorId } = req.query;
  const { page, limit, skip } = paging(req.query, { def: 100, max: 200 });

  try {
    const where = {
      ...(action && { action: { contains: action, mode: "insensitive" } }),
      ...(actorId && { actorId }),
    };

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: { actor: { select: { id: true, username: true, avatar: true } } },
        // actorTag is on the log itself (for SYSTEM entries where actor is null)
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.auditLog.count({ where }),
    ]);

    // TICKET_ESCALATED пази причината запечатана — таблото я получава отворена (стар открит ред → непроменен).
    res.json({ logs: logs.map((l) => ({ ...l, metadata: openAuditMetadata(l.action, l.metadata) })), total, page, limit });
  } catch (err) {
    next(err);
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// REVENUE — единственият източник на приходни числа
// ═══════════════════════════════════════════════════════════════════════════
// Старият `calculateMRR()` сумираше paymentLog за текущия календарен месец и
// го наричаше „MRR“. Това е грешно на четири нива и е премахнато:
//   1) КАСА ≠ RUN-RATE. Годишна фактура €99 влизаше в „MRR“-а на месеца си
//      цялата (трябва €8.25/мес), а следващите 11 месеца — €0.
//   2) Нулира се на 1-во число — на 1-ви „MRR“ винаги е ~0.
//   3) Смяташе се в „долари“ при тарифи в EUR (виж docs/PRICING.md).
// Сега MRR се извежда от състоянието на абонаментите на сървърите, както го
// прави и самият Stripe Billing.

/**
 * Каталожни цени в EUR с ВКЛЮЧЕН ДДС (tax_behavior=inclusive — виж
 * scripts/stripe-setup.sh и docs/PRICING.md). Това са КАТАЛОЖНИ цени, не
 * реално фактурирани суми: купон, proration или различна ДДС ставка по OSS
 * правят реалната фактура различна. За точни фактурирани суми — Stripe
 * Dashboard / paymentLog.
 */
export const PLAN_PRICES_EUR = {
  premium:    { month: 4.99,  year: 49 },
  whitelabel: { month: 9.99,  year: 99 },
};
// Ценова промяна 2026-08: grandfather-нати абонати остават на старите (по-
// високи) цени в Stripe — за тях каталожният MRR по-долу е ЗАНИЖЕН. Точните
// суми са в Stripe Dashboard; това тук е run-rate приблизител по каталог.

/**
 * ДДС ставка за нето-приблизителя. BG стандартна ставка 20%.
 * ВНИМАНИЕ: при OSS ДДС се дължи по ставката на държавата на потребителя, тоест
 * нетото е ПРИБЛИЗИТЕЛНО. Точното разделяне нето/ДДС е в Stripe Tax отчета.
 */
export const VAT_RATE = 0.2;

const round2 = (n) => Math.round(n * 100) / 100;

/** Месечна стойност на един абонамент: месечен = пълна цена, годишен = /12. */
function monthlyValue(plan, interval) {
  const price = PLAN_PRICES_EUR[plan];
  if (!price) return 0;
  return interval === "year" ? price.year / 12 : price.month;
}

/**
 * Нормализира плана на един сървър. Огледало на getServerTier() (lib/premium.js):
 * заварените редове без `plan`, но с isPremium=true, са grandfather-нати към
 * white-label. Сървър само с безплатен грант (3.18.0) не стига дотук — той е в
 * кофата `excluded.transition` (виж calculateMrr).
 */
function normalizeServerPlan(s) {
  if (s.plan && s.plan !== "free") return { plan: s.plan, grandfathered: false };
  if (s.isPremium) return { plan: "whitelabel", grandfathered: true };
  return { plan: null, grandfathered: false };
}

/**
 * ЧИСТА функция (без DB) — цялата приходна аритметика на едно място, за да е
 * тестваема. Вход: вече извлечените редове; изход: числата за таблото.
 *
 * МЕТОДИКА
 * - MRR = Σ месечна стойност на абонаментите, които РЕАЛНО се таксуват сега:
 *   stripeStatus === "active". Годишните влизат като цена/12.
 * - `trialing` НЕ е приход (пробен период може да свърши без платежен метод) —
 *   брои се отделно като „потенциален“ MRR.
 * - `planSource === "manual"` (подарени) НЕ е приход — отделен ред „gifted“ с
 *   каталожна стойност, за да се вижда колко подаряваме.
 * - `planSource === "discord"` (Discord Premium Apps — ЕДИНСТВЕНИЯТ канал за
 *   продажба от v3.3) е приход, но парите не минават през нас: Discord е
 *   препродавач — начислява/внася ДДС и удържа своя дял (85/15 до $1M годишно,
 *   после 70/30; Monetization Terms, сверено 12.09.2026). Затова е ОТДЕЛЕН
 *   блок `discord`: каталожна (списъчна) стойност с ДДС + ОЦЕНКА на нетото
 *   (÷1.20 ДДС × 0.85). Реалната сума е в Developer Portal → Payouts; локалната
 *   цена в Discord може да се различава от каталожната. `totalMrrGross` събира
 *   Stripe MRR + Discord списъчен MRR, за да не изглежда бизнесът „нула“.
 * - `past_due` НЕ се брои в MRR (плащането е пропаднало; dunning тече) —
 *   показва се като „приход в риск“.
 * - Churn 30d = отпаднали (stripeStatus="canceled" с updatedAt в прозореца) /
 *   (активни сега + отпаднали в прозореца) ≈ активни в началото на прозореца.
 *   ПРИБЛИЖЕНИЕ: `updatedAt` е „последна промяна“, не „момент на отказ“ — всяка
 *   по-късна промяна по реда го мести в/извън прозореца; изтритите сървъри
 *   изобщо не се броят. За точен churn — Stripe Billing отчетите.
 */
// Делът на разработчика при Discord Premium Apps: 85% до $1M нетен приход за
// календарна година, после 70% (Discord Monetization Terms, сверено 12.09.2026).
// Държим по-консервативния праг като константа — при надхвърляне на $1M смени
// на 0.70 (и празнувай).
export const DISCORD_DEVELOPER_SHARE = 0.85;

// - Безплатният грант (3.18.0) НЕ е приход: отделна кофа
//   `excluded.transition` (брой + каталожна стойност по месечната цена на гранта).
//   Сървър с грант И собствен абонамент (план, жив Stripe или Discord) се брои
//   по собствения абонамент, не в `transition`.
export function calculateMrr({ servers = [], now = new Date(), churnWindowDays = 30 } = {}) {
  const cutoff = new Date(now.getTime() - churnWindowDays * 24 * 60 * 60 * 1000);

  const tiers = new Map();
  const tierRow = (plan) => {
    if (!tiers.has(plan)) {
      tiers.set(plan, {
        plan,
        label: planConfig(plan).label,
        count: 0, mrr: 0,
        monthlyCount: 0, monthlyMrr: 0,
        yearlyCount: 0, yearlyMrr: 0,
      });
    }
    return tiers.get(plan);
  };

  const excluded = {
    trialing: { count: 0, potentialMrr: 0 },
    gifted:   { count: 0, listValue: 0 },
    discord:  { count: 0, listValue: 0 },
    pastDue:  { count: 0, atRiskMrr: 0 },
    transition: { count: 0, listValue: 0 },
    other:    { count: 0 },
  };
  const diagnostics = { unknownInterval: 0, grandfathered: 0, unknownPlan: 0 };

  let mrr = 0;
  let paidServers = 0;
  let canceled30d = 0;

  /** Разпределя един сървърен абонамент в кофа. */
  function bucket({ plan, interval, planSource, stripeStatus }) {
    if (!PLAN_PRICES_EUR[plan]) { diagnostics.unknownPlan++; return; }
    const value = monthlyValue(plan, interval);

    if (planSource === "manual") { excluded.gifted.count++; excluded.gifted.listValue += value; return; }
    if (planSource === "discord") { excluded.discord.count++; excluded.discord.listValue += value; return; }
    if (stripeStatus === "trialing") { excluded.trialing.count++; excluded.trialing.potentialMrr += value; return; }
    if (stripeStatus === "past_due") { excluded.pastDue.count++; excluded.pastDue.atRiskMrr += value; return; }
    if (stripeStatus !== "active") { excluded.other.count++; return; }

    // Липсващ billingInterval при активен абонамент е ДУПКА В ДАННИТЕ: броим го
    // като месечен (документираният default), но го отчитаме — ако е реално
    // годишен, MRR е завишен с ~21% за този ред.
    if (!interval) diagnostics.unknownInterval++;

    const row = tierRow(plan);
    row.count++;
    row.mrr += value;
    if (interval === "year") { row.yearlyCount++; row.yearlyMrr += value; }
    else { row.monthlyCount++; row.monthlyMrr += value; }
    mrr += value;
    paidServers++;
  }

  for (const s of servers) {
    if (s.stripeStatus === "canceled" && s.updatedAt && new Date(s.updatedAt) >= cutoff) canceled30d++;
    // Грантът сам по себе си вдига isPremium=true — без тази проверка сървърът
    // би минал за заварен white-label абонат.
    const ownPlan = !!s.plan && s.plan !== "free";
    if (grantActive(s, now) && !ownPlan && !activePaidSubscription(s)) {
      excluded.transition.count++;
      excluded.transition.listValue += monthlyValue(s.grantPlan, "month");
      continue;
    }
    const { plan, grandfathered } = normalizeServerPlan(s);
    if (!plan) continue;
    if (grandfathered) diagnostics.grandfathered++;
    // Ръчният grant се разпознава по planSource="manual" ИЛИ по заварения
    // маркер stripeStatus="manual" (виж PATCH /servers/:id/premium) — иначе
    // подаръкът би могъл да мине за платен абонамент.
    const isGift = s.planSource === "manual" || s.stripeStatus === "manual";
    bucket({
      plan,
      interval: s.billingInterval,
      planSource: isGift ? "manual" : s.planSource,
      stripeStatus: s.stripeStatus,
    });
  }

  const paidSubscriptions = paidServers;
  const activeNow = paidSubscriptions;
  const churnBase = activeNow + canceled30d;

  const byTier = [...tiers.values()]
    .sort((a, b) => planConfig(b.plan).rank - planConfig(a.plan).rank)
    .map((t) => ({
      ...t,
      mrr: round2(t.mrr),
      monthlyMrr: round2(t.monthlyMrr),
      yearlyMrr: round2(t.yearlyMrr),
    }));

  const monthlyCount = byTier.reduce((n, t) => n + t.monthlyCount, 0);
  const yearlyCount = byTier.reduce((n, t) => n + t.yearlyCount, 0);

  // Discord Premium Apps (v3.3): списъчна стойност с ДДС → нето след ДДС и
  // дела на Discord. Оценка, не касова истина (тя е в Developer Portal).
  const discordList = excluded.discord.listValue;
  const discordNet = (discordList / (1 + VAT_RATE)) * DISCORD_DEVELOPER_SHARE;

  return {
    currency: "EUR",
    vatRate: VAT_RATE,
    // Бруто = с ДДС (цените са inclusive). Нето ≈ бруто / 1.20 (BG 20%).
    mrrGross: round2(mrr),
    mrrNet: round2(mrr / (1 + VAT_RATE)),
    arrGross: round2(mrr * 12),
    arrNet: round2((mrr * 12) / (1 + VAT_RATE)),
    paidSubscriptions,
    paidServers,
    // ARPU на ПЛАТЕН АБОНАМЕНТ (по Stripe), без Discord, гранта и подаръците.
    arpuGross: paidSubscriptions ? round2(mrr / paidSubscriptions) : 0,
    arpuNet: paidSubscriptions ? round2(mrr / (1 + VAT_RATE) / paidSubscriptions) : 0,
    byTier,
    interval: {
      monthlyCount,
      yearlyCount,
      monthlyMrr: round2(byTier.reduce((n, t) => n + t.monthlyMrr, 0)),
      yearlyMrr: round2(byTier.reduce((n, t) => n + t.yearlyMrr, 0)),
    },
    discord: {
      count: excluded.discord.count,
      listMrrGross: round2(discordList),
      netEstimate: round2(discordNet),
      developerShare: DISCORD_DEVELOPER_SHARE,
    },
    totalMrrGross: round2(mrr + discordList),
    totalSubscriptions: paidSubscriptions + excluded.discord.count,
    excluded: {
      trialing: { count: excluded.trialing.count, potentialMrr: round2(excluded.trialing.potentialMrr) },
      gifted:   { count: excluded.gifted.count,   listValue: round2(excluded.gifted.listValue) },
      discord:  { count: excluded.discord.count,  listValue: round2(excluded.discord.listValue) },
      pastDue:  { count: excluded.pastDue.count,  atRiskMrr: round2(excluded.pastDue.atRiskMrr) },
      transition: { count: excluded.transition.count, listValue: round2(excluded.transition.listValue) },
      other:    { count: excluded.other.count },
    },
    churn: {
      windowDays: churnWindowDays,
      canceled: canceled30d,
      activeNow,
      rate: churnBase ? round2((canceled30d / churnBase) * 100) : 0,
    },
    diagnostics,
  };
}

/** КАСА за текущия календарен месец (реално платени фактури), в EUR. НЕ е MRR. */
async function cashCollectedThisMonth() {
  const start = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const result = await prisma.paymentLog.aggregate({
    _sum: { amount: true },
    where: { status: "paid", createdAt: { gte: start } },
  });
  return round2((result._sum.amount || 0) / 100); // amount е в центове (EUR)
}

// ─── GET /api/admin/revenue ───────────────────────────────────────────────────
// Приходно табло за собственика. Числата се извеждат от състоянието на
// абонаментите, НЕ от клиентски вход и НЕ от касата на месеца.

router.get("/revenue", async (req, res, next) => {
  try {
    const now = new Date();
    const [servers, cash] = await Promise.all([
      // Изтегляме само редовете, релевантни за приход/фуния/churn — не целия
      // сървърен списък. Агрегацията е в паметта (десетки/стотици реда).
      prisma.server.findMany({
        where: {
          OR: [
            { plan: { not: "free" } },
            { isPremium: true },
            { stripeStatus: { in: ["canceled", "past_due", "unpaid", "trialing"] } },
            // Активен грант с изостанал isPremium (тих провал на синхрона) пак е в transition.
            { grantPlan: { not: null }, grantUntil: { gt: now } },
          ],
        },
        select: {
          plan: true, billingInterval: true, planSource: true, stripeStatus: true,
          isPremium: true, updatedAt: true, grantPlan: true, grantUntil: true,
        },
      }),
      cashCollectedThisMonth(),
    ]);

    const metrics = calculateMrr({ servers, now });
    res.json({ ...metrics, cashCollectedThisMonth: cash, generatedAt: now.toISOString() });
  } catch (err) {
    console.error("[revenue] error:", err);
    next(err);
  }
});

// ─── PATCH /api/admin/servers/:serverId/premium ──────────────────────────────
// Manually grant or revoke Premium on a server. Bypasses Stripe entirely.
// Used by Main Owner / Super User to give Premium as a gift, for partners,
// for partners, or for testing.
// When revoking, if the server had an active Stripe subscription, we DON'T
// cancel it — we just flip the flag. To cancel Stripe subscriptions, use the
// Stripe Dashboard directly.

router.patch("/servers/:serverId/premium", requireSuperUser, stepUp, async (req, res, next) => {
  const { enabled, reason } = req.body;

  if (typeof enabled !== "boolean") {
    return res.status(400).json({ error: "enabled must be true or false" });
  }
  // Tier за ръчното даване (default premium). getServerTier е plan-first — само
  // isPremium=true без plan би дал whitelabel през grandfather fallback-а.
  // Е3: изрично подаден непознат план е 400, не тихо premium.
  const requested = req.body?.plan;
  const paidManual = MANUAL_PLANS.filter((p) => p !== "free");
  if (enabled && requested != null && !paidManual.includes(requested)) {
    return res.status(400).json({ error: `plan must be one of: ${paidManual.join(", ")}` });
  }
  const plan = requested ?? "premium";

  try {
    const server = await prisma.server.findUnique({ where: { id: req.params.serverId } });
    if (!server) return res.status(404).json({ error: "Server not found" });
    // В6: отнемането е по-силно от подаръка — чисти и безплатния грант. Само ако
    // има грант (grantPlan), за да не се трие историята `grantUntil` на изтекъл.
    const clearGrant = !enabled && server.grantPlan != null;

    // Същият гейт като в близнака /plan — липсваше тук.
    const paidSrc = activePaidSubscription(server);
    if (enabled && paidSrc) {
      return res.status(409).json({
        error: `Server is covered by an active ${paidSrc} subscription. Cancel it in ${paidSrc === "stripe" ? "the Stripe Dashboard" : "Discord"} first.`,
        code: "ACTIVE_PAID_SUBSCRIPTION",
      });
    }

    const updated = await prisma.server.update({
      where: { id: req.params.serverId },
      data: {
        isPremium: enabled,
        ...(enabled && {
          plan,
          planSource: "manual",
          premiumSince: server.premiumSince || new Date(),
          stripeStatus: server.stripeStatus || "manual",
          // Срокът за транскриптите не се пипа (K2, 16.12.2026) — изборът на оператора.
          // Нов ръчен план замества стар гратис — иначе higherPlan(plan, gracePlan)
          // би вдигнал ефективния tier над зададения. (Одит 07.08.2026)
          accessUntil: null,
          gracePlan: null,
        }),
        // Revoke: getServerTier е plan-first — само isPremium=false НЕ отнема
        // достъпа; plan трябва да падне на free (както при всички webhook
        // revoker-и), иначе „revoked“ сървърът запазва пълния tier.
        ...(!enabled && {
          plan: "free",
          planSource: null,
          billingInterval: null,
          ...freeRetentionPatch(server),
          // Заварен (sunset) пробен период също пада — ръчният revoke е
          // окончателен; без това getServerTier би върнал Premium от trialEndsAt.
          trialEndsAt: null,
          pastDueSince: null,
          // И гратисът пада: ръчният revoke е окончателен, не оставя достъп до
          // край на период. Без това „revoked“ сървър пазеше gracePlan tier.
          accessUntil: null,
          gracePlan: null,
          // Достъпът свършва сега, правото да изнесе данните си — не (3.19.0, Д13).
          ...accessEndPatch(server),
        }),
        ...(clearGrant && { grantPlan: null, grantUntil: null, grantReason: null, grantRef: null }),
      },
    });

    await prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        serverId: req.params.serverId,
        action: enabled ? "PREMIUM_GRANTED_MANUAL" : "PREMIUM_REVOKED_MANUAL",
        targetId: req.params.serverId,
        metadata: {
          reason: reason || null,
          // grantRef (бившият Stripe абонамент на агенцията) изчезва от реда —
          // одитът е единствената следа за спор или refund (Д5).
          ...(clearGrant && {
            grantCleared: true,
            clearedGrant: {
              plan: server.grantPlan,
              until: server.grantUntil ? new Date(server.grantUntil).toISOString() : null,
              reason: server.grantReason ?? null,
              ref: server.grantRef ?? null,
            },
          }),
        },
      },
    });

    // Log as a paymentLog entry marked manual for the financial ledger
    if (enabled) {
      await prisma.paymentLog.create({
        data: {
          serverId: req.params.serverId,
          amount: 0,
          currency: "usd",
          status: "manual_grant",
          description: `Manually granted by an admin${reason ? ` — ${reason}` : ""}`,
        },
      });
    }

    res.json(adminServerView(updated));
  } catch (err) {
    next(err);
  }
});

// ─── PATCH /api/admin/servers/:serverId/plan ──────────────────────────────────
// Ръчна смяна на ЦЕЛИЯ tier (free | premium | whitelabel). Надгражда /premium:
// позволява и сваляне до free. planSource="manual" → изключен от MRR (виж /revenue).
// Активен Stripe/Discord абонамент НЕ се отменя оттук — само Stripe Dashboard.
// Безплатният грант (3.18.0) не се пипа оттук (В6) — отнема го само /premium.

router.patch("/servers/:serverId/plan", requireSuperUser, stepUp, async (req, res, next) => {
  const { plan, reason } = req.body;
  if (!MANUAL_PLANS.includes(plan)) {
    return res.status(400).json({ error: `plan must be one of: ${MANUAL_PLANS.join(", ")}` });
  }

  try {
    const server = await prisma.server.findUnique({ where: { id: req.params.serverId } });
    if (!server) return res.status(404).json({ error: "Server not found" });

    // Предпазител: не пипаме тихо платен абонамент — админът първо да го
    // отмени в Stripe/Discord, иначе клиентът плаща за tier, който сме сменили.
    // ВАЖНО: гейтваме БЕЗ `plan !== server.plan` — иначе задаване на СЪЩИЯ plan
    // пропуска гейта, но по-долу пише planSource="manual" върху платения абонат
    // → изключва го от MRR и разкача Stripe синхрона (находка на Разбивача).
    const src = activePaidSubscription(server);
    if (src) {
      return res.status(409).json({
        error: `Server is covered by an active ${src} subscription. Cancel it in ${src === "stripe" ? "the Stripe Dashboard" : "Discord"} first, then set the manual plan.`,
        code: "ACTIVE_PAID_SUBSCRIPTION",
      });
    }

    let updated;

    if (plan === "premium" || plan === "whitelabel") {
      updated = await prisma.server.update({
        where: { id: server.id },
        data: {
          plan,
          planSource: "manual",
          isPremium: true,
          premiumSince: server.premiumSince || new Date(),
          stripeStatus: server.stripeStatus || "manual",
          // Нов ръчен план замества стар гратис (over-grant guard).
          accessUntil: null,
          gracePlan: null,
        },
      });
    } else {
      // plan === "free" → пълен revoke на собствения план (plan-first: само
      // isPremium=false не стига). Активният грант остава (В6) и пази isPremium и
      // срока за транскриптите (В3) — иначе метлата би анонимизирала тикетите му.
      const granted = grantActive(server);
      updated = await prisma.server.update({
        where: { id: server.id },
        data: {
          plan: "free",
          planSource: null,
          isPremium: granted,
          billingInterval: null,
          ...(granted ? {} : freeRetentionPatch(server)),
          // Заварен (sunset) пробен период също пада — ръчният revoke е
          // окончателен; без това getServerTier би върнал Premium от trialEndsAt.
          trialEndsAt: null,
          pastDueSince: null,
          // И гратисът пада: ръчният revoke е окончателен.
          accessUntil: null,
          gracePlan: null,
          ...accessEndPatch(server), // 3.19.0, Д13
        },
      });
    }

    await prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        serverId: req.params.serverId,
        action: "PLAN_CHANGED_MANUAL",
        targetId: req.params.serverId,
        metadata: {
          from: server.plan,
          to: plan,
          reason: reason || null,
        },
      },
    });

    if (plan !== "free") {
      await prisma.paymentLog.create({
        data: {
          serverId: req.params.serverId,
          amount: 0,
          currency: "usd",
          status: "manual_grant",
          description: `Plan "${plan}" manually set by an admin${reason ? ` — ${reason}` : ""}`,
        },
      });
    }

    res.json(adminServerView(updated));
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/admin/servers/:serverId ─────────────────────────────────────────
// Full server detail with related counts — admin view of any server

router.get("/servers/:serverId", async (req, res, next) => {
  try {
    const server = await prisma.server.findUnique({
      where: { id: req.params.serverId },
      include: {
        _count: { select: { tickets: true, panels: true, forms: true, applications: true, members: true, paymentLogs: true } },
        paymentLogs: { orderBy: { createdAt: "desc" }, take: 20 },
      },
    });
    if (!server) return res.status(404).json({ error: "Server not found" });
    res.json(adminServerView(server));
  } catch (err) { next(err); }
});

// ─── PATCH /api/admin/servers/:serverId ───────────────────────────────────────
// Admin edit of server settings (log channels, retention, custom bot name/avatar)

router.patch("/servers/:serverId", stepUp, async (req, res, next) => {
  const {
    name, archiveRetentionDays,
    customBotName, customBotAvatar,
    roundRobinEnabled, roundRobinRoleId,
  } = req.body;

  // Записана тук невалидна стойност после спираше записа на собственика в таблото (3.22.1).
  const channels = adminChannelsSchema.safeParse({ logChannelId: req.body.logChannelId, archiveChannelId: req.body.archiveChannelId });
  if (!channels.success) return res.status(400).json({ error: "The channel must be a Discord channel ID (17 to 20 digits) or empty", code: "INVALID_CHANNEL" });
  const { logChannelId, archiveChannelId } = channels.data;

  // null = пази завинаги; иначе цели дни 1–3650. 0 правеше границата „сега“ и
  // нощната метла триеше ВСИЧКИ затворени транскрипти (одит 26.09.2026).
  if (archiveRetentionDays !== undefined && archiveRetentionDays !== null
      && !(Number.isInteger(archiveRetentionDays) && archiveRetentionDays >= 1 && archiveRetentionDays <= 3650)) {
    return res.status(400).json({ error: "archiveRetentionDays must be null (forever) or a whole number from 1 to 3650", code: "INVALID_RETENTION" });
  }

  try {
    const updated = await prisma.server.update({
      where: { id: req.params.serverId },
      data: {
        ...(name !== undefined && { name }),
        ...(logChannelId !== undefined && { logChannelId: logChannelId || null }),
        ...(archiveChannelId !== undefined && { archiveChannelId: archiveChannelId || null }),
        ...(archiveRetentionDays !== undefined && { archiveRetentionDays }),
        ...(customBotName !== undefined && { customBotName: customBotName || null }),
        ...(customBotAvatar !== undefined && { customBotAvatar: customBotAvatar || null }),
        ...(roundRobinEnabled !== undefined && { roundRobinEnabled: Boolean(roundRobinEnabled) }),
        ...(roundRobinRoleId !== undefined && { roundRobinRoleId: roundRobinRoleId || null }),
      },
    });

    await prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        serverId: req.params.serverId,
        action: "SERVER_EDITED_ADMIN",
        targetId: req.params.serverId,
        metadata: { fields: Object.keys(req.body) },
      },
    });

    // Същият изглед като GET — без тайни и с адрес на иконата (К3.1).
    res.json(adminServerView(updated));
  } catch (err) { next(err); }
});

// ─── DELETE /api/admin/servers/:serverId ──────────────────────────────────────
// Hard-delete a server from the platform DB (also cascades tickets, panels, forms, etc.
// due to Prisma onDelete: CASCADE). Requires ?confirm=true.
// The bot will still be in the Discord guild — use the bot to leave manually if needed.

router.delete("/servers/:serverId", requireMainOwner, stepUp, async (req, res, next) => {
  if (req.query.confirm !== "true") {
    return res.status(400).json({
      error: "Destructive action requires confirmation",
      hint: "Add ?confirm=true to confirm",
      action: "server_delete",
      targetId: req.params.serverId,
    });
  }

  try {
    const server = await prisma.server.findUnique({ where: { id: req.params.serverId } });
    if (!server) return res.status(404).json({ error: "Server not found" });

    // LR11 (3.18.0) — PaymentLog е onDelete: Cascade (schema.prisma, model PaymentLog):
    // триенето на сървъра би изтрило счетоводната следа (ЗСч; чл. 5(2) GDPR). Сървър с
    // платежна история не се трие. „Платежна“ = Stripe фактура ИЛИ ред, който не е ръчно
    // дарение (checkout редът е реално плащане без stripeInvoiceId).
    const paid = await prisma.paymentLog.findFirst({
      where: {
        serverId: req.params.serverId,
        OR: [{ stripeInvoiceId: { not: null } }, { status: { not: "manual_grant" } }],
      },
      select: { id: true },
    });
    if (paid) {
      return res.status(409).json({
        error: "Server has payment history and cannot be deleted",
        code: "PAYMENT_HISTORY_EXISTS",
      });
    }

    // Log BEFORE delete — cascade removes audit logs linked to the server
    await prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        serverId: null, // set to null so the log persists after cascade
        action: "SERVER_DELETED",
        targetId: req.params.serverId,
        metadata: {
          serverName: server.name,
          wasPremium: server.isPremium,
        },
      },
    });

    await prisma.server.delete({ where: { id: req.params.serverId } });

    res.json({ ok: true, deleted: req.params.serverId });
  } catch (err) { next(err); }
});

// ─── DELETE /api/admin/users/:userId ──────────────────────────────────────────
// Hard-delete a user account. Requires MAIN_OWNER + ?confirm=true.
// Tickets/applications created by this user are NOT deleted (onDelete: RESTRICT) —
// they remain anonymized with the old userId referenced.

router.delete("/users/:userId", requireMainOwner, stepUp, async (req, res, next) => {
  if (req.query.confirm !== "true") {
    return res.status(400).json({
      error: "Destructive action requires confirmation",
      hint: "Add ?confirm=true to confirm",
      action: "user_delete",
      targetId: req.params.userId,
    });
  }

  try {
    const user = await prisma.user.findUnique({ where: { id: req.params.userId } });
    if (!user) return res.status(404).json({ error: "User not found" });
    if (user.globalRole === "MAIN_OWNER") {
      return res.status(403).json({ error: "Cannot delete the Main Owner" });
    }

    // Check for created tickets/applications — if any, refuse (RESTRICT would fail anyway)
    const [ticketCount, appCount] = await Promise.all([
      prisma.ticket.count({ where: { creatorId: req.params.userId } }),
      prisma.application.count({ where: { userId: req.params.userId } }),
    ]);

    if (ticketCount > 0 || appCount > 0) {
      return res.status(400).json({
        error: "User has associated tickets/applications and cannot be deleted",
        hint: "Use blacklist instead — it's less destructive and preserves history",
        ticketCount,
        applicationCount: appCount,
      });
    }

    // Одитният запис се пише СЛЕД като всички откази са минали. Досега стоеше
    // ПРЕДИ проверката: отказано изтриване пак оставяше „USER_DELETED" в
    // дневника, тоест одитът твърдеше, че потребител е изтрит, а той съществува.
    // (Кодаджията, 07.08.2026)
    await prisma.auditLog.create({
      data: {
        // 3.18.1 (R3): без имена в одита — изтритият е в targetId, админът в actorId (само числата).
        actorId: req.user.id,
        action: "USER_DELETED",
        targetId: req.params.userId,
        metadata: { hadEmail: Boolean(user.email) },
      },
    });

    await prisma.user.delete({ where: { id: req.params.userId } });
    res.json({ ok: true, deleted: req.params.userId });
  } catch (err) { next(err); }
});

// ─── DELETE /api/admin/payments/:paymentId ────────────────────────────────────
// Remove an erroneous manual payment log entry. Stripe-logged entries should
// NOT be deleted — they're part of the financial audit trail.

router.delete("/payments/:paymentId", requireMainOwner, stepUp, async (req, res, next) => {
  if (req.query.confirm !== "true") {
    return res.status(400).json({
      error: "Destructive action requires confirmation",
      hint: "Add ?confirm=true to confirm",
    });
  }
  try {
    const p = await prisma.paymentLog.findUnique({ where: { id: req.params.paymentId } });
    if (!p) return res.status(404).json({ error: "Payment not found" });
    if (p.stripeInvoiceId) {
      return res.status(400).json({
        error: "Cannot delete Stripe-linked payment logs (financial audit trail)",
        hint: "Only manual grant entries may be removed",
      });
    }
    await prisma.paymentLog.delete({ where: { id: req.params.paymentId } });
    await prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "PAYMENT_LOG_DELETED",
        targetId: req.params.paymentId,
        metadata: { amount: p.amount, status: p.status },
      },
    });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ─── POST /api/admin/audit-logs/purge ─────────────────────────────────────────
// Bulk-purge audit logs older than N days. MAIN_OWNER only.

router.post("/audit-logs/purge", requireMainOwner, stepUp, async (req, res, next) => {
  const { olderThanDays } = req.body;
  if (!Number.isInteger(olderThanDays) || olderThanDays < 30) {
    return res.status(400).json({
      error: "olderThanDays must be an integer >= 30",
      hint: "Audit logs younger than 30 days cannot be purged (legal retention)",
    });
  }
  try {
    const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
    const result = await prisma.auditLog.deleteMany({
      where: {
        createdAt: { lt: cutoff },
        // Never purge destructive actions — they must be preserved forever
        action: { notIn: [...PRESERVED_AUDIT_ACTIONS] },
      },
    });
    await prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "AUDIT_LOG_PURGE",
        metadata: { deleted: result.count, olderThanDays },
      },
    });
    res.json({ ok: true, deleted: result.count });
  } catch (err) { next(err); }
});

// ─── POST /api/admin/servers/:serverId/reset ──────────────────────────────────
// Wipe all panels/forms/tickets/applications for a server but keep the server record.
// Useful for "start fresh" without deleting the server itself or Stripe subscription.

router.post("/servers/:serverId/reset", requireMainOwner, stepUp, async (req, res, next) => {
  if (req.query.confirm !== "true") {
    return res.status(400).json({
      error: "Destructive action requires confirmation",
      hint: "Add ?confirm=true to confirm — this deletes ALL panels, forms, tickets, applications for this server",
    });
  }

  try {
    const server = await prisma.server.findUnique({ where: { id: req.params.serverId } });
    if (!server) return res.status(404).json({ error: "Server not found" });

    const [tickets, applications, panels, forms] = await prisma.$transaction([
      prisma.ticket.deleteMany({ where: { serverId: req.params.serverId } }),
      prisma.application.deleteMany({ where: { serverId: req.params.serverId } }),
      prisma.panel.deleteMany({ where: { serverId: req.params.serverId } }),
      prisma.form.deleteMany({ where: { serverId: req.params.serverId } }),
    ]);

    await prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        serverId: req.params.serverId,
        action: "SERVER_RESET",
        targetId: req.params.serverId,
        metadata: {
          tickets: tickets.count,
          applications: applications.count,
          panels: panels.count,
          forms: forms.count,
        },
      },
    });

    res.json({
      ok: true,
      deleted: {
        tickets: tickets.count,
        applications: applications.count,
        panels: panels.count,
        forms: forms.count,
      },
    });
  } catch (err) { next(err); }
});

// ─── POST /api/admin/servers/:serverId/audit-message ──────────────────────────
// Post a system message to a specific server channel (admin broadcast).
// Sends via the bot internal API.

router.post("/servers/:serverId/broadcast", stepUp, async (req, res, next) => {
  const { channelId, title, message } = req.body;
  if (!channelId || !message) return res.status(400).json({ error: "channelId and message required" });

  try {
    // Dynamically import to avoid circular dep. Verbose: notifyBot връщаше null
    // при офлайн бот/грешен канал, а маршрутът пак казваше ok:true и пишеше
    // одит за съобщение, което никога не е тръгнало (одит 26.09.2026).
    const { notifyBotVerbose } = await import("../services/botNotifier.js");
    const result = await notifyBotVerbose("ADMIN_BROADCAST", {
      serverId: req.params.serverId,
      channelId,
      title: title || "Platform Notice",
      message,
      senderTag: req.user.username,
    });
    if (!result || result.botError) {
      return res.status(502).json({ error: `The bot did not post the notice: ${result?.botError || "no response"}`, code: "BOT_FAILED" });
    }

    await prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        serverId: req.params.serverId,
        action: "ADMIN_BROADCAST",
        targetId: channelId,
        metadata: { title, message: message.slice(0, 200) },
      },
    });

    res.json({ ok: true, result });
  } catch (err) { next(err); }
});

export default router;
