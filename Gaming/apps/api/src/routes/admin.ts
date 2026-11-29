import { Router } from "express";
import { z } from "zod";
import { prisma } from "@aso/db";
import { credit, debitClamped } from "@aso/db/ledger";
import { PRODUCT_KINDS, ROLES, VIP_TIERS, levelFromXp, selfExclusionActive, type Role, type VipTier } from "@aso/shared";
import { asyncHandler, badRequest, forbidden, HttpError, intQuery } from "../http.js";
import { requireAuth, requireRole } from "../middleware/requireAuth.js";
import { revokeUser, unrevokeUser } from "../auth/revocation.js";
import { discordEnabled, notifyBroadcast, sendTest } from "../integrations/discord.js";
import { getDiscordConfig, setDiscordConfig } from "../settings.js";
import { getStripe, stripeKeyConfigured } from "../economy/stripe.js";
import { env } from "../env.js";
import { logger } from "../logger.js";
import { smtpParams } from "../email/settings.js";
import { audit, notFoundError, resolveActorName } from "./adminShared.js";
import { adminCrudRouter } from "./adminCrud.js";
import { adminMailRouter } from "./adminMail.js";

export const adminRouter: Router = Router();

// Staff-only (§14). Read access for MODERATOR/SUPPORT+; mutations gated
// per-route below (flag/report triage: MODERATOR+; the rest: ADMIN/OWNER).
adminRouter.use(requireAuth, requireRole("MODERATOR", "SUPPORT", "ADMIN", "OWNER"));

const STAFF_WRITE = requireRole("ADMIN", "OWNER");
// Moderation triage (flags/reports) is moderator work; SUPPORT stays read-only.
const MOD_WRITE = requireRole("MODERATOR", "ADMIN", "OWNER");

/**
 * First-run owner bootstrap (§14): if BOOTSTRAP_OWNER_EMAIL is set and there is
 * no OWNER yet, promote that account to OWNER at boot (idempotent). Registration always grants
 * PLAYER, so a fresh deploy would otherwise need manual SQL before anyone can
 * open the admin panel. The user must re-login for the new role to enter the
 * access-token claims.
 */
export async function bootstrapOwner(): Promise<void> {
  const email = env.BOOTSTRAP_OWNER_EMAIL.trim().toLowerCase();
  if (!email) return;
  // First run ONLY: once an owner exists the env var never mints another. It
  // used to re-promote at every restart (= every deploy), so whoever later
  // registered that address — while it was free — became a second OWNER.
  if ((await prisma.user.count({ where: { role: "OWNER" } })) > 0) return;
  // With mail working the address must also be proven by its owner. If the mail
  // settings can't even be read, promote nobody this boot (fail closed).
  let mailOn: boolean;
  try {
    mailOn = (await smtpParams()) !== null;
  } catch (err) {
    logger.warn({ err }, "bootstrap: mail settings unreadable — owner not promoted this boot");
    return;
  }
  const res = await prisma.user.updateMany({
    where: { email, role: { not: "OWNER" }, deletedAt: null, ...(mailOn ? { emailVerified: true } : {}) },
    data: { role: "OWNER" },
  });
  if (res.count > 0) {
    logger.info("bootstrap: promoted BOOTSTRAP_OWNER_EMAIL to OWNER");
    await prisma.adminAudit.create({
      data: {
        actorId: "system",
        actorName: "system",
        action: "bootstrap_owner",
        targetId: null,
        detail: JSON.stringify({ email }),
      },
    });
  }
}

/**
 * Lazily lift expired temp bans (banned + banUntil in the past). Called from
 * the admin read paths so staff always see the effective state; the Redis
 * revocation entry self-expires (access-token TTL) and needs no cleanup.
 */
async function liftExpiredBans(): Promise<void> {
  await prisma.user.updateMany({
    where: { banned: true, banUntil: { not: null, lte: new Date() } },
    data: { banned: false, banReason: null, banUntil: null },
  });
}

const startOfToday = (): Date => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

/** GET /api/admin/stats — dashboard metrics. */
adminRouter.get(
  "/stats",
  asyncHandler(async (_req, res) => {
    await liftExpiredBans();
    const since = startOfToday();
    const [users, banned, newToday, openFlags, matchesToday, vipGroups, revenueAgg, gameGroups, audits] =
      await Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { banned: true } }),
        prisma.user.count({ where: { createdAt: { gte: since } } }),
        prisma.collusionFlag.count({ where: { status: "OPEN" } }),
        prisma.match.count({ where: { startedAt: { gte: since } } }),
        prisma.user.groupBy({ by: ["vipTier"], _count: { _all: true } }),
        // Приходи = сума от реално платеното (Purchase.amountCents), НЕ текуща
        // цена × брой — иначе смяна на цената пренаписва историята. Checkout е
        // само в EUR, затова сумата е в евроцентове.
        prisma.purchase.aggregate({
          where: { status: "completed" },
          _sum: { amountCents: true },
          _count: { _all: true },
        }),
        prisma.match.groupBy({ by: ["game"], where: { startedAt: { gte: since } }, _count: { _all: true } }),
        prisma.adminAudit.findMany({ orderBy: { createdAt: "desc" }, take: 12 }),
      ]);

    const revenueCents = revenueAgg._sum.amountCents ?? 0;
    const purchases = revenueAgg._count._all;
    const vip: Record<string, number> = {};
    for (const g of vipGroups) vip[g.vipTier] = g._count._all;
    const gamesToday: Record<string, number> = {};
    for (const g of gameGroups) gamesToday[g.game] = g._count._all;

    res.json({
      users,
      banned,
      newToday,
      openFlags,
      matchesToday,
      purchases,
      revenueCents,
      vip,
      gamesToday,
      audits,
    });
  }),
);

interface DayCount {
  day: Date;
  n: number;
}

/** GET /api/admin/stats/timeseries?days=14 — per-day DAU (from lastSeenAt),
 *  registrations, matches and completed-purchase revenue, plus the top games
 *  by matches played in the window. Buckets are UTC days. */
adminRouter.get(
  "/stats/timeseries",
  asyncHandler(async (req, res) => {
    const days = intQuery(req.query.days, 14, 1, 90);
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    start.setUTCDate(start.getUTCDate() - (days - 1));

    const [dauRows, regRows, matchRows, revRows, gameGroups] = await Promise.all([
      // DAU approximation: lastSeenAt is a single "last seen" timestamp, so a
      // player counts toward the day of their most recent visit in the window.
      prisma.$queryRaw<DayCount[]>`
        SELECT date_trunc('day', "lastSeenAt")::date AS day, COUNT(*)::int AS n
        FROM "User" WHERE "lastSeenAt" >= ${start} GROUP BY 1`,
      prisma.$queryRaw<DayCount[]>`
        SELECT date_trunc('day', "createdAt")::date AS day, COUNT(*)::int AS n
        FROM "User" WHERE "createdAt" >= ${start} GROUP BY 1`,
      prisma.$queryRaw<DayCount[]>`
        SELECT date_trunc('day', "startedAt")::date AS day, COUNT(*)::int AS n
        FROM "Match" WHERE "startedAt" >= ${start} GROUP BY 1`,
      prisma.$queryRaw<(DayCount & { cents: number })[]>`
        SELECT date_trunc('day', p."createdAt")::date AS day, COUNT(*)::int AS n,
               COALESCE(SUM(p."amountCents"), 0)::int AS cents
        FROM "Purchase" p
        WHERE p."status" = 'completed' AND p."createdAt" >= ${start} GROUP BY 1`,
      prisma.match.groupBy({
        by: ["game"],
        where: { startedAt: { gte: start } },
        _count: { _all: true },
        orderBy: { _count: { game: "desc" } },
        take: 10,
      }),
    ]);

    const key = (d: Date | string) => new Date(d).toISOString().slice(0, 10);
    const dau = new Map(dauRows.map((r) => [key(r.day), r.n]));
    const regs = new Map(regRows.map((r) => [key(r.day), r.n]));
    const matches = new Map(matchRows.map((r) => [key(r.day), r.n]));
    const rev = new Map(revRows.map((r) => [key(r.day), r]));

    const series = Array.from({ length: days }, (_, i) => {
      const k = key(new Date(start.getTime() + i * 86_400_000));
      return {
        day: k,
        dau: dau.get(k) ?? 0,
        registrations: regs.get(k) ?? 0,
        matches: matches.get(k) ?? 0,
        purchases: rev.get(k)?.n ?? 0,
        revenueCents: rev.get(k)?.cents ?? 0,
      };
    });
    res.json({
      days,
      series,
      topGames: gameGroups.map((g) => ({ game: g.game, matches: g._count._all })),
    });
  }),
);

/** GET /api/admin/users?q=&role=&banned=&vip=&selfExcluded=&take=&cursor= — search
 *  players with role/ban/VIP/самоизключване filters and cursor pagination. */
adminRouter.get(
  "/users",
  asyncHandler(async (req, res) => {
    await liftExpiredBans();
    const q = String(req.query.q ?? "").trim();
    const take = intQuery(req.query.take, 50, 1, 100);
    const cursor = typeof req.query.cursor === "string" && req.query.cursor ? req.query.cursor : undefined;
    const roleQ = String(req.query.role ?? "");
    const role = (ROLES as readonly string[]).includes(roleQ) ? (roleQ as Role) : undefined;
    const vipQ = String(req.query.vip ?? "");
    const vip = (VIP_TIERS as readonly string[]).includes(vipQ) ? (vipQ as VipTier) : undefined;
    const bannedQ = String(req.query.banned ?? "");
    const banned = bannedQ === "1" || bannedQ === "true" ? true : bannedQ === "0" || bannedQ === "false" ? false : undefined;
    // Отговорна игра: само активно самоизключените (персоналът вижда, не отменя).
    const selfExQ = String(req.query.selfExcluded ?? "");
    const selfExcludedOnly = selfExQ === "1" || selfExQ === "true";

    const where = {
      ...(q
        ? {
            OR: [
              { email: { contains: q, mode: "insensitive" as const } },
              { displayName: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {}),
      ...(role ? { role } : {}),
      ...(vip ? { vipTier: vip } : {}),
      ...(banned !== undefined ? { banned } : {}),
      ...(selfExcludedOnly ? { selfExcludedUntil: { gt: new Date() } } : {}),
    };
    const rows = await prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true, email: true, displayName: true, role: true, vipTier: true,
        banned: true, banReason: true, banUntil: true, chips: true, gems: true,
        xp: true, createdAt: true, lastSeenAt: true, selfExcludedUntil: true,
      },
    });
    const hasMore = rows.length > take;
    // Нивото се смята от xp (колоната `level` на старите акаунти е останала 1).
    const users = (hasMore ? rows.slice(0, take) : rows).map((u) => ({
      ...u, chips: u.chips.toString(), level: levelFromXp(u.xp).level,
      selfExcluded: selfExclusionActive(u.selfExcludedUntil),
    }));
    res.json({ users, nextCursor: hasMore ? (users[users.length - 1]?.id ?? null) : null });
  }),
);

/** GET /api/admin/users/:id — full detail. */
adminRouter.get(
  "/users/:id",
  asyncHandler(async (req, res) => {
    await liftExpiredBans();
    const id = String(req.params.id ?? "");
    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        purchases: { include: { product: true }, orderBy: { createdAt: "desc" }, take: 20 },
        ratings: true,
        _count: { select: { inventory: true, matches: true } },
      },
    });
    if (!user) throw notFoundError("Няма такъв играч");
    const audits = await prisma.adminAudit.findMany({
      where: { targetId: id }, orderBy: { createdAt: "desc" }, take: 20,
    });
    const { passwordHash: _pw, ...safe } = user;
    res.json({
      user: {
        ...safe,
        chips: user.chips.toString(),
        level: levelFromXp(user.xp).level,
        // Самоизключването се вижда от персонала, но не се отменя оттук.
        selfExcluded: selfExclusionActive(user.selfExcludedUntil),
      },
      audits,
    });
  }),
);

/** GET /api/admin/users/:id/matches — the player's match history (paginated). */
adminRouter.get(
  "/users/:id/matches",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id ?? "");
    const take = intQuery(req.query.take, 20, 1, 50);
    const cursor = typeof req.query.cursor === "string" && req.query.cursor ? req.query.cursor : undefined;
    const rows = await prisma.matchPlayer.findMany({
      where: { userId: id },
      include: { match: true },
      orderBy: [{ match: { startedAt: "desc" } }, { id: "desc" }],
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > take;
    const items = (hasMore ? rows.slice(0, take) : rows).map((mp) => ({
      id: mp.id,
      game: mp.match.game,
      mode: mp.match.mode,
      startedAt: mp.match.startedAt,
      endedAt: mp.match.endedAt,
      seat: mp.seat,
      result: mp.result,
      mmrDelta: mp.mmrDelta,
      chipsDelta: mp.chipsDelta.toString(),
    }));
    res.json({ items, nextCursor: hasMore ? (items[items.length - 1]?.id ?? null) : null });
  }),
);

/** Above this absolute grant size a staff note is mandatory (server-enforced;
 *  the panel mirrors it client-side). Applies to both chips and gems. */
export const GRANT_NOTE_THRESHOLD = 10_000;

const updateUserSchema = z.object({
  role: z.enum(ROLES).optional(),
  vipTier: z.enum(VIP_TIERS).optional(),
  banned: z.boolean().optional(),
  // Required when banned:true; ignored otherwise. banUntil null/absent = permanent.
  banReason: z.string().trim().min(1).max(500).optional(),
  banUntil: z.string().datetime().nullish(),
  grantChips: z.number().int().gte(-1_000_000_000).lte(1_000_000_000).optional(),
  grantGems: z.number().int().gte(-1_000_000).lte(1_000_000).optional(),
  // Free-text "why" recorded in the audit trail (compensation, promo, test…).
  note: z.string().trim().max(300).optional(),
});

/** PATCH /api/admin/users/:id — role / VIP / ban / grant currency (ADMIN+). */
adminRouter.patch(
  "/users/:id",
  STAFF_WRITE,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id ?? "");
    const input = updateUserSchema.parse(req.body);
    const actorRole = req.user!.role;
    const actorName = await resolveActorName(req.user!.sub);
    const isSelf = id === req.user!.sub;
    const rank = (r: string) => ROLES.indexOf(r as (typeof ROLES)[number]);

    // Role assignment guard: an actor may never grant a role at or above their
    // own rank (an ADMIN must not be able to mint another ADMIN). Only an OWNER
    // may mint another OWNER — the sole role at OWNER rank they're allowed to set.
    if (input.role) {
      if (input.role === "OWNER") {
        if (actorRole !== "OWNER") throw forbidden("Само OWNER може да дава OWNER роля");
      } else if (rank(input.role) >= rank(actorRole)) {
        throw forbidden("Не може да присвоиш роля с равен или по-висок ранг от твоя");
      }
    }

    // A large grant must always carry a note (audit trail / abuse deterrent);
    // the client mirrors this threshold but the server is authoritative.
    const bigGrant =
      Math.abs(input.grantChips ?? 0) > GRANT_NOTE_THRESHOLD ||
      Math.abs(input.grantGems ?? 0) > GRANT_NOTE_THRESHOLD;
    if (bigGrant && (!input.note || input.note.trim().length < 3)) {
      throw badRequest("grant_note_required", "При голяма сума бележката (причина) е задължителна");
    }

    // Self-service abuse guard: staff may not grant themselves currency or change
    // their own role (privilege escalation / self-enrichment). VIP tweaks and
    // the like remain allowed.
    if (isSelf) {
      if (input.role && input.role !== actorRole) {
        throw forbidden("Не можеш да променяш собствената си роля");
      }
      if ((input.grantChips ?? 0) !== 0 || (input.grantGems ?? 0) !== 0) {
        throw forbidden("Не можеш да си начисляваш валута");
      }
    }

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) throw notFoundError("Няма такъв играч");

    // No staff member may ban/demote/modify an account of equal-or-higher rank
    // (prevents an ADMIN from decapitating the OWNER or another ADMIN). Self-edit
    // is allowed (the guards above still constrain role/currency self-changes).
    if (!isSelf && rank(target.role) >= rank(actorRole)) {
      throw forbidden("Не може да променяш акаунт с равен или по-висок ранг");
    }

    const data: Record<string, unknown> = {};
    if (input.role) data.role = input.role;
    if (input.vipTier) data.vipTier = input.vipTier;
    // A ban always carries a reason (surfaced to staff + audit) and may carry
    // an expiry; unban clears both.
    if (input.banned === true) {
      if (!input.banReason) throw badRequest("ban_reason_required", "Причината за блокиране е задължителна");
      const until = input.banUntil ? new Date(input.banUntil) : null;
      if (until && until.getTime() <= Date.now()) {
        throw badRequest("ban_until_past", "Срокът на блокиране трябва да е в бъдещето");
      }
      data.banned = true;
      data.banReason = input.banReason;
      data.banUntil = until;
    } else if (input.banned === false) {
      data.banned = false;
      data.banReason = null;
      data.banUntil = null;
    }
    // Валутата НЕ се пише като абсолютна стойност от прочетения `target` (губеше
    // конкурентен кредит — webhook, дневен бонус). Кредит = атомарен increment;
    // дебит = условен decrement с пазач „не под 0“ (недостигът отива в регистъра).
    // Всичко + редовете в регистъра — в една транзакция.
    const grantChips = input.grantChips ?? 0;
    const grantGems = input.grantGems ?? 0;
    if (Object.keys(data).length === 0 && grantChips === 0 && grantGems === 0) {
      throw badRequest("noop", "Няма промени");
    }

    // Сравняваме ПРЕДИ записа (обектът `target` не бива да се чете след update).
    const roleChanged = Boolean(input.role) && input.role !== target.role;
    const ledgerRef = `admin:${req.user!.sub}`;
    let chipsShortfall = 0n;
    let gemsShortfall = 0n;
    const updated = await prisma.$transaction(async (tx) => {
      if (Object.keys(data).length > 0) await tx.user.update({ where: { id }, data });
      if (grantChips > 0) await credit(tx, id, "CHIPS", grantChips, "ADMIN", ledgerRef);
      if (grantChips < 0) chipsShortfall = (await debitClamped(tx, id, "CHIPS", -grantChips, "ADMIN", ledgerRef)).shortfall;
      if (grantGems > 0) await credit(tx, id, "GEMS", grantGems, "ADMIN", ledgerRef);
      if (grantGems < 0) gemsShortfall = (await debitClamped(tx, id, "GEMS", -grantGems, "ADMIN", ledgerRef)).shortfall;
      const fresh = await tx.user.findUnique({ where: { id } });
      if (!fresh) throw notFoundError("Няма такъв играч");
      return fresh;
    });
    // Make a ban take effect immediately (revoke live access tokens); lift it
    // on unban.
    if (input.banned === true) await revokeUser(id);
    if (input.banned === false) await unrevokeUser(id);
    // Ролята живее в access JWT (~15 мин): при смяна отменяме издадените токени,
    // за да не пази понижен админ правата си. Refresh издава нов токен с ролята от
    // базата, така че сесията продължава с новата роля. След unban-а горе, за да
    // не го изтрие.
    if (roleChanged) await revokeUser(id);
    await audit(req.user!, actorName, "update_user", id, {
      target: target.displayName,
      ...input,
      // Колко от дебита не е взето, защото балансът е спрял на 0.
      ...(chipsShortfall > 0n ? { chipsShortfall: chipsShortfall.toString() } : {}),
      ...(gemsShortfall > 0n ? { gemsShortfall: gemsShortfall.toString() } : {}),
    });

    res.json({ user: { ...toAdminUser(updated) } });
  }),
);

function toAdminUser(u: {
  id: string; email: string; displayName: string; role: string; vipTier: string;
  banned: boolean; banReason: string | null; banUntil: Date | null;
  chips: bigint; gems: number; xp: number;
}) {
  return {
    id: u.id, email: u.email, displayName: u.displayName, role: u.role,
    vipTier: u.vipTier, banned: u.banned, banReason: u.banReason, banUntil: u.banUntil,
    chips: u.chips.toString(), gems: u.gems, level: levelFromXp(u.xp).level,
  };
}

// ── Collusion flags (MODERATOR+) ────────────────────────────────────────────

/** GET /api/admin/flags?status=OPEN&take=&cursor= — collusion flags for review
 *  (§13.5), cursor-paginated like the other queues. */
adminRouter.get(
  "/flags",
  asyncHandler(async (req, res) => {
    const status = String(req.query.status ?? "OPEN").toUpperCase();
    const valid = ["OPEN", "REVIEWING", "DISMISSED", "CONFIRMED"];
    const take = intQuery(req.query.take, 50, 1, 100);
    const cursor = typeof req.query.cursor === "string" && req.query.cursor ? req.query.cursor : undefined;
    const rows = await prisma.collusionFlag.findMany({
      where: valid.includes(status) ? { status: status as "OPEN" } : {},
      orderBy: [{ score: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > take;
    const flags = hasMore ? rows.slice(0, take) : rows;
    res.json({ flags, nextCursor: hasMore ? (flags[flags.length - 1]?.id ?? null) : null });
  }),
);

const reviewSchema = z.object({ status: z.enum(["REVIEWING", "DISMISSED", "CONFIRMED"]) });

/** PATCH /api/admin/flags/:id — triage a flag (never an auto-ban; §13.5). */
adminRouter.patch(
  "/flags/:id",
  MOD_WRITE,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id ?? "");
    if (!id) throw badRequest("missing_id", "Missing flag id");
    const { status } = reviewSchema.parse(req.body);
    const flag = await prisma.collusionFlag.update({
      where: { id },
      data: { status, reviewedAt: new Date() },
    });
    const actorName = await resolveActorName(req.user!.sub);
    await audit(req.user!, actorName, "review_flag", id, { status });
    res.json({ flag });
  }),
);

// ── Chat reports (read: staff; triage: MODERATOR+) ──────────────────────────

const REPORT_STATUSES = ["OPEN", "RESOLVED", "DISMISSED"] as const;

/** GET /api/admin/reports?status=OPEN&take=&cursor= — chat report queue. */
adminRouter.get(
  "/reports",
  asyncHandler(async (req, res) => {
    const status = String(req.query.status ?? "OPEN").toUpperCase();
    const take = intQuery(req.query.take, 50, 1, 100);
    const cursor = typeof req.query.cursor === "string" && req.query.cursor ? req.query.cursor : undefined;
    const rows = await prisma.chatReport.findMany({
      where: (REPORT_STATUSES as readonly string[]).includes(status) ? { status: status as "OPEN" } : {},
      orderBy: { createdAt: "desc" },
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > take;
    const page = hasMore ? rows.slice(0, take) : rows;
    // Reporter ids are plain strings (no FK); resolve display names in one query.
    const ids = [...new Set(page.map((r) => r.fromUserId))];
    const reporters = ids.length
      ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } })
      : [];
    const nameById = new Map(reporters.map((u) => [u.id, u.displayName]));
    const items = page.map((r) => ({
      id: r.id,
      matchId: r.matchId,
      fromUserId: r.fromUserId,
      fromName: nameById.get(r.fromUserId) ?? null,
      targetSeat: r.targetSeat,
      text: r.text,
      status: r.status,
      createdAt: r.createdAt,
    }));
    res.json({ items, nextCursor: hasMore ? (items[items.length - 1]?.id ?? null) : null });
  }),
);

const reportPatchSchema = z.object({ status: z.enum(REPORT_STATUSES) });

/** PATCH /api/admin/reports/:id — resolve/dismiss (or reopen) a chat report. */
adminRouter.patch(
  "/reports/:id",
  MOD_WRITE,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id ?? "");
    if (!id) throw badRequest("missing_id", "Missing report id");
    const { status } = reportPatchSchema.parse(req.body);
    const report = await prisma.chatReport.update({ where: { id }, data: { status } });
    const actorName = await resolveActorName(req.user!.sub);
    await audit(req.user!, actorName, "resolve_report", id, { status, matchId: report.matchId });
    res.json({ report });
  }),
);

// ── Discord (ADMIN/OWNER) ────────────────────────────────────────────────────

/** Parse an ISO/date query param; undefined when absent or invalid. */
function parseDateParam(v: unknown): Date | undefined {
  if (typeof v !== "string" || !v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** GET /api/admin/audit — paginated staff audit log (most recent first).
 *  Filters: action (exact), actor (name contains / exact id), targetId,
 *  from/to (ISO timestamps). */
adminRouter.get(
  "/audit",
  asyncHandler(async (req, res) => {
    const take = intQuery(req.query.take, 50, 1, 100);
    const cursor = typeof req.query.cursor === "string" && req.query.cursor ? req.query.cursor : undefined;
    const action = String(req.query.action ?? "").trim();
    const actor = String(req.query.actor ?? "").trim();
    const targetId = String(req.query.targetId ?? "").trim();
    const from = parseDateParam(req.query.from);
    const to = parseDateParam(req.query.to);
    const where = {
      ...(action ? { action } : {}),
      ...(actor
        ? { OR: [{ actorName: { contains: actor, mode: "insensitive" as const } }, { actorId: actor }] }
        : {}),
      ...(targetId ? { targetId } : {}),
      ...(from || to
        ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
    };
    const rows = await prisma.adminAudit.findMany({
      where,
      take: take + 1,
      orderBy: { createdAt: "desc" },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > take;
    const items = (hasMore ? rows.slice(0, take) : rows).map((a) => ({
      id: a.id,
      actorName: a.actorName,
      action: a.action,
      targetId: a.targetId,
      detail: a.detail,
      createdAt: a.createdAt,
    }));
    res.json({ items, nextCursor: hasMore ? items[items.length - 1]?.id : null });
  }),
);

/** Mask a webhook URL so its secret token can't be read: keep the host and the
 *  last 4 characters, redact the rest. Empty stays empty. */
function maskWebhook(url: string): string {
  if (!url) return "";
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}/•••${url.slice(-4)}`;
  } catch {
    return "•••";
  }
}

/** GET /api/admin/discord — webhook config. ADMIN/OWNER see the full URL (they
 *  edit it); MODERATOR/SUPPORT get a masked URL so the secret token doesn't leak
 *  to lower-privileged staff who only need the connection status. */
adminRouter.get(
  "/discord",
  asyncHandler(async (req, res) => {
    const cfg = await getDiscordConfig(true);
    const role = req.user!.role;
    const canSeeSecret = role === "ADMIN" || role === "OWNER";
    res.json(canSeeSecret ? cfg : { ...cfg, webhookUrl: maskWebhook(cfg.webhookUrl), masked: true });
  }),
);

const discordConfigSchema = z.object({
  // Empty string clears it; otherwise must be a Discord webhook URL.
  webhookUrl: z
    .string()
    .trim()
    .max(400)
    .refine((v) => v === "" || /^https:\/\/(canary\.|ptb\.)?discord(app)?\.com\/api\/webhooks\//.test(v), {
      message: "Must be a https://discord.com/api/webhooks/… URL",
    })
    .optional(),
  webhookName: z.string().trim().min(1).max(80).optional(),
  enabled: z.boolean().optional(),
  events: z
    .object({
      registration: z.boolean(),
      purchase: z.boolean(),
      vip: z.boolean(),
      flag: z.boolean(),
      adminAction: z.boolean(),
      broadcast: z.boolean(),
    })
    .partial()
    .optional(),
});

/** PUT /api/admin/discord — update the webhook config (ADMIN/OWNER). */
adminRouter.put(
  "/discord",
  STAFF_WRITE,
  asyncHandler(async (req, res) => {
    const patch = discordConfigSchema.parse(req.body);
    const cfg = await setDiscordConfig(patch);
    const actorName = await resolveActorName(req.user!.sub);
    await audit(req.user!, actorName, "discord_config", null, {
      enabled: cfg.enabled,
      hasUrl: cfg.webhookUrl.length > 0,
    });
    res.json(cfg);
  }),
);

/** POST /api/admin/discord/test — send a test embed. */
adminRouter.post(
  "/discord/test",
  STAFF_WRITE,
  asyncHandler(async (req, res) => {
    const actorName = await resolveActorName(req.user!.sub);
    const sent = await sendTest(actorName);
    res.json({ sent, enabled: discordEnabled() });
  }),
);

const broadcastSchema = z.object({ message: z.string().trim().min(1).max(1800) });

/** POST /api/admin/broadcast — push an announcement to Discord. */
adminRouter.post(
  "/broadcast",
  STAFF_WRITE,
  asyncHandler(async (req, res) => {
    const { message } = broadcastSchema.parse(req.body);
    const actorName = await resolveActorName(req.user!.sub);
    notifyBroadcast(actorName, message);
    await audit(req.user!, actorName, "broadcast", null, { message });
    res.json({ sent: discordEnabled() });
  }),
);

// ── Live tables (staff read) ─────────────────────────────────────────────────

/** One seat in a live-tables snapshot (mirrors realtime RoomSnapshotSeat). */
interface RoomSnapshotSeat {
  seat: number;
  displayName: string;
  isBot: boolean;
  connected: boolean;
  substituted: boolean;
}
interface RoomSnapshot {
  matchId: string;
  game: string;
  ply: number;
  ageMs: number;
  turn: number | null;
  seats: RoomSnapshotSeat[];
}

/**
 * GET /api/admin/rooms — live (in-progress) tables (§14). Authoritative game
 * state lives in the realtime node's memory, so the API reads it over the
 * internal channel rather than the DB. `reachable:false` (with an empty list)
 * when the realtime node can't be reached — the panel shows a clear notice
 * instead of an eternal spinner.
 *
 * Single-node scope: the realtime endpoint returns the rooms owned by the node
 * that answers. Behind multiple realtime nodes this reflects one node's tables;
 * a cluster-wide aggregate would need each node polled (documented limitation).
 */
adminRouter.get(
  "/rooms",
  asyncHandler(async (_req, res) => {
    try {
      const r = await fetch(`${env.REALTIME_INTERNAL_URL}/internal/rooms`, {
        headers: { "x-internal-secret": env.INTERNAL_API_SECRET },
        signal: AbortSignal.timeout(3000),
      });
      if (!r.ok) {
        logger.warn({ status: r.status }, "admin rooms: realtime returned non-200");
        res.json({ rooms: [], reachable: false });
        return;
      }
      const body = (await r.json()) as { rooms: RoomSnapshot[] };
      res.json({ rooms: body.rooms ?? [], reachable: true });
    } catch (err) {
      logger.warn({ err: (err as Error).message }, "admin rooms: realtime unreachable");
      res.json({ rooms: [], reachable: false });
    }
  }),
);

// ── Store products (read: staff; CRUD: ADMIN/OWNER) ──────────────────────────

/** Serialize a product row for the admin store editor. */
function toAdminProduct(p: {
  id: string; kind: string; sku: string; priceCents: number;
  gems: number | null; chips: number | null; cosmeticId: string | null; active: boolean;
}) {
  return {
    id: p.id, kind: p.kind, sku: p.sku, priceCents: p.priceCents,
    gems: p.gems, chips: p.chips, cosmeticId: p.cosmeticId, active: p.active,
  };
}

/** GET /api/admin/products — the full store catalog (active + inactive). */
adminRouter.get(
  "/products",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.product.findMany({ orderBy: [{ active: "desc" }, { priceCents: "asc" }] });
    res.json({ products: rows.map(toAdminProduct) });
  }),
);

const productCreateSchema = z.object({
  sku: z.string().trim().min(1).max(64).regex(/^[a-z0-9_]+$/i, "SKU: букви/цифри/долна черта"),
  kind: z.enum(PRODUCT_KINDS),
  priceCents: z.number().int().gte(0).lte(1_000_000),
  gems: z.number().int().gte(0).lte(1_000_000).nullish(),
  chips: z.number().int().gte(0).lte(1_000_000_000).nullish(),
  cosmeticId: z.string().trim().max(120).nullish(),
  active: z.boolean().optional(),
});

/** POST /api/admin/products — add a store product (ADMIN/OWNER). */
adminRouter.post(
  "/products",
  STAFF_WRITE,
  asyncHandler(async (req, res) => {
    const input = productCreateSchema.parse(req.body);
    const dup = await prisma.product.findUnique({ where: { sku: input.sku } });
    if (dup) throw badRequest("sku_taken", "Вече има продукт с това SKU");
    const created = await prisma.product.create({
      data: {
        sku: input.sku,
        kind: input.kind,
        priceCents: input.priceCents,
        gems: input.gems ?? null,
        chips: input.chips ?? null,
        cosmeticId: input.cosmeticId ?? null,
        active: input.active ?? true,
      },
    });
    const actorName = await resolveActorName(req.user!.sub);
    await audit(req.user!, actorName, "product_create", created.id, { sku: created.sku, kind: created.kind });
    res.json({ product: toAdminProduct(created) });
  }),
);

const productUpdateSchema = z.object({
  priceCents: z.number().int().gte(0).lte(1_000_000).optional(),
  gems: z.number().int().gte(0).lte(1_000_000).nullish(),
  chips: z.number().int().gte(0).lte(1_000_000_000).nullish(),
  cosmeticId: z.string().trim().max(120).nullish(),
  // No hard delete: retire a product by flipping active=false (Purchase FKs stay
  // intact for the revenue history).
  active: z.boolean().optional(),
});

/** PATCH /api/admin/products/:id — edit price/grant/active (ADMIN/OWNER). */
adminRouter.patch(
  "/products/:id",
  STAFF_WRITE,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id ?? "");
    const input = productUpdateSchema.parse(req.body);
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) throw notFoundError("Няма такъв продукт");
    const data: Record<string, unknown> = {};
    if (input.priceCents !== undefined) data.priceCents = input.priceCents;
    if (input.gems !== undefined) data.gems = input.gems;
    if (input.chips !== undefined) data.chips = input.chips;
    if (input.cosmeticId !== undefined) data.cosmeticId = input.cosmeticId;
    if (input.active !== undefined) data.active = input.active;
    if (Object.keys(data).length === 0) throw badRequest("noop", "Няма промени");
    const updated = await prisma.product.update({ where: { id }, data });
    const actorName = await resolveActorName(req.user!.sub);
    await audit(req.user!, actorName, "product_update", id, { sku: updated.sku, ...input });
    res.json({ product: toAdminProduct(updated) });
  }),
);

// ── Orders / refunds (read: staff; refund: ADMIN/OWNER) ──────────────────────

// „refunding“ — видимо, за да се довърши заседнало връщане (виж refund маршрута).
// Всички статуси на покупката — и чакащите/провалените/оспорените, за да се
// намерят без ръчен SQL.
const ORDER_STATUSES = ["pending", "completed", "failed", "refunding", "refunded", "disputed"] as const;

/** GET /api/admin/orders?status=&take=&cursor= — global purchase list with the
 *  buyer + product joined, cursor-paginated like the other queues. */
adminRouter.get(
  "/orders",
  asyncHandler(async (req, res) => {
    const statusQ = String(req.query.status ?? "").trim();
    const status = (ORDER_STATUSES as readonly string[]).includes(statusQ) ? statusQ : undefined;
    const take = intQuery(req.query.take, 50, 1, 100);
    const cursor = typeof req.query.cursor === "string" && req.query.cursor ? req.query.cursor : undefined;
    const rows = await prisma.purchase.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: "desc" },
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: {
        product: { select: { sku: true, kind: true, priceCents: true } },
        user: { select: { id: true, displayName: true, email: true } },
      },
    });
    const hasMore = rows.length > take;
    const items = (hasMore ? rows.slice(0, take) : rows).map((p) => ({
      id: p.id,
      stripeId: p.stripeId,
      status: p.status,
      createdAt: p.createdAt,
      userId: p.userId,
      userName: p.user?.displayName ?? null,
      userEmail: p.user?.email ?? null,
      // Без ред в Product (productId = null) — снимката на SKU от сесията.
      sku: p.product?.sku ?? p.sku ?? null,
      kind: p.product?.kind ?? null,
      // Платената сума към момента на покупката — не текущата цена на продукта.
      priceCents: p.amountCents ?? p.product?.priceCents ?? 0,
    }));
    res.json({ items, nextCursor: hasMore ? (items[items.length - 1]?.id ?? null) : null });
  }),
);

const refundSchema = z.object({
  // Clawback of the credited gems/chips. Clamped to the player's available
  // balance — a refund never drives a balance negative.
  clawback: z.boolean().optional(),
});

/**
 * POST /api/admin/orders/:id/refund — refund a purchase via Stripe (ADMIN/OWNER).
 * Returns a clear 503 when Stripe isn't configured (dev/test) instead of
 * throwing. Тук clawback-ът е по избор (`clawback:true`); външен refund от
 * таблото на Stripe се взема обратно автоматично от webhook-а (charge.refunded).
 *
 * Заседнало „refunding“ (срив/DB грешка след успешния `refunds.create`) се
 * довършва със същия маршрут: claim-ът се прескача, `refunds.create` се вика пак
 * със същия Idempotency-Key (Stripe връща записания отговор), после финалът.
 * Условният преход `refunding|completed → refunded` пази един clawback.
 */
adminRouter.post(
  "/orders/:id/refund",
  STAFF_WRITE,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id ?? "");
    const { clawback } = refundSchema.parse(req.body);
    const purchase = await prisma.purchase.findUnique({ where: { id }, include: { product: true } });
    if (!purchase) throw notFoundError("Няма такава поръчка");
    if (purchase.status === "refunded") throw badRequest("already_refunded", "Поръчката вече е върната");
    const resuming = purchase.status === "refunding";
    if (!resuming && purchase.status !== "completed") {
      throw badRequest("not_refundable", "Само завършени поръчки могат да се връщат");
    }
    // Връщането иска само ключа — и при затворен магазин платеното се връща.
    if (!stripeKeyConfigured()) throw new HttpError(503, "stripe_not_configured", "Stripe не е конфигуриран");

    // Claim: completed → refunding (атомарно). Докато е „refunding“, webhook-ът
    // charge.refunded не пипа покупката (той взема обратно само от „completed“),
    // така че изборът на админа за clawback важи детерминистично, а два паралелни
    // refund-а не минават. При довършване claim-ът вече е направен.
    if (!resuming) {
      const claimed = await prisma.purchase.updateMany({
        where: { id, status: "completed" },
        data: { status: "refunding" },
      });
      if (claimed.count !== 1) throw badRequest("not_refundable", "Само завършени поръчки могат да се връщат");
    }
    // Връщане към „completed“ — САМО когато е сигурно, че Stripe не е върнал парите.
    const release = () =>
      prisma.purchase.updateMany({ where: { id, status: "refunding" }, data: { status: "completed" } });

    const stripe = getStripe();
    // Purchase.stripeId is the Checkout Session id; resolve its PaymentIntent to
    // issue the refund (subscription invoices have no session PI → not refundable
    // here; those are managed through the Stripe dashboard / billing portal).
    let paymentIntentId: string | null = null;
    try {
      const session = await stripe.checkout.sessions.retrieve(purchase.stripeId);
      paymentIntentId = typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent?.id ?? null;
    } catch (err) {
      logger.warn({ err: (err as Error).message, id }, "refund: could not retrieve checkout session");
      // При довършване предишен опит може вече да е върнал парите → остава „refunding“.
      if (!resuming) await release();
      throw badRequest("stripe_lookup_failed", "Плащането не може да бъде намерено в Stripe");
    }
    if (!paymentIntentId) {
      // Без PaymentIntent няма как да е имало refund → безопасно обратно.
      await release();
      throw badRequest("not_refundable", "Няма плащане за връщане (напр. абонамент)");
    }

    try {
      await stripe.refunds.create(
        { payment_intent: paymentIntentId },
        { idempotencyKey: `refund:${purchase.id}` },
      );
    } catch (err) {
      const e = err as { message?: string; type?: string; code?: string };
      // Stripe пази idempotency ключа ≥24 ч, после повторът е нова заявка → при вече
      // върнато плащане идва `charge_already_refunded` (docs.stripe.com/api/idempotent_requests,
      // docs.stripe.com/error-codes) — това е успех за нас, продължаваме към финала.
      if (e.code !== "charge_already_refunded") {
        logger.error({ err: e.message, type: e.type, code: e.code, id }, "refund: Stripe refund failed");
        // Категоричен отказ (невалидна заявка/спорно плащане) → парите не са върнати,
        // връщаме към „completed“. Връзка/5xx/лимит → изходът е неизвестен: остава
        // „refunding“ и се довършва с повторен опит (същият ключ).
        if (e.type === "StripeInvalidRequestError" || e.type === "StripeCardError") {
          await release();
          throw badRequest("refund_failed", "Stripe отказа връщането");
        }
        throw new HttpError(502, "refund_pending", "Връщането не е потвърдено от Stripe — опитай пак");
      }
    }

    // refunding → refunded + незадължителен clawback, в една транзакция. Взема се
    // реално начисленото по покупката (не текущата награда на продукта), с пазач
    // „не под 0“ — недостигът се записва в регистъра (CLAWBACK).
    let clawedGems = 0;
    let clawedChips = 0;
    await prisma.$transaction(async (tx) => {
      const done = await tx.purchase.updateMany({
        where: { id, status: { in: ["refunding", "completed"] } },
        data: { status: "refunded" },
      });
      if (done.count !== 1) return; // вече приключена по друг път — без втори clawback
      if (clawback) {
        const gems = await debitClamped(tx, purchase.userId, "GEMS", purchase.grantedGems, "CLAWBACK", purchase.id);
        const chips = await debitClamped(tx, purchase.userId, "CHIPS", purchase.grantedChips, "CLAWBACK", purchase.id);
        clawedGems = Number(gems.taken);
        clawedChips = Number(chips.taken);
      }
    });

    const actorName = await resolveActorName(req.user!.sub);
    await audit(req.user!, actorName, "order_refund", purchase.userId, {
      purchaseId: id,
      sku: purchase.product?.sku ?? purchase.sku ?? null,
      clawback: Boolean(clawback),
      clawedGems,
      clawedChips,
    });
    res.json({ ok: true, clawedGems, clawedChips });
  }),
);

// ── In-app announcements (read: staff; CRUD: ADMIN/OWNER) ────────────────────

/** GET /api/admin/announcements — every announcement (active + inactive). */
adminRouter.get(
  "/announcements",
  asyncHandler(async (_req, res) => {
    const items = await prisma.announcement.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
    res.json({ items });
  }),
);

const announcementCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(2000),
  expiresAt: z.string().datetime().nullish(),
});

/** POST /api/admin/announcements — publish a player-facing announcement. */
adminRouter.post(
  "/announcements",
  STAFF_WRITE,
  asyncHandler(async (req, res) => {
    const input = announcementCreateSchema.parse(req.body);
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && expiresAt.getTime() <= Date.now()) {
      throw badRequest("expiry_past", "Срокът на обявата трябва да е в бъдещето");
    }
    const created = await prisma.announcement.create({
      data: { title: input.title, body: input.body, createdBy: req.user!.sub, expiresAt },
    });
    const actorName = await resolveActorName(req.user!.sub);
    await audit(req.user!, actorName, "announcement_create", created.id, { title: created.title });
    res.json({ announcement: created });
  }),
);

const announcementPatchSchema = z.object({ active: z.boolean() });

/** PATCH /api/admin/announcements/:id — activate / deactivate an announcement. */
adminRouter.patch(
  "/announcements/:id",
  STAFF_WRITE,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id ?? "");
    const { active } = announcementPatchSchema.parse(req.body);
    const existing = await prisma.announcement.findUnique({ where: { id } });
    if (!existing) throw notFoundError("Няма такава обява");
    const updated = await prisma.announcement.update({ where: { id }, data: { active } });
    const actorName = await resolveActorName(req.user!.sub);
    await audit(req.user!, actorName, active ? "announcement_activate" : "announcement_deactivate", id, {
      title: updated.title,
    });
    res.json({ announcement: updated });
  }),
);

// ── Разширен CRUD (сезони, мачове, инвентар, постижения, мисии, рейтинги,
// известия, изтриване на акаунт, триене на обяви/продукти) ─────────────────────
// Под-рутерът наследява requireAuth + staff RBAC от горния `use`; записите са
// гейтнати поотделно вътре (ADMIN+; изтриване на акаунт — само OWNER).
adminRouter.use(adminCrudRouter);
// Пощата на портала (Brevo) — само OWNER, по модела на Rilievi.
adminRouter.use(adminMailRouter);
