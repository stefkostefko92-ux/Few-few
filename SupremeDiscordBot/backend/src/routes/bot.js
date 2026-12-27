// backend/src/routes/bot.js
// Internal routes called BY the Discord bot to interact with the backend API
// (separate from the bot-notifier that calls the bot)
import { Router } from "express";
import { isBlacklistActive, BLACKLIST_SELECT } from "../lib/blacklist.js";
import { prisma } from "../lib/prisma.js";
import { awardTicketSlaXp } from "../lib/game/xp.js";
import { requireBotSecret } from "../middleware/auth.js";
import { generateHtmlTranscript } from "../utils/archive.js";
import { ensureArchiveToken, tokenizedArchiveUrl } from "../lib/archiveToken.js";
import { decrypt } from "../lib/crypto.js";
import { pickNextAssignee } from "../services/roundRobin.js";
import { getServerTier, planHasFeature, sanitizePanelForTier, sanitizeFormForTier } from "../lib/premium.js";
import { buildTranscript } from "../lib/appTranscript.js";
import { submitApplication } from "../services/applicationSubmit.js";
import { claimApplicationReview, announceApplicationDecision, openApplicationDiscussion } from "../lib/applicationReview.js";
import { writeAudit } from "../lib/auditLog.js";
import { markServerBackupsExpiring, clearServerBackupsExpiry } from "../lib/backups.js";
import { ensureUserStub, ensureUserStubs } from "../lib/ensureUser.js";
import { eraseDiscordUser, summarizeDiscordUser } from "../lib/dsr.js";
import { sealTranscript, notClearedByRetention, RETENTION_MARKER_PREFIX } from "../lib/transcriptAtRest.js";
import { sealText, openText, openTicket, openTicketMessages, openApplication } from "../lib/textAtRest.js";
import { withTranscriptLock, isLockTimeout } from "../lib/transcriptLock.js";
import axios from "axios";
import { ssrfSafeAgent, validateWebhookUrl, fireWebhooks } from "../services/webhooks.js";
import { closeTicketIfOpen, archiveBase, CLOSE_REASON_MAX } from "../lib/ticketClose.js";
import { loadTicketPanel, withSanitizedPanel, withServerLogFallback } from "../lib/ticketPanel.js";
import { checkTicketLimits } from "../lib/ticketLimits.js";
import { normalizeTicketSettings, prepareFormTicketSettings, priorityForRoles } from "../lib/ticketSettings.js";
import { ACTIVE_TICKET, CLEAR_MOVE, openerMarkSchema, recordTicketMove, setOpenerRemoved, ticketMoveSchema } from "../lib/ticketMove.js";
import { setTicketPriority } from "../lib/ticketPriority.js";
import { fireApplicationReviewed } from "../lib/webhookEvents.js";
import { TRANSCRIPT_INCLUDE } from "../lib/transcriptInclude.js";
import { USER_NAME, TICKET_COLUMNS, publicTicket } from "../lib/publicRows.js";
import { wasJustRemoved } from "../lib/tempRoles.js";

const router = Router();
const BOT_SNOWFLAKE = /^\d{17,20}$/;

router.use(requireBotSecret);

// Гейт за ПЛАТЕНА тикет функция по бот-пътя. Уеб-пътят (tickets.js) ползва
// requirePremium(featureKey) middleware, но там serverId е в path-а; тук е само
// :ticketId, затова резолвираме тарифата от самия тикет. Връща serverId при
// достъп, или изпраща 403 и връща null (извикващият прекратява).
async function gateTicketFeature(req, res, featureKey) {
  const ticket = await prisma.ticket.findUnique({
    where: { id: req.params.ticketId },
    select: { serverId: true },
  });
  if (!ticket) { res.status(404).json({ error: "Ticket not found" }); return null; }
  const tier = await getServerTier(ticket.serverId);
  if (!planHasFeature(tier.plan, featureKey)) {
    res.status(403).json({ error: "This action requires Premium", code: "PREMIUM_REQUIRED", feature: featureKey });
    return null;
  }
  return ticket.serverId;
}

// ─── GET /api/bot/server/:serverId ────────────────────────────────────────────
// Bot fetches server config to know which features are enabled

router.get("/server/:serverId", async (req, res, next) => {
  try {
    const server = await prisma.server.findUnique({
      where: { id: req.params.serverId },
      include: {
        panels: {
          include: {
            buttons: { include: { form: { include: { questions: { orderBy: { order: "asc" } } } } } },
          },
        },
        forms: { include: { questions: { orderBy: { order: "asc" } } } },
      },
    });

    if (!server) {
      // Auto-register server on first bot join
      return res.json({ id: req.params.serverId, isPremium: false, panels: [], forms: [] });
    }

    // Ботът гейтва функциите на server.isPremium — суровата колона може да
    // изостава от гранта (и trial). Наложи ЕФЕКТИВНИЯ tier, за да работят
    // платените функции под бота при активен безплатен White-label грант.
    // `...server` носи и grantPlan/grantUntil/grantReason — `/premium status` ги показва.
    const tier = await getServerTier(req.params.serverId);

    // Свалянето на плана трябва да СВАЛЯ и функциите. Досега тук формите и
    // панелите излизаха сурови: клиент, конфигурирал cooldown, таван на
    // подаванията, regex валидация и разклоняване, докато е плащал, продължаваше
    // да ги ползва след свалянето — гейтът стоеше само при ЗАПИС
    // (`routes/forms.js`). Ботът чете точно този отговор, значи тук е мястото,
    // където правилото или важи, или не. (Червен екип, одит 07.08.2026)
    for (const panel of server.panels || []) {
      sanitizePanelForTier(panel, tier.plan);
      withServerLogFallback(panel, server.logChannelId); // Т19
      for (const btn of panel.buttons || []) {
        sanitizeFormForTier(btn.form, tier.plan);
        // v60 — същото като в GET /panel/:id.
        if (btn.form) btn.form.ticketSettings = prepareFormTicketSettings(btn.form.ticketSettings, { plan: tier.plan, serverLogChannelId: server.logChannelId });
      }
    }
    for (const form of server.forms || []) {
      sanitizeFormForTier(form, tier.plan);
      form.ticketSettings = prepareFormTicketSettings(form.ticketSettings, { plan: tier.plan, serverLogChannelId: server.logChannelId });
    }

    res.json({ ...server, isPremium: tier.isPremium, plan: tier.plan, hasWhiteLabel: tier.hasWhiteLabel });
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/bot/server/register ───────────────────────────────────────────
// Called when bot joins a new guild

router.post("/server/register", async (req, res, next) => {
  const { id, name, icon, ownerId } = req.body;
  if (!id || !name) return res.status(400).json({ error: "id and name required" });

  try {
    // Upsert clears botRemovedAt on re-join so the server reappears in user dashboards.
    const server = await prisma.server.upsert({
      where: { id },
      create: { id, name, icon: icon || null, ownerId: ownerId || "UNKNOWN" },
      update: { name, icon: icon || null, botRemovedAt: null },
    });
    // Б17 — ботът е пак тук: резервните копия на сървъра спират да изтичат.
    // Вторично: провал тук не бива да чупи регистрацията на сървъра.
    await clearServerBackupsExpiry(id).catch((e) => console.error("[backups] срокът не падна:", e?.message));

    await writeAudit({
      actorId: ownerId || null,
      actorTag: ownerId ? undefined : "SYSTEM",
      serverId: id,
      action: "BOT_JOINED",
      targetId: id,
    });

    res.json(server);
  } catch (err) {
    next(err);
  }
});


// ─── GET /api/bot/server/:serverId/token ─────────────────────────────────────
// Returns the decrypted custom bot token for white-label bots.
// Only accessible with the bot secret — never exposed to users.

router.get("/server/:serverId/token", async (req, res, next) => {
  try {
    const server = await prisma.server.findUnique({
      where: { id: req.params.serverId },
      select: { customBotToken: true, customBotPausedAt: true },
    });

    if (!server) return res.status(404).json({ error: "Server not found" });
    // v51: спрян от админ конзолата → като без токен (ботът сваля клиента и не го вдига).
    if (server.customBotPausedAt) return res.json({ token: null, paused: true });
    // White-label bot runs only while the server holds the White-label tier
    // (getServerTier resolves own plan, active trial and the White-label grant).
    const { hasWhiteLabel } = await getServerTier(req.params.serverId);
    if (!hasWhiteLabel || !server.customBotToken) {
      return res.json({ token: null });
    }

    try {
      const token = decrypt(server.customBotToken);
      res.json({ token });
    } catch {
      // Decryption failed — token may have been stored before encryption was added
      res.json({ token: null, warning: "Token could not be decrypted — please re-enter it" });
    }
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/bot/server/:serverId/branding ──────────────────────────────────
// Брандирането на white-label бота: име + аватар, готови за прилагане.
//
// ЗАЩО СЪЩЕСТВУВА (одит 07.08.2026 — докладвано от собственика): полетата
// `customBotName`/`customBotAvatar` се ЗАПИСВАХА и се четяха САМО за брандиране
// на HTML транскрипта. Никъде — нито веднъж — не се пращаха към Discord. Тоест
// клиент плаща White-label, попълва име и снимка, интерфейсът казва „запазено“,
// а ботът в Discord си остава със старото име и аватар ЗАВИНАГИ. Главното
// обещание на тарифата не работеше.
//
// Discord приема аватара като data URI (base64), НЕ като адрес — затова
// свалянето е тук, а не в бота: сървърът вече носи втвърдения SSRF агент
// (потребителски URL, свален от НАШАТА машина, е точно тази повърхност).
router.get("/server/:serverId/branding", async (req, res, next) => {
  try {
    const server = await prisma.server.findUnique({
      where: { id: req.params.serverId },
      select: { customBotName: true, customBotAvatar: true },
    });
    if (!server) return res.status(404).json({ error: "Server not found" });

    // Брандирането е част от White-label — гейтваме на ЕФЕКТИВНИЯ tier, същия
    // източник като `/token`. Паднал план → нула брандиране.
    const { hasWhiteLabel } = await getServerTier(req.params.serverId);
    if (!hasWhiteLabel) return res.json({ name: null, avatarDataUri: null });

    let avatarDataUri = null;
    if (server.customBotAvatar) {
      try {
        const urlError = await validateWebhookUrl(server.customBotAvatar);
        if (urlError) throw new Error(urlError);
        const img = await axios.get(server.customBotAvatar, {
          responseType: "arraybuffer",
          timeout: 10_000,
          maxRedirects: 0,          // редирект може да отскочи към вътрешен адрес
          httpsAgent: ssrfSafeAgent, // проверява РЕАЛНО свързвания IP (anti-rebinding)
          maxContentLength: 8 * 1024 * 1024, // Discord таван е 10MB; 8 стигат
        });
        const type = String(img.headers["content-type"] || "").split(";")[0].trim();
        if (!["image/png", "image/jpeg", "image/gif", "image/webp"].includes(type)) {
          throw new Error(`неподдържан тип: ${type || "неизвестен"}`);
        }
        avatarDataUri = `data:${type};base64,${Buffer.from(img.data).toString("base64")}`;
      } catch (err) {
        // Свалянето е ПО ЖЕЛАНИЕ: счупен адрес не бива да спира смяната на името.
        console.warn(`[branding] ${req.params.serverId}: аватарът не се свали — ${err.message}`);
      }
    }

    res.json({ name: server.customBotName || null, avatarDataUri });
  } catch (err) {
    next(err);
  }
});

// ─── „Лепкави роли" (v45) ────────────────────────────────────────────────────
// Ролите на напусналия се пазят и се връщат, ако се присъедини отново.
//
// Разделението е нарочно: ботът решава КОИ роли са безопасни за връщане (само
// той вижда йерархията и правата в Discord), а backend-ът само пази списъка.
// Тук се пази и гейтът на настройката — сървър с изключена функция не бива да
// трупа снимки на роли изобщо (минимизация на данните, GDPR чл. 5(1)(в)).

/** Снимката на човека; с `capturedAt` — само ако е същата, която ботът е прочел. null = лош час. */
function sameSnapshot({ serverId, userId }, capturedAt) {
  if (capturedAt === undefined || capturedAt === null) return { serverId, userId };
  const at = typeof capturedAt === "string" ? new Date(capturedAt) : new Date(NaN);
  return Number.isNaN(at.getTime()) ? null : { serverId, userId, capturedAt: at };
}

// POST /api/bot/member-roles/:serverId/:userId — записва снимка при напускане
router.post("/member-roles/:serverId/:userId", async (req, res, next) => {
  const { serverId, userId } = req.params;
  const roleIds = Array.isArray(req.body?.roleIds) ? req.body.roleIds : null;
  if (!roleIds) return res.status(400).json({ error: "roleIds array required" });
  const same = sameSnapshot(req.params, req.body.capturedAt);
  if (!same) return res.status(400).json({ error: "capturedAt must be an ISO date" });

  try {
    const server = await prisma.server.findUnique({
      where: { id: serverId },
      select: { stickyRolesEnabled: true },
    });
    // Изключена функция → нищо не се пази. Отговорът е ok, за да не гърми ботът.
    if (!server?.stickyRolesEnabled) return res.json({ ok: true, skipped: "disabled" });

    // Таван: Discord позволява до 250 роли на гилдия; ограничаваме и дължината
    // на всеки ID, за да не пишем произволен обем от чужд вход.
    let clean = roleIds
      .filter((r) => typeof r === "string" && /^\d{17,20}$/.test(r))
      .slice(0, 250);

    // ВР4.3 (3.20.0): временната роля не влиза в снимката — иначе се връщаше завинаги, без срок.
    // 3.22.1: платената (и за срок) е на човека и остава, дори да е дадена и с /tr; при изтичане
    // lib/game/shopExpiry.js я вади оттук. Току-що свалена също не влиза: ботът праща списъка със закъснение.
    const now = Date.now();
    // Ботът може да праща със закъснение (не сме отговаряли): важи часът, в който човекът е излязъл (3.23.0).
    const left = typeof req.body.leftAt === "string" ? Date.parse(req.body.leftAt) : NaN;
    const leftAt = left <= now ? left : now;
    const temporary = new Set((await prisma.tempRole.findMany({ where: { serverId, userId }, select: { roleId: true } })).map((r) => r.roleId));
    const purchases = await prisma.shopPurchase.findMany({
      where: { serverId, userId, itemType: "ROLE", roleId: { in: clean }, revokedAt: null },
      select: { roleId: true, expiresAt: true },
    }) ?? [];
    const over = (p) => p.expiresAt && p.expiresAt.getTime() <= now;
    const paid = new Set(purchases.filter((p) => !over(p)).map((p) => p.roleId));
    const expired = new Set(purchases.filter(over).map((p) => p.roleId));
    clean = clean.filter((r) => paid.has(r) || (!temporary.has(r) && !expired.has(r) && !wasJustRemoved({ serverId, userId, roleId: r }, leftAt)));

    if (clean.length === 0) {
      // Член без роли: чистим стара снимка, вместо да пазим празна.
      await prisma.memberRoleSnapshot.deleteMany({ where: same });
      return res.json({ ok: true, saved: 0 });
    }
    // Остатъкът от връщане: само в същата снимка, никога нова (3.23.0).
    if (same.capturedAt) {
      const { count } = await prisma.memberRoleSnapshot.updateMany({ where: same, data: { roleIds: clean } });
      return res.json({ ok: true, saved: count ? clean.length : 0 });
    }

    await prisma.memberRoleSnapshot.upsert({
      where: { serverId_userId: { serverId, userId } },
      create: { serverId, userId, roleIds: clean, capturedAt: new Date(leftAt) },
      update: { roleIds: clean, capturedAt: new Date(leftAt) },
    });
    res.json({ ok: true, saved: clean.length });
  } catch (err) { next(err); }
});

// GET /api/bot/member-roles/:serverId/:userId — чете снимката при връщане
router.get("/member-roles/:serverId/:userId", async (req, res, next) => {
  const { serverId, userId } = req.params;
  try {
    const server = await prisma.server.findUnique({
      where: { id: serverId },
      select: { stickyRolesEnabled: true },
    });
    if (!server?.stickyRolesEnabled) return res.json({ roleIds: [], enabled: false });

    const snap = await prisma.memberRoleSnapshot.findUnique({
      where: { serverId_userId: { serverId, userId } },
      select: { roleIds: true, capturedAt: true },
    });
    res.json({ roleIds: snap?.roleIds || [], capturedAt: snap?.capturedAt || null, enabled: true });
  } catch (err) { next(err); }
});

// DELETE /api/bot/member-roles/:serverId/:userId — след успешно връщане
router.delete("/member-roles/:serverId/:userId", async (req, res, next) => {
  const same = sameSnapshot(req.params, req.query.capturedAt);
  if (!same) return res.status(400).json({ error: "capturedAt must be an ISO date" });
  try {
    await prisma.memberRoleSnapshot.deleteMany({ where: same });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ─── DELETE /api/bot/server/:serverId ─────────────────────────────────────────
// Called by bot's guildDelete event when the bot is kicked/removed from a guild.
// Soft-delete: mark botRemovedAt timestamp instead of hard-deleting so that:
//   - Stripe subscription remains intact (customer may re-invite)
//   - Payment history is preserved for audit/financial records
//   - Ticket archives stay viewable
// The server is hidden from user dashboards via botRemovedAt IS NULL filter.
// guildCreate event clears botRemovedAt on re-invite.

router.delete("/server/:serverId", async (req, res, next) => {
  try {
    const { count } = await prisma.server.updateMany({
      where: { id: req.params.serverId, botRemovedAt: null },
      data:  { botRemovedAt: new Date() },
    });
    // Бранд ботът пита при всяко свързване (Д18.15): повторното „няма го“ не бута срока на копията и не
    // пълни одита.
    if (!count) return res.json({ ok: true });
    // Б17 — резервните копия живеят още 90 дни: точно сега може да са нужни (изтрит сървър).
    await markServerBackupsExpiring(req.params.serverId).catch((e) => console.error("[backups] срокът не се сложи:", e?.message));

    await writeAudit({
      actorId: null,
      actorTag: "SYSTEM",
      serverId: req.params.serverId,
      action: "BOT_REMOVED",
      targetId: req.params.serverId,
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});


// ─── POST /api/bot/ticket/by-channel/:channelId/close-if-open ────────────────
// Called when Discord channel is deleted — closes ticket if one exists for it.
// Silently no-ops if no open ticket for this channel.

router.post("/ticket/by-channel/:channelId/close-if-open", async (req, res, next) => {
  const { reason } = req.body || {};

  try {
    const ticket = await prisma.ticket.findFirst({
      where: {
        channelId: req.params.channelId,
        status: { in: ["OPEN", "CLAIMED"] },
      },
      select: { id: true },
    });

    if (!ticket) return res.json({ ok: true, closed: false });

    // Т2: същото условно затваряне като навсякъде (одит, webhook, транскрипт).
    const r = await closeTicketIfOpen(ticket.id, {
      reason: reason || "Channel deleted",
      source: "channel_deleted",
    });
    if (!r.ok) return res.json({ ok: true, closed: false });

    res.json({ ok: true, closed: true, ticketId: ticket.id });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/bot/ticket/by-channel/:channelId ───────────────────────────────

router.get("/ticket/by-channel/:channelId", async (req, res, next) => {
  try {
    const ticket = await prisma.ticket.findFirst({
      where: { channelId: req.params.channelId, status: { notIn: ["CLOSED", "ARCHIVED"] } },
      // panel (supportRoleIds за „staff“ проверките и пълната конфигурация за
      // затваряне/escalate) се добавя долу от withSanitizedPanel.
    });
    if (!ticket) {
      // Ревю на Дискорджията (16.12.2026): затвореният тикет канал остава в Discord, а
      // декларацията казва, че логът „messages“ прескача тикет каналите. Ботът пита с
      // includeClosed=1 (utils/ticketChannel.js) и получава само id + closed — без панел и
      // без съдържание. Командите (/ticket, /rename, /escalate) не подават параметъра.
      if (req.query.includeClosed === "1") {
        const closed = await prisma.ticket.findFirst({
          where: { channelId: req.params.channelId, status: { in: ["CLOSED", "ARCHIVED"] } },
          select: { id: true },
        });
        if (closed) return res.json({ id: closed.id, closed: true });
      }
      return res.status(404).json({ error: "No active ticket for this channel" });
    }
    // Т5: пълен, изчистен по план панел (не само supportRoleIds). К2.4 — текстовите полета открити.
    res.json(publicTicket(await withSanitizedPanel(openTicket(ticket))));
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/bot/ticket/precheck?serverId&panelId&creatorId (Т12) ───────────
// Лимитът се проверява ПРЕДИ ботът да създаде Discord канал — иначе всеки отказ
// беше „създай канал, после го изтрий“ (rate limit + шум в одитния дневник).
// Авторитетната проверка остава в POST /ticket/create (advisory lock).
router.get("/ticket/precheck", async (req, res, next) => {
  const serverId = String(req.query.serverId || "");
  const creatorId = String(req.query.creatorId || "");
  const panelId = req.query.panelId ? String(req.query.panelId) : null;
  const formId = req.query.formId ? String(req.query.formId) : null;
  if (!BOT_SNOWFLAKE.test(serverId) || !BOT_SNOWFLAKE.test(creatorId)) {
    return res.status(400).json({ error: "serverId and creatorId required" });
  }
  try {
    const cfg = await ticketOpenConfig(serverId, panelId, formId);
    if (cfg.error) return res.status(404).json(cfg.error);
    const limit = await checkTicketLimits(prisma, { serverId, panelId, formId: cfg.form?.id || null, creatorId, panel: cfg.limits });
    res.json(limit);
  } catch (err) { next(err); }
});

/**
 * v60 — откъде идват лимитите и приоритетът на нов тикет: от ФОРМАТА, ако е
 * отворен от форма (docs/FORM_TICKET_SETTINGS_SPEC.md), иначе от колоните на панела.
 * formId идва от бота и не се вярва: формата трябва да е от същия сървър, да не е
 * кандидатура и да стои на бутон от ТОЗИ панел — иначе 404 FORM_NOT_FOUND.
 * `prioritySource` — откъде идва приоритетът: настройките на формата (вкл. ролите) или панелът.
 * @returns {Promise<{error?:object, panel?:object|null, form?:object|null, limits?:object|null, prioritySource?:object|null}>}
 */
async function ticketOpenConfig(serverId, panelId, formId) {
  const panel = panelId
    ? await prisma.panel.findFirst({
        where: { id: panelId, serverId },
        select: { id: true, name: true, maxOpenPerUser: true, maxOpenPerUserPanel: true, defaultPriority: true, supportRoleIds: true },
      })
    : null;
  if (panelId && !panel) return { error: { error: "Panel not found", code: "PANEL_NOT_FOUND" } };
  if (formId == null || formId === "") return { panel, form: null, limits: panel, prioritySource: panel, supportRoleIds: panel?.supportRoleIds || [] };
  const form = panel && typeof formId === "string" && formId.length <= 64
    ? await prisma.form.findFirst({
        where: { id: formId, serverId, isApplication: false, panelButtons: { some: { panelId: panel.id } } },
        select: { id: true, name: true, ticketSettings: true },
      })
    : null;
  if (!form) return { error: { error: "Form not found", code: "FORM_NOT_FOUND" } };
  const s = normalizeTicketSettings(form.ticketSettings);
  return {
    panel, form,
    // К10: ролите на формата са САМО нейните (без наследяване от панела).
    supportRoleIds: s.supportRoleIds,
    limits: { name: form.name, maxOpenPerUser: s.maxOpenPerUser, maxOpenPerUserPanel: s.maxOpenPerUserPanel },
    prioritySource: s,
  };
}

// ─── POST /api/bot/ticket/create ─────────────────────────────────────────────
// Bot creates a ticket record after creating the Discord channel.
// Handles: maxOpenPerUser enforcement and round-robin assignment.

router.post("/ticket/create", async (req, res, next) => {
  // creatorRoleIds — ролите на човека в Discord; приоритетът по тях се смята ТУК (3.24.0), не в бота.
  const { serverId, panelId, creatorId, channelId, formId, creatorRoleIds } = req.body;

  if (typeof serverId !== "string" || typeof creatorId !== "string" || !serverId || !creatorId) {
    return res.status(400).json({ error: "serverId and creatorId are required" });
  }

  try {
    // Скоуп по serverId: panelId и formId идват от тялото и не се вярват (изолация).
    // v60: тикет от форма взима лимитите и приоритета от формата.
    const cfg = await ticketOpenConfig(serverId, panelId || null, formId ?? null);
    if (cfg.error) return res.status(404).json(cfg.error);
    const limits = cfg.limits;
    const openFormId = cfg.form?.id || null;

    // ── 1. Лимити на отворени тикети (сървър + панел/форма) ─────────────────
    const refuse = (limit) => res.status(429).json({
      error: limit.code === "PANEL_LIMIT_REACHED"
        ? `You already have ${limit.count} open ticket(s) for panel "${limit.panelName}".`
        : `You already have ${limit.count} open ticket(s). Please wait for them to be resolved before opening a new one.`,
      code: limit.code,
      count: limit.count,
      max: limit.max,
    });
    const limit = await checkTicketLimits(prisma, { serverId, panelId, formId: openFormId, creatorId, panel: limits });
    if (!limit.allowed) return refuse(limit);

    // ── 2. Round-robin assignment (Premium) ────────────────────────────────
    const botToken = process.env.BOT_TOKEN;
    const assigneeId = await pickNextAssignee(serverId, botToken, { supportRoleIds: cfg.supportRoleIds || [] });

    // ── 3. Atomic counter increment + ticket create (v1.5) ──────────────────
    // Use a transaction to ensure counter is never duplicated under concurrency.
    let ticket, updatedPanel;
    try {
      [ticket, updatedPanel] = await prisma.$transaction(async (tx) => {
      // Race-safe open-limit: the count above is a fast path — two concurrent
      // panel clicks could both pass it. Take a per-(server,user) advisory lock
      // so concurrent creates serialize, then re-count inside the lock (the lock
      // is held until this tx commits, so the waiter sees the committed ticket).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${serverId + ":" + creatorId}))`;
      // Същата проверка като горе, вътре в ключалката: и лимитът на сървъра, и този на панела/формата.
      const again = await checkTicketLimits(tx, { serverId, panelId, formId: openFormId, creatorId, panel: limits });
      if (!again.allowed) throw Object.assign(new Error(again.code), { limit: again });
      // `tickets.creatorId` и `tickets.assigneeId` сочат към `users` с истински
      // външен ключ, а и двете ID-та идват от Discord. Член, който никога не е
      // влизал в таблото (тоест мнозинството), иначе НЕ МОЖЕ да отвори тикет.
      // Stub-ът е в СЪЩАТА транзакция — откат не оставя сирак.
      await ensureUserStubs(tx, [creatorId, assigneeId]);

      let nextNumber = null;
      if (panelId) {
        const bumped = await tx.panel.update({
          where: { id: panelId },
          data: { ticketCounter: { increment: 1 } },
          select: { ticketCounter: true, counterPadding: true },
        });
        nextNumber = bumped.ticketCounter;
      }
      const created = await tx.ticket.create({
        data: {
          serverId,
          panelId: panelId || null,
          formId: openFormId,
          creatorId,
          channelId: channelId || null,
          status: assigneeId ? "CLAIMED" : "OPEN",
          assigneeId: assigneeId || null,
          priority: priorityForRoles(cfg.prioritySource, creatorRoleIds),
          number: nextNumber,
          lastActivityAt: new Date(),
        },
    });
      return [created, { ticketCounter: nextNumber }];
    });
    } catch (e) {
      if (e.limit) return refuse(e.limit);
      throw e;
    }

    const serverTicketCount = await prisma.ticket.count({ where: { serverId } });

    res.json({
      ...ticket,
      assigneeId,
      ticketCount: serverTicketCount,
      number: ticket.number,
    });

    // А2: webhook TICKET_OPEN на всеки път на отваряне (бутон, меню, форма, /new).
    fireWebhooks(serverId, "TICKET_OPEN", {
      ticketId: ticket.id,
      number: ticket.number,
      creatorId,
      panelId: panelId || null,
      formId: openFormId,
      channelId: channelId || null,
    })?.catch?.(() => {});

    // Notify the assigned staff member asynchronously
    if (assigneeId) {
      import("../services/botNotifier.js").then(({ notifyBot }) => {
        notifyBot("TICKET_ASSIGNED", { serverId, channelId: channelId || null, assigneeId, ticketId: ticket.id });
    });
    }
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/bot/ticket/:ticketId/message ───────────────────────────────────
// Bot logs a message to the ticket transcript

router.post("/ticket/:ticketId/message", async (req, res, next) => {
  const { authorId, authorTag, content, attachments, messageId } = req.body;

  if (!authorId || !authorTag) {
    return res.status(400).json({ error: "authorId and authorTag are required" });
  }

  try {
    // К2.3 — текстът и всеки адрес на файл се записват запечатани; content се реже ПРЕДИ запечатването.
    const message = await prisma.ticketMessage.create({
      data: {
        ticketId: req.params.ticketId,
        authorId,
        authorTag,
        content: sealText(String(content || "").slice(0, 4000)),
        attachments: Array.isArray(attachments) ? attachments.filter((a) => typeof a === "string" && a).map((a) => sealText(a)) : [],
        // v36 — без Discord ID-то не можем да намерим реда при редакция/изтриване.
        messageId: messageId || null,
      },
    });

    // v31 — SLA first-response marker. Приближение: първото съобщение от
    // НЕ-създателя на тикета се брои за "първи отговор" (не различаваме
    // staff от друг потребител, добавен по-късно в канала — известно
    // ограничение, приемливо за целите на SLA известяването).
    const ticketForSla = await prisma.ticket.findUnique({
      where: { id: req.params.ticketId },
      select: { creatorId: true, firstResponseAt: true },
    });
    if (ticketForSla) {
      const firstResponse =
        !ticketForSla.firstResponseAt && authorId !== ticketForSla.creatorId;
      // `lastActivityAt` се вдига при ВСЯКО съобщение.
      //
      // Досега се пипаше само при създаване, claim/unclaim и смяна на приоритет
      // — а авто-затварянето по неактивност (scheduler.js) съди точно по него.
      // Резултат: тикет, в който хората активно си пишат, се брои за „мъртъв“ и
      // Premium функцията го затваря НАСРЕД разговора. Точно обратното на това,
      // за което клиентът плаща. (Одит 07.08.2026)
      await prisma.ticket
        .update({
          where: { id: req.params.ticketId },
          data: {
            lastActivityAt: new Date(),
            ...(firstResponse && { firstResponseAt: new Date() }),
          },
        })
        .catch(() => {});
    }

    // Ботът не вижда разлика: връщаме открития текст, не шифротекста.
    res.json(openTicketMessages({ messages: [message] }).messages[0]);
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/bot/ticket/:ticketId/close ────────────────────────────────────
// Bot closes a ticket (from slash command in Discord)

router.post("/ticket/:ticketId/close", async (req, res, next) => {
  const { closedById, closedByName, reason, serverId, inactiveBeforeMs, source } = req.body || {};

  try {
    // Т2: условно затваряне (`status in OPEN, CLAIMED`; при неактивност и
    // `lastActivityAt < cutoff`). Две едновременни затваряния → едно успява.
    const inactiveBefore = Number.isFinite(Number(inactiveBeforeMs)) && Number(inactiveBeforeMs) > 0
      ? new Date(Number(inactiveBeforeMs))
      : null;
    const r = await closeTicketIfOpen(req.params.ticketId, {
      serverId: typeof serverId === "string" ? serverId : undefined,
      closedById: closedById || null,
      closedByName,
      reason,
      inactiveBefore,
      source: inactiveBefore ? "inactivity" : (["creator_left", "channel_deleted"].includes(source) ? source : "manual"),
    });
    if (!r.ok) {
      if (r.code === "NOT_FOUND") return res.status(404).json({ error: "Ticket not found", code: r.code });
      return res.status(409).json({
        error: r.code === "ACTIVE_AGAIN" ? "Ticket has new activity" : "Ticket is already closed",
        code: r.code,
      });
    }
    const { ticket, archiveUrl } = r;
    const base = archiveBase(req);

    // Изчистеният по план панел — ботът затваря по НЕГО (ЛС, оценка, лог, категория).
    // v60: тикет от форма — по настройките на формата (транскрипт, ЛС, оценка, категория).
    // 3.12.1: обсъждане на кандидатура — по екипа на формата (кой остава да вижда канала).
    const panel = await loadTicketPanel(ticket);

    console.log(`[ticket:close] Saved transcript for ${ticket.id}, source=${source || "manual"}`);

    res.json({
      ...publicTicket(ticket), // без транскрипта и токена му; кандидатурата е махната в ticketClose.js
      panel,
      archiveUrl,
      fullArchiveUrl: base ? `${base}${archiveUrl}` : archiveUrl,
      transcriptChannelId: panel?.transcriptChannelId || ticket.server?.archiveChannelId || null,
    });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/bot/ticket/:ticketId (v1.5) ─────────────────────────────────────
// Lightweight lookup for bot interaction handlers — includes panel config.

router.get("/ticket/:ticketId", async (req, res, next) => {
  try {
    const ticket = await prisma.ticket.findUnique({
      where: { id: req.params.ticketId },
    });
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    // Т5: същият изчистен по план панел като `by-channel` (преди: суров панел).
    // К2.4 — feedbackComment/closeReason към бота са открити.
    res.json(publicTicket(await withSanitizedPanel(openTicket(ticket))));
  } catch (err) { next(err); }
});

// ─── POST /api/bot/ticket/:ticketId/claim (v1.5 — rewired) ───────────────────

router.post("/ticket/:ticketId/claim", async (req, res, next) => {
  const { userId } = req.body || {};
  try {
    if (!(await gateTicketFeature(req, res, "ticket.claim"))) return;
    // `tickets.assigneeId` е външен ключ към `users`. Персонал, който работи
    // само през Discord и никога не е отварял таблото, иначе не може да поеме
    // тикет — точно хората, които го правят най-често.
    await ensureUserStub(prisma, userId);
    // Т4: claim САМО на OPEN тикет (условен запис). Затворен тикет не става
    // CLAIMED (брои се в лимитите, SLA и авто-затварянето), а чужд claim не се краде.
    const won = await prisma.ticket.updateMany({
      where: { id: req.params.ticketId, status: "OPEN" },
      data: { assigneeId: userId, status: "CLAIMED", lastActivityAt: new Date() },
    });
    if (won.count === 0) {
      const cur = await prisma.ticket.findUnique({
        where: { id: req.params.ticketId },
        select: { status: true, assigneeId: true },
      });
      if (!cur) return res.status(404).json({ error: "Ticket not found" });
      if (cur.status === "CLAIMED") {
        return res.status(409).json({
          error: "Ticket is already claimed", code: "ALREADY_CLAIMED", assigneeId: cur.assigneeId,
        });
      }
      return res.status(409).json({ error: "Ticket is not open", code: "NOT_OPEN", status: cur.status });
    }
    res.json(openTicket(await prisma.ticket.findUnique({ where: { id: req.params.ticketId }, select: TICKET_COLUMNS })));
  } catch (err) { next(err); }
});

// ─── POST /api/bot/ticket/:ticketId/unclaim ──────────────────────────────────

router.post("/ticket/:ticketId/unclaim", async (req, res, next) => {
  try {
    // Само CLAIMED → OPEN: иначе unclaim „съживяваше“ затворен тикет.
    const won = await prisma.ticket.updateMany({
      where: { id: req.params.ticketId, status: "CLAIMED" },
      data: { assigneeId: null, status: "OPEN", lastActivityAt: new Date() },
    });
    if (won.count === 0) {
      const cur = await prisma.ticket.findUnique({ where: { id: req.params.ticketId }, select: { status: true } });
      if (!cur) return res.status(404).json({ error: "Ticket not found" });
      return res.status(409).json({ error: "Ticket is not claimed", code: "NOT_CLAIMED", status: cur.status });
    }
    res.json(openTicket(await prisma.ticket.findUnique({ where: { id: req.params.ticketId }, select: TICKET_COLUMNS })));
  } catch (err) { next(err); }
});

// ─── PATCH /api/bot/ticket/:ticketId/priority (v30) ───────────────────────────
// Bot sets a ticket's priority from `/ticket priority`. Staff-only check
// happens bot-side (same pattern as /ticket close/claim) before this call;
// the enum is still re-validated server-side — never trust the client value.

const TICKET_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"];

router.patch("/ticket/:ticketId/priority", async (req, res, next) => {
  const { priority, actorId } = req.body;
  if (!TICKET_PRIORITIES.includes(priority)) {
    return res.status(400).json({ error: `priority must be one of ${TICKET_PRIORITIES.join(", ")}` });
  }
  try {
    const existing = await prisma.ticket.findUnique({
      where: { id: req.params.ticketId },
      select: { id: true, serverId: true, priority: true },
    });
    if (!existing) return res.status(404).json({ error: "Ticket not found" });
    // `changed`: ботът тагва ролите на приоритета само когато точно тази команда го е сменила (3.24.1).
    const saved = await setTicketPriority(existing, priority, { actorId: actorId || null, via: "discord" });
    if (!saved) return res.status(409).json({ error: "This ticket is closed.", code: "TICKET_NOT_OPEN" });
    const updated = await prisma.ticket.findUnique({ where: { id: existing.id } });
    res.json({ ...publicTicket(openTicket(updated)), changed: saved.changed });
  } catch (err) { next(err); }
});

// ─── POST /api/bot/ticket/:ticketId/reopen (v1.5) ────────────────────────────

router.post("/ticket/:ticketId/reopen", async (req, res, next) => {
  const { reopenerId } = req.body || {};
  try {
    const existing = await prisma.ticket.findUnique({
      where: { id: req.params.ticketId },
      select: { status: true, serverId: true },
    });
    if (!existing) return res.status(404).json({ error: "Ticket not found" });

    // Условно: само CLOSED → OPEN (две едновременни отваряния дават едно).
    const won = await prisma.ticket.updateMany({
      where: { id: req.params.ticketId, status: "CLOSED" },
      data: {
        status: "OPEN",
        reopenedAt: new Date(),
        reopenCount: { increment: 1 },
        closedAt: null,
        // 3.18.4: отвореният наново тикет вече не е „затворен от“ никого (транскриптът по заявка
        // иначе казваше „Closed by …“ до следващото затваряне — ревю на Кодаджията).
        closedById: null,
        lastActivityAt: new Date(),
      },
    });
    if (won.count === 0) {
      return res.status(409).json({ error: "Only closed tickets can be reopened", code: "NOT_CLOSED" });
    }
    // Изчистен от метлата тикет (маркер вместо транскрипт), отворен наново: новият разговор
    // трябва да може да вземе транскрипт — иначе условният запис в /transcript връща 410 до
    // следващото затваряне. Само при OPEN: метлата пипа единствено CLOSED/ARCHIVED, затова
    // няма с какво да се състезава (финално ревю на 3.17.0, Кодаджията KB1).
    await prisma.ticket.updateMany({
      where: { id: req.params.ticketId, status: "OPEN", archiveHtml: { startsWith: RETENTION_MARKER_PREFIX } },
      data: { archiveHtml: null },
    });
    const updated = await prisma.ticket.findUnique({ where: { id: req.params.ticketId } });

    await writeAudit({
      actorId: reopenerId || null,
      actorTag: reopenerId ? undefined : "SYSTEM",
      serverId: existing.serverId,
      action: "TICKET_REOPENED",
      targetId: req.params.ticketId,
    });

    // А2: webhook на всеки път на отваряне наново.
    fireWebhooks(existing.serverId, "TICKET_REOPEN", {
      ticketId: updated?.id ?? req.params.ticketId,
      number: updated?.number ?? null,
      creatorId: updated?.creatorId ?? null,
      reopenedBy: reopenerId || null,
    })?.catch?.(() => {});

    res.json(publicTicket(openTicket(updated)));
  } catch (err) { next(err); }
});

// ─── POST /api/bot/ticket/:ticketId/delete (v1.5) ────────────────────────────
// Soft-delete: marks ticket as ARCHIVED, preserves archiveHtml + archiveUrl
// forever so transcript remains accessible even after Discord channel is deleted.
// The Discord channel itself is deleted separately by the bot (interactionCreate).

router.post("/ticket/:ticketId/delete", async (req, res, next) => {
  const { deleterId } = req.body;
  try {
    const existing = await prisma.ticket.findUnique({
      where: { id: req.params.ticketId },
      select: { serverId: true, status: true, archiveToken: true },
    });
    if (!existing) return res.status(404).json({ error: "Ticket not found" });

    const token = await ensureArchiveToken(req.params.ticketId, existing.archiveToken);
    const archiveUrl = tokenizedArchiveUrl(req.params.ticketId, token);

    await writeAudit({
      actorId: deleterId || null,
      actorTag: deleterId ? undefined : "SYSTEM",
      serverId: existing.serverId,
      action: "TICKET_DELETED",
      targetId: req.params.ticketId,
    });

    // Soft-delete: ARCHIVED status keeps the row + transcript forever.
    // channelId is cleared since the Discord channel will be deleted.
    //
    // Ако транскрипт още няма, се генерира сега от записаните съобщения (тикет, изтрит без
    // нормално затваряне). Четене и запис под общата заключалка с изтриването по искане
    // (lib/transcriptLock.js). Заварен транскрипт НЕ се записва обратно: прочетен преди
    // изтриването, той би върнал името върху вече регенерирания (ревю на Кодаджията
    // 16.12.2026). Само новогенерираният се шифрира — заварен вече е във формата при покой.
    const archived = {
      status: "ARCHIVED",
      channelId: null,
      closedAt: existing.status === "CLOSED" ? undefined : new Date(),
      archiveUrl,
    };
    try {
      await withTranscriptLock(async (tx) => {
        const cur = await tx.ticket.findUnique({ where: { id: req.params.ticketId }, select: { archiveHtml: true } });
        let generated = null;
        if (cur && !cur.archiveHtml) {
          const fullTicket = await tx.ticket.findUnique({
            where: { id: req.params.ticketId },
            include: TRANSCRIPT_INCLUDE,
          });
          // К2.4 — генераторът получава открит текст (съобщенията при покой са запечатани).
          if (fullTicket) generated = generateHtmlTranscript(openTicket(fullTicket));
        }
        await tx.ticket.update({ where: { id: req.params.ticketId }, data: { ...archived } });
        // Новият транскрипт — само ако още е празен: метлата може да е записала маркера и
        // изтрила съобщенията след прочита (финално ревю на 3.17.0, Разбивача RB2).
        if (generated) {
          await tx.ticket.updateMany({ where: { id: req.params.ticketId, archiveHtml: null }, data: { archiveHtml: sealTranscript(generated) } });
        }
      });
    } catch (err) {
      if (!isLockTimeout(err)) throw err;
      // Изтриване по искане държи заключалката: архивираме БЕЗ да генерираме транскрипт (ботът
      // трие канала — тикетът не бива да остане с несъществуващ канал). Липсващ транскрипт се
      // генерира по-късно под заключалката: архивът при първо отваряне или нощната задача.
      console.warn(`[ticket:delete] ${req.params.ticketId}: транскриптът се отлага — изтриване по искане държи заключалката`);
      await prisma.ticket.update({ where: { id: req.params.ticketId }, data: { ...archived } });
    }

    // А2: webhook на всеки път на изтриване.
    fireWebhooks(existing.serverId, "TICKET_DELETE", {
      ticketId: req.params.ticketId,
      deletedBy: deleterId || null,
    })?.catch?.(() => {});

    res.json({ ok: true, archived: true });
  } catch (err) { next(err); }
});

// ─── POST /api/bot/ticket/:ticketId/transcript (v1.5) ────────────────────────
// Regenerate HTML transcript on demand. Returns archive URL if available.

router.post("/ticket/:ticketId/transcript", async (req, res, next) => {
  try {
    const exists = await prisma.ticket.findUnique({ where: { id: req.params.ticketId }, select: { id: true, archiveToken: true } });
    if (!exists) return res.status(404).json({ error: "Ticket not found" });
    const token = await ensureArchiveToken(exists.id, exists.archiveToken);

    // Четене и запис под общата заключалка с изтриването по искане (lib/transcriptLock.js).
    // Метлата за срока не взима заключалката — затова записът е условен: изчистен от срока
    // транскрипт не се връща от стария прочит (финално ревю на 3.17.0, Разбивача RB2).
    const result = await withTranscriptLock(async (tx) => {
      const t = await tx.ticket.findUnique({
        where: { id: req.params.ticketId },
        include: TRANSCRIPT_INCLUDE,
      });
      if (!t) return null;
      const r = await tx.ticket.updateMany({
        where: { id: t.id, ...notClearedByRetention() },
        data: { archiveHtml: sealTranscript(generateHtmlTranscript(openTicket(t))), archiveUrl: tokenizedArchiveUrl(t.id, token) },
      });
      return { ticket: t, cleared: r.count === 0 };
    });
    if (!result) return res.status(404).json({ error: "Ticket not found" });
    if (result.cleared) return res.status(410).json({ error: "The transcript was removed at the end of the retention period", code: "TRANSCRIPT_CLEARED" });
    const { ticket } = result;

    const url = `${process.env.FRONTEND_URL || ""}${tokenizedArchiveUrl(ticket.id, token)}`;
    res.json({ ok: true, url });
  } catch (err) { next(err); }
});

// ─── POST /api/bot/ticket/:ticketId/feedback (v1.5) ──────────────────────────

router.post("/ticket/:ticketId/feedback", async (req, res, next) => {
  const { rating, comment, userId } = req.body;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: "rating must be an integer between 1 and 5" });
  }
  try {
    const ticket = await prisma.ticket.findUnique({
      where: { id: req.params.ticketId },
      select: { creatorId: true, serverId: true },
    });
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    if (userId && ticket.creatorId !== userId) {
      return res.status(403).json({ error: "Only the ticket creator can leave feedback" });
    }

    const updated = await prisma.ticket.update({
      where: { id: req.params.ticketId },
      data: {
        feedbackRating: rating,
        // К2.2 — коментарът се пази запечатан; празният остава null.
        feedbackComment: sealText(comment ? String(comment) : null),
        feedbackAt: new Date(),
      },
    });
    res.json(publicTicket(openTicket(updated)));
  } catch (err) { next(err); }
});

// ─── POST /api/bot/ticket/:ticketId/rename (v1.5) ────────────────────────────

router.post("/ticket/:ticketId/rename", async (req, res, next) => {
  const { newName, actorId } = req.body;
  if (!newName) return res.status(400).json({ error: "newName required" });
  try {
    if (!(await gateTicketFeature(req, res, "ticket.rename"))) return;
    const existing = await prisma.ticket.findUnique({
      where: { id: req.params.ticketId },
      select: { channelId: true, serverId: true },
    });
    if (!existing) return res.status(404).json({ error: "Ticket not found" });

    const updated = await prisma.ticket.update({
      where: { id: req.params.ticketId },
      data: { renamedFrom: newName, lastActivityAt: new Date() },
    });

    await writeAudit({
      actorId: actorId || null,
      serverId: existing.serverId,
      action: "TICKET_RENAMED",
      targetId: req.params.ticketId,
      metadata: { newName },
    });

    res.json(publicTicket(openTicket(updated)));
  } catch (err) { next(err); }
});

// ─── GET /api/bot/panel/:panelId (v1.5 — augmented with v1.5 fields) ─────────
// Already exists below, but the new one returns full config including v1.5 fields

// ─── POST /api/bot/ticket/:ticketId/escalate (v1.6) ──────────────────────────
// Move a ticket to a different panel. Keeps all history.

router.post("/ticket/:ticketId/escalate", async (req, res, next) => {
  const { newPanelId, actorId, reason } = req.body;
  if (!newPanelId) return res.status(400).json({ error: "newPanelId required" });

  try {
    if (!(await gateTicketFeature(req, res, "ticket.escalate"))) return;
    const ticket = await prisma.ticket.findUnique({
      where: { id: req.params.ticketId },
      select: { serverId: true, status: true, panelId: true, formId: true, movedCategoryId: true },
    });
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    // Затворен тикет не се ескалира (3.24.1): каналът би излязъл от затворените с нов екип, а тикетът — не.
    if (!ACTIVE_TICKET.includes(ticket.status)) return res.status(409).json({ error: "This ticket is closed.", code: "TICKET_NOT_OPEN" });

    const newPanel = await prisma.panel.findUnique({
      where: { id: newPanelId },
      select: { serverId: true },
    });
    if (!newPanel) return res.status(404).json({ error: "Target panel not found" });
    if (newPanel.serverId !== ticket.serverId) {
      return res.status(400).json({ error: "Cannot escalate to a panel in a different server" });
    }

    // v60: тикетът минава ИЗЦЯЛО под новия панел — formId се чисти, иначе ролите и
    // каналите пак биха идвали от формата на стария панел. Преместен тикет, който се връща в
    // собствения си панел (v73), остава на своята форма.
    // Условно по прочетеното: таблото може да мести същия тикет в този момент (P2025 = няма такъв ред).
    const { panelId, formId, movedCategoryId } = ticket;
    const updated = await prisma.ticket.update({
      where: { id: req.params.ticketId, status: { in: ACTIVE_TICKET }, panelId, formId, movedCategoryId },
      data: { panelId: newPanelId, formId: newPanelId === ticket.panelId ? ticket.formId : null, ...CLEAR_MOVE, lastActivityAt: new Date() },
    }).catch((err) => { if (err?.code === "P2025") return null; throw err; });
    if (!updated) return res.status(409).json({ error: "The ticket was moved by someone else.", code: "MOVED_ELSEWHERE" });

    await writeAudit({
      actorId: actorId || null,
      serverId: ticket.serverId,
      action: "TICKET_ESCALATED",
      targetId: req.params.ticketId,
      // Причината при /escalate е свободен текст на човек и живее САМО тук → запечатана (sealText), не открита.
      metadata: { fromPanelId: ticket.panelId, toPanelId: newPanelId, hasReason: Boolean(reason), reason: sealText(reason ? String(reason) : null) },
    });

    res.json(publicTicket(openTicket(updated)));
  } catch (err) { next(err); }
});

// ─── /ticket move (3.24.0, docs/TICKET_MOVE_PRIORITY_SPEC.md) ────────────────
// Тикетът се търси в сървъра, от който е командата; отговаря null, ако вече е отговорено с отказ.
async function movableTicket(req, res, serverId) {
  const ticket = BOT_SNOWFLAKE.test(String(serverId || ""))
    ? await prisma.ticket.findFirst({
        where: { id: req.params.ticketId, serverId: String(serverId) },
        select: { id: true, serverId: true, status: true, panelId: true, formId: true, applicationId: true, movedCategoryId: true, teamRoleIds: true },
      })
    : null;
  if (!ticket) { res.status(404).json({ error: "Ticket not found", code: "NOT_FOUND" }); return null; }
  if (!ACTIVE_TICKET.includes(ticket.status)) { res.status(409).json({ error: "This ticket is closed.", code: "TICKET_NOT_OPEN" }); return null; }
  return (await gateTicketFeature(req, res, "ticket.escalate")) ? ticket : null;
}

// Преди местенето: Premium и отворен тикет. Каналът се мести първо в Discord, затова отказът идва тук.
router.get("/ticket/:ticketId/move-check", async (req, res, next) => {
  try {
    if (await movableTicket(req, res, req.query.serverId)) res.json({ ok: true });
  } catch (err) { next(err); }
});

// След местенето: ботът казва кои роли имат достъп от новата категория; екипа го решава бекендът.
router.post("/ticket/:ticketId/moved", async (req, res, next) => {
  const move = ticketMoveSchema.safeParse(req.body);
  if (!move.success) return res.status(400).json({ error: "Invalid move", code: "INVALID_MOVE" });
  try {
    const ticket = await movableTicket(req, res, req.body.serverId);
    if (!ticket) return;
    const { teamRoleIds, refused } = await recordTicketMove(ticket, move.data, { actorId: req.body.actorId || null });
    if (refused === "closed") return res.status(409).json({ error: "This ticket is closed.", code: "TICKET_NOT_OPEN" });
    if (refused) return res.status(409).json({ error: "The ticket was moved by someone else.", code: "MOVED_ELSEWHERE" });
    res.json({ teamRoleIds });
  } catch (err) { next(err); }
});

// Махнат или върнат отворил (3.24.2, М41–М44): ботът го записва, ПРЕДИ да пипне Discord.
router.post("/ticket/:ticketId/opener", async (req, res, next) => {
  const body = openerMarkSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Invalid request", code: "INVALID" });
  const ticket = { id: req.params.ticketId, serverId: body.data.serverId };
  try {
    if (await setOpenerRemoved(ticket, body.data.removed)) return res.json({ ok: true });
    if (await prisma.ticket.count({ where: ticket })) return res.status(409).json({ error: "This ticket is closed.", code: "TICKET_NOT_OPEN" });
    res.status(404).json({ error: "Ticket not found", code: "NOT_FOUND" });
  } catch (err) { next(err); }
});

// ─── GET /api/bot/guild/:guildId/panels (v1.6) ───────────────────────────────
// Simple panel list for autocomplete in /new and /escalate commands.

router.get("/guild/:guildId/panels", async (req, res, next) => {
  try {
    const panels = await prisma.panel.findMany({
      where: { serverId: req.params.guildId },
      select: {
        id: true, name: true,
        categoryOpenId: true, categoryId: true,
        supportRoleIds: true,
        counterPadding: true,
        channelNamePrefix: true,
      },
      orderBy: { name: "asc" },
    });
    res.json(panels);
  } catch (err) { next(err); }
});

// ─── POST /api/bot/application/submit ────────────────────────────────────────

router.post("/application/submit", async (req, res, next) => {
  try {
    // Правилата на формата (затворена · cooldown · таван на подаванията) живеят
    // в ЕДИН модул и важат за ВСЕКИ път. Досега тук стоеше гол `create` без нито
    // една проверка — а формата се попълва ПРЕЗ БОТА, значи единственият реален
    // път беше и единственият незащитен: „максимум 1 кандидатура“ и cooldown-ът
    // (Premium функция) не правеха нищо, а затворена форма продължаваше да
    // приема. (Одит 07.08.2026)
    const r = await submitApplication(req.body);
    if (!r.ok) {
      return res.status(r.status).json({
        error: r.error,
        ...(r.code && { code: r.code }),
        ...(r.remainingSeconds != null && { remainingSeconds: r.remainingSeconds }),
    });
    }
    // Формата на отговора остава каквато ботът вече чака (`application`), плюс
    // `pingRoleIds` — същото като по уеб пътя.
    res.json({ ...r.application, pingRoleIds: r.pingRoleIds });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/bot/user/:userId/blacklisted ────────────────────────────────────

router.get("/user/:userId/blacklisted", async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.params.userId },
      select: BLACKLIST_SELECT,
    });
    res.json({ blacklisted: isBlacklistActive(user) });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/bot/user/:userId/open-tickets/:guildId (v1.5) ──────────────────
// Used by guildMemberRemove event to find tickets that may need auto-close

router.get("/user/:userId/open-tickets/:guildId", async (req, res, next) => {
  try {
    const tickets = await prisma.ticket.findMany({
      where: {
        serverId: req.params.guildId,
        creatorId: req.params.userId,
        status: { in: ["OPEN", "CLAIMED"] },
      },
      // QT2 (К2.4): само нужното на guildMemberRemove (id, channelId, panel) — пълен ред
      // би върнал запечатаните closeReason/feedbackComment и archiveHtml към бота.
      select: {
        id: true,
        channelId: true,
        formId: true,
        panel: { select: { autoCloseOnLeave: true, counterPadding: true } },
        form: { select: { ticketSettings: true } },
      },
    });
    // v60: тикет от форма — по настройките на формата.
    for (const t of tickets) {
      if (t.formId && t.form) {
        const s = normalizeTicketSettings(t.form.ticketSettings);
        t.panel = { ...(t.panel || {}), autoCloseOnLeave: s.autoCloseOnLeave, counterPadding: s.counterPadding };
      }
      delete t.form;
    }
    // autoCloseOnLeave е premium — ботът затваря тикета, когато създателят
    // напусне. Без tier проверка запазеният флаг работеше на free сървър.
    const tier = await getServerTier(req.params.guildId);
    if (!planHasFeature(tier.plan, "panel.autoCloseOnLeave")) {
      for (const t of tickets) if (t.panel) t.panel.autoCloseOnLeave = false;
    }
    res.json(tickets);
  } catch (err) { next(err); }
});

// ─── GET /api/bot/panel/:panelId?serverId= ───────────────────────────────────
// serverId е ЗАДЪЛЖИТЕЛЕН и търсенето е по (id, serverId). Без него `/panel spawn`
// приемаше свободно въведен id: панелът на чужд сървър (id-то се вижда в
// custom_id на бутоните му) се публикуваше у нападателя, а записът му се
// презаписваше (червен екип, 10.10.2026). Чужд id → 404, както несъществуващ.
router.get("/panel/:panelId", async (req, res, next) => {
  const serverId = String(req.query.serverId || "");
  if (!BOT_SNOWFLAKE.test(serverId)) return res.status(400).json({ error: "serverId required" });
  try {
    const panel = await prisma.panel.findFirst({
      where: { id: req.params.panelId, serverId },
      include: {
        buttons: { include: { form: { include: { questions: { orderBy: { order: "asc" } } } } } },
        server: { select: { id: true, isPremium: true, logChannelId: true } },
      },
    });
    if (!panel) return res.status(404).json({ error: "Panel not found" });
    // Ефективен tier (грант/trial не са в суровата колона) — панелните
    // функции се гейтват на panel.server.isPremium.
    // `null` = НЕ знаем плана (сървърът не е резолвнат). Различава се от "free":
    // с "free" по подразбиране един неуспял резолв би ОКАСТРИЛ панелите на
    // платен клиент. Санитизация се прави само при ЗНАЕН план.
    let effectivePlan = null;
    if (panel.server?.id) {
      const tier = await getServerTier(panel.server.id);
      effectivePlan = tier.plan;
      panel.server.isPremium = tier.isPremium;
      // Нулирай premium полетата, които планът не покрива — иначе ботът
      // изпълнява запазените стойности (DM при отваряне, observer роли, SLA,
      // авто-затваряне) на сървър, който вече не плаща за тях.
      sanitizePanelForTier(panel, effectivePlan);
      // Формите ЗАД бутоните също. Санитизираше се само панелът, а това е
      // ГОРЕЩИЯТ път: ботът чете оттук точно преди да покаже формата, значи
      // `validationRegex` и условното разклоняване (платени функции) работеха
      // на свален план. (Червен екип, кръг 2, 07.08.2026)
      for (const btn of panel.buttons || []) sanitizeFormForTier(btn.form, effectivePlan);
    }
    withServerLogFallback(panel, panel.server?.logChannelId); // Т19
    // v60 — настройките на тикета от всяка форма: нормализирани, изчистени по плана
    // (само при ЗНАЕН план) и с резервния лог канал. Ботът само ги слага отгоре.
    const prepForms = (p) => {
      for (const btn of p.buttons || []) {
        if (btn.form) btn.form.ticketSettings = prepareFormTicketSettings(btn.form.ticketSettings, { plan: effectivePlan, serverLogChannelId: panel.server?.logChannelId });
      }
    };
    prepForms(panel);

    // Групово съобщение: няколко панела делят един messageId. Редакцията на
    // ЕДИН панел трябва да пресглоби ЦЯЛОТО съобщение, иначе останалите
    // изчезват от него.
    // ВАЖНО: само по ИЗРИЧНА заявка (?siblings=1). Този маршрут е и на ГОРЕЩИЯ
    // път — вика се при всеки клик на бутон/меню, преди 3-секундния ack бюджет
    // на Discord. Безусловната втора заявка там е чиста загуба.
    if (req.query.siblings === "1" && panel.channelId && panel.messageId) {
      const siblings = await prisma.panel.findMany({
        where: { serverId, channelId: panel.channelId, messageId: panel.messageId },
        include: { buttons: { include: { form: { include: { questions: { orderBy: { order: "asc" } } } } } } },
        // Редът, избран от потребителя при публикуване (groupOrder); createdAt
        // е само резервен за заварени групи отпреди полето.
        orderBy: [{ groupOrder: "asc" }, { createdAt: "asc" }],
    });
      // Същият сървър (messageId е уникален за канал, каналът — за една гилдия)
      // → същият план. Санитизираме само при ЗНАЕН план (виж по-горе защо).
      if (siblings.length > 1) {
        panel.siblings = effectivePlan
          ? siblings.map((sib) => {
              sanitizePanelForTier(sib, effectivePlan);
              // И формите зад бутоните им — иначе групираните панели са дупка,
              // еднаква с тази в основния. (Червен екип, кръг 2)
              for (const btn of sib.buttons || []) sanitizeFormForTier(btn.form, effectivePlan);
              return sib;
            })
          : siblings;
        for (const sib of panel.siblings) prepForms(sib);
      }
    }

    res.json(panel);
  } catch (err) {
    next(err);
  }
});

// ─── PATCH /api/bot/panel/:panelId/spawned ───────────────────────────────────
// Bot reports back the Discord message/channel IDs after spawning a panel

router.patch("/panel/:panelId/spawned", async (req, res, next) => {
  const { channelId, messageId, serverId } = req.body || {};
  if (!BOT_SNOWFLAKE.test(String(serverId))) return res.status(400).json({ error: "serverId required" });
  if (!BOT_SNOWFLAKE.test(String(channelId)) || !BOT_SNOWFLAKE.test(String(messageId))) return res.status(400).json({ error: "channelId and messageId required" });

  try {
    // Условно по сървъра: чужд панел не се презаписва (виж GET по-горе).
    const r = await prisma.panel.updateMany({
      where: { id: req.params.panelId, serverId: String(serverId) },
      data: { channelId: String(channelId), messageId: String(messageId) },
    });
    if (r.count !== 1) return res.status(404).json({ error: "Panel not found" });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});


// ─── PATCH /api/bot/server/:serverId ─────────────────────────────────────────
// Bot updates white-label settings (premium only).
// Only allows safe fields: customBotName, customBotAvatar (NOT the token — tokens
// must be set via the web dashboard where users can review what they're submitting).

router.patch("/server/:serverId", async (req, res, next) => {
  const { customBotName, customBotAvatar } = req.body;

  if (!customBotName && !customBotAvatar) {
    return res.status(400).json({ error: "Provide customBotName and/or customBotAvatar" });
  }

  try {
    const server = await prisma.server.findUnique({
      where: { id: req.params.serverId },
      select: { id: true },
    });
    if (!server) return res.status(404).json({ error: "Server not found" });

    // White-label е ОТДЕЛЕН tier, не „Premium или trial“.
    // Дотук гейтът пускаше обикновен Premium (и trial) да сетва custom bot —
    // платена White-label функция, раздавана под цената си (premium bypass).
    const { hasWhiteLabel } = await getServerTier(req.params.serverId);
    if (!hasWhiteLabel) {
      return res.status(403).json({ error: "Custom bot settings require the White-label tier" });
    }

    const updated = await prisma.server.update({
      where: { id: req.params.serverId },
      data: {
        ...(customBotName !== undefined && { customBotName }),
        ...(customBotAvatar !== undefined && { customBotAvatar }),
      },
      select: { id: true, customBotName: true, customBotAvatar: true },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// ─── PATCH /api/bot/application/:id ──────────────────────────────────────────
// Bot updates reviewMessageId + reviewChannelId after posting the review embed

router.patch("/application/:id", async (req, res, next) => {
  const { reviewMessageId, reviewChannelId } = req.body;
  if (!reviewMessageId || !reviewChannelId) {
    return res.status(400).json({ error: "reviewMessageId and reviewChannelId required" });
  }
  try {
    const application = await prisma.application.update({
      where: { id: req.params.id },
      data: { reviewMessageId, reviewChannelId },
    });
    // К2.4: ботът получава отворени answers/reviewNote, не `enc1:` низ.
    res.json(openApplication(application));
  } catch (err) {
    next(err);
  }
});


// ─── DSR от Discord (/privacy) — Developer Terms §5(b): лесно достъпен път за
// изтриване ЗА ВСЕКИ Discord потребител, не само за влязъл в таблото.
router.get("/dsr/:userId", async (req, res, next) => {
  if (!/^\d{5,25}$/.test(req.params.userId)) return res.status(400).json({ error: "Invalid user id" });
  try { res.json(await summarizeDiscordUser(req.params.userId)); } catch (err) { next(err); }
});

const DSR_COOLDOWN_MS = 5 * 60 * 1000;
const dsrRecent = new Map(); // userId → последно изтриване (дросел срещу спам в одита)
const DSR_SCOPES = ["identity", "full"];
router.post("/dsr/erase", async (req, res, next) => {
  const { userId, guildId } = req.body || {};
  if (!/^\d{5,25}$/.test(String(userId || ""))) return res.status(400).json({ error: "userId required" });
  // Р2.2 (3.17.0): двата бутона на /privacy delete. Без поле → identity (старите ботове).
  const scope = req.body?.scope ?? "identity";
  if (!DSR_SCOPES.includes(scope)) return res.status(400).json({ error: "scope must be identity or full", code: "INVALID_SCOPE" });
  const last = dsrRecent.get(String(userId)) || 0;
  if (Date.now() - last < DSR_COOLDOWN_MS) {
    return res.status(429).json({ error: "An erasure for this user was just processed. Try again in a few minutes.", code: "DSR_COOLDOWN", retryAfterSeconds: Math.ceil((DSR_COOLDOWN_MS - (Date.now() - last)) / 1000) });
  }
  try {
    // Самообслужване: identity или full (и текстът на собствените съобщения в тикетите и
    // отговорите в кандидатурите). Заявителят е самият човек — ботът праща
    // interaction.user.id, никога чужд. Дроселът важи за двата обхвата.
    const result = await eraseDiscordUser(String(userId), { scope, via: "bot", requestedBy: String(userId), guildId: guildId ? String(guildId) : null });
    if (!result.ok) return res.status(result.code === "ERASE_FAILED" ? 503 : 409).json(result);
    dsrRecent.set(String(userId), Date.now());
    if (dsrRecent.size > 10000) dsrRecent.clear();
    res.json(result);
  } catch (err) { next(err); }
});

// ─── GET /api/bot/servers/with-custom-tokens ─────────────────────────────────
// Returns all Premium servers that have a custom bot token configured.
// Used by ClientManager to boot white-label clients on startup.

router.get("/servers/with-custom-tokens", async (req, res, next) => {
  try {
    // ЕДИН източник на истина за „кой има право на бранд бот“.
    //
    // Тук стоеше ВТОРА, паралелна дефиниция на white-label правото (Prisma
    // `where` с планове/гратис), докато `/token` гейтваше на
    // `getServerTier().hasWhiteLabel`. Две дефиниции на едно правило дрейфват —
    // и цената е кръстосана: метлата на бота сваля клиенти по СВОЯ списък, тоест
    // разминаване по ЕДИН сървър можеше да свали бранд бота на ДРУГИ наематели
    // (или вечно да ги вдига и сваля в цикъл).
    //
    // Затова: филтрираме кандидатите (имат токен) през СЪЩАТА функция, която
    // решава и при `/token`. Множеството е малко по конструкция — токен имат
    // само white-label клиенти. (Одит 07.08.2026)
    const candidates = await prisma.server.findMany({
      where: { customBotToken: { not: null }, customBotPausedAt: null },
      select: { id: true, name: true },
    });

    const servers = [];
    for (const c of candidates) {
      const { hasWhiteLabel } = await getServerTier(c.id);
      if (hasWhiteLabel) servers.push(c);
    }

    res.json(servers);
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/bot/application/:appId/review ─────────────────────────────────
// Called by the bot when a staff member clicks Approve/Deny button
// in Discord. Mirrors the logic of /api/applications/:serverId/:appId/review
// but authenticated via bot secret instead of user session.

router.post("/application/:appId/review", async (req, res, next) => {
  const { action, note, reviewerId, reviewerTag, serverId } = req.body;
  // Ботът казва дали ревюърът има Manage Server (той вижда правата в Discord).
  const reviewerIsAdmin = req.body.reviewerIsAdmin === true;

  if (!["approve", "deny"].includes(action)) {
    return res.status(400).json({ error: "action must be approve or deny" });
  }
  // Prisma маха филтъра при undefined -> без тази проверка скоупът се губи.
  if (typeof serverId !== "string" || !serverId) {
    return res.status(400).json({ error: "serverId required" });
  }

  try {
    const application = openApplication(await prisma.application.findFirst({
      // Скоупът е ЗАДЪЛЖИТЕЛЕН, не по желание: и двата викащи в бота пращат
      // `serverId` (`events/interactionCreate.js`, `commands/form.js`), затова
      // условният вариант само отваряше врата за объркан/компрометиран бот да
      // ревюира чужда кандидатура. (Качествения, кръг 2)
      where: { id: req.params.appId, serverId },
      include: {
        form: { include: { questions: { orderBy: { order: "asc" } } } },
        user: USER_NAME,
      },
    }));

    if (!application) return res.status(404).json({ error: "Application not found" });
    // Собствената кандидатура решава само човек с Manage Server (червен екип,
    // 13.11.2026): мениджър подаваше в своя формуляр и си я одобряваше сам —
    // взимаше ролите от acceptRoleIds и сваляше изпитателната. Забранен е и
    // отказът: и той раздава и маха роли.
    if (!reviewerIsAdmin && reviewerId && String(reviewerId) === String(application.userId)) {
      return res.status(403).json({ error: "You cannot review your own application", code: "SELF_REVIEW" });
    }
    const statusMap = { approve: "APPROVED", deny: "DENIED" };

    // Т6: условен запис по PENDING — вторият ревюър/двоен клик получава 409, роли и ЛС веднъж.
    const won = application.status === "PENDING" && await claimApplicationReview({
      id: application.id, serverId: application.serverId, status: statusMap[action], reviewerId, note,
    });
    if (!won) {
      return res.status(409).json({ error: "Application already reviewed", code: "ALREADY_REVIEWED" });
    }
    const updated = { ...application, status: statusMap[action], reviewerId: reviewerId || null, reviewNote: note || null };
    delete updated.form; delete updated.user;
    announceApplicationDecision({ applicationId: application.id, serverId: application.serverId, outcome: action }).catch(() => {});

    await writeAudit({
      actorId: reviewerId || null,
      actorTag: reviewerTag || "BOT",
      serverId: application.serverId,
      action: `APPLICATION_${statusMap[action]}`,
      targetId: application.id,
      // KB4/RT1/LG3: бележката е запечатана в Application.reviewNote — в одита само флаг.
      metadata: { hasNote: Boolean(note), via: "discord_button" },
    });
    // Webhook — същият помощник като при решение от таблото (А2). Преди решение от
    // бутон в Discord не пращаше нищо.
    fireApplicationReviewed(application, action, { reviewerId: reviewerId || null, note });

    // Grant/remove roles + DM the applicant. The Discord-button path previously
    // only changed status, so approvals granted no role and sent no notification —
    // this mirrors the dashboard review path (applications.js APPLICATION_APPLY_OUTCOME).
    // Платените действия при преглед (авто-роли `form.autoRoleOnReview`,
    // персонализиран DM `form.customDmMessages`) се четяха СУРОВИ от базата и
    // се изпълняваха независимо от тарифата: свален сървър продължаваше да
    // раздава Discord роли и да праща свой текст. Гейтът стоеше само при запис.
    // (Червен екип, кръг 2, 07.08.2026)
    const { plan } = await getServerTier(application.serverId);
    const form = sanitizeFormForTier(application.form, plan);
    const rolesToAdd    = action === "approve" ? (form.acceptRoleIds || []) : (form.denyRoleIds || []);
    const rolesToRemove = action === "approve" ? (form.removeRoleIds || []) : [];
    const customMessage = action === "approve" ? form.acceptMessage : form.denyMessage;
    let dmMessage;
    if (customMessage) {
      // Т18: `{server}` е ИМЕТО на сървъра, не суровият snowflake.
      const serverRow = await prisma.server.findUnique({ where: { id: application.serverId }, select: { name: true } });
      const vars = {
        user: application.user?.id ? `<@${application.user.id}>` : "",
        username: application.user?.username || "",
        server: serverRow?.name || "",
        note: note || "",
      };
      // Един проход: подменен текст (напр. име „{note}“) не се тълкува повторно.
      dmMessage = customMessage.replace(/\{(user|username|server|note)\}/g, (_, k) => vars[k]);
    } else {
      const statusEmoji = action === "approve" ? "✅" : "❌";
      const statusWord  = action === "approve" ? "approved" : "denied";
      dmMessage = `${statusEmoji} Your application to **${form.name}** has been ${statusWord}.`;
      if (note) dmMessage += `\n\n**Reason from staff:**\n> ${note.split("\n").join("\n> ")}`;
    }
    import("../services/botNotifier.js").then(({ notifyBot }) => {
      notifyBot("APPLICATION_APPLY_OUTCOME", {
        serverId: application.serverId,
        userId: application.userId,
        rolesToAdd,
        rolesToRemove,
        dmMessage,
        action,
      }).catch((e) => console.warn("[bot review] apply-outcome failed:", e.message));
    });

    // Транскрипт в конфигурирания канал — паритет с dashboard review пътя
    // (applications.js APPLICATION_TRANSCRIPT); Discord-бутонният път досега
    // не постваше транскрипт.
    if (form.transcriptChannelId) {
      const transcript = buildTranscript(form.questions, application.answers, application.questionSnapshot);
      import("../services/botNotifier.js").then(({ notifyBot }) => {
        notifyBot("APPLICATION_TRANSCRIPT", {
          serverId: application.serverId,
          channelId: form.transcriptChannelId,
          applicationId: application.id,
          formName: form.name,
          applicantId: application.userId,
          applicantTag: application.user?.username || "Unknown",
          action,
          reviewerTag: reviewerTag || "staff",
          reviewerId: reviewerId || null,
          note: note || null,
          transcript,
        }).catch((e) => console.warn("[bot review] transcript post failed:", e.message));
    });
    }

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// ─── PATCH /api/bot/ticket-message/:messageId ────────────────────────────────
// v36 — одитна следа: съобщение в тикет канал беше РЕДАКТИРАНО или ИЗТРИТО.
// Ботът вика това от messageUpdate/messageDelete. Ако съобщението не е част от
// тикет (или е отпреди v36, тоест без записан messageId) — тихо 204: това е
// нормалният случай за всяко съобщение в сървъра, не грешка.
router.patch("/ticket-message/:messageId", async (req, res, next) => {
  const { action, content } = req.body || {};
  if (!["edit", "delete"].includes(action)) {
    return res.status(400).json({ error: "action must be edit or delete" });
  }

  try {
    const existing = await prisma.ticketMessage.findFirst({
      where: { messageId: req.params.messageId },
      orderBy: { createdAt: "desc" },
    });
    if (!existing) return res.status(204).end();

    if (action === "delete") {
      // Съдържанието се ЗАПАЗВА — транскриптът трябва да показва какво е било
      // казано и че после е изтрито (иначе изтриването е начин да изчистиш
      // следите си от одитния запис).
      const updated = await prisma.ticketMessage.update({
        where: { id: existing.id },
        data: { deletedAt: existing.deletedAt || new Date() },
    });
      return res.json({ ok: true, id: updated.id });
    }

    // edit: пазим ПЪРВОНАЧАЛНИЯ текст само при първата редакция.
    // К2.3 — старият текст се отваря и пак се запечатва (никога копие на шифротекст);
    // новият се реже до 4000 знака ПРЕДИ запечатването (изрязан шифротекст не се отваря).
    const updated = await prisma.ticketMessage.update({
      where: { id: existing.id },
      data: {
        originalContent: sealText(openText(existing.originalContent ?? existing.content)),
        content: sealText(String(content ?? "").slice(0, 4000)),
        editedAt: new Date(),
      },
    });
    res.json({ ok: true, id: updated.id });
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/bot/reaction-roles/message/:messageId/deleted ─────────────────
// З9: изтрито в Discord съобщение с роли по реакция → непубликувано в таблото (иначе остава
// „публикувано“ и се брои в лимита). serverId е ЗАДЪЛЖИТЕЛЕН низ (Prisma маха филтъра при undefined).
// Чуждо/непознато съобщение е нормален случай (всяко ботско съобщение минава оттук) → count 0 не е грешка.
router.post("/reaction-roles/message/:messageId/deleted", async (req, res, next) => {
  const serverId = req.body?.serverId;
  if (typeof serverId !== "string" || !/^\d{17,20}$/.test(serverId)) return res.status(400).json({ error: "serverId required" });
  try {
    const r = await prisma.reactionRoleMessage.updateMany({
      where: { messageId: req.params.messageId, serverId },
      data: { messageId: null, channelId: null },
    });
    res.json({ ok: true, updated: r.count });
  } catch (err) { next(err); }
});

// ─── GET /api/bot/sticky-roles/servers ───────────────────────────────────────
// В5: кои сървъри имат включено запазване на роли — ботът затопля кеша на членовете САМО за тях.
router.get("/sticky-roles/servers", async (_req, res, next) => {
  try {
    const rows = await prisma.server.findMany({ where: { stickyRolesEnabled: true }, select: { id: true }, take: 20000 });
    res.json({ serverIds: rows.map((r) => r.id) });
  } catch (err) { next(err); }
});

// ─── GET /api/bot/reaction-roles/message/:messageId ──────────────────────────
// Ботът резолвва Discord messageId → reaction-role mapping (при реакция).
router.get("/reaction-roles/message/:messageId", async (req, res, next) => {
  try {
    const rrm = await prisma.reactionRoleMessage.findUnique({
      where: { messageId: req.params.messageId },
      include: { pairs: true },
    });
    if (!rrm) return res.status(404).json({ error: "Not a reaction role message" });
    res.json(rrm);
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/bot/reaction-roles/:rrmId ──────────────────────────────────────
// Ботът зарежда конфигурацията при spawn/update (вика се от internal handler-а).
router.get("/reaction-roles/:rrmId", async (req, res, next) => {
  try {
    const rrm = await prisma.reactionRoleMessage.findUnique({
      where: { id: req.params.rrmId },
      include: { pairs: true },
    });
    if (!rrm) return res.status(404).json({ error: "Reaction role message not found" });
    res.json(rrm);
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/bot/application/:appId/discuss ────────────────────────────────
// Called by the bot when staff clicks "Open a ticket" on the review embed.
// Mirrors /api/applications/:serverId/:appId/discuss (dashboard) — opens a
// private discussion channel with the applicant, status stays PENDING.
router.post("/application/:appId/discuss", async (req, res, next) => {
  const { serverId, reviewerId, reviewerTag } = req.body;
  if (!serverId || !reviewerId) {
    return res.status(400).json({ error: "serverId and reviewerId are required" });
  }

  try {
    const app = openApplication(await prisma.application.findFirst({
      where: { id: req.params.appId, serverId },
      include: {
        form: { include: { questions: { orderBy: { order: "asc" } } } },
        user: USER_NAME,
      },
    }));
    if (!app) return res.status(404).json({ error: "Application not found" });
    if (app.status !== "PENDING") {
      return res.status(400).json({ error: "Application already reviewed — discussion is for pending applications." });
    }

    // Идемпотентност: Ticket.applicationId е @unique → може да има само ЕДИН
    // тикет за кандидатурата. Търсим БЕЗ статус филтър — иначе затворен тикет
    // не се хваща тук, ботът създава Discord канал, а ticket.create гърми с
    // P2002 (осиротял канал + 500). Активен → връщаме канала; затворен →
    // 409 (дискусията вече е водена — не пресъздаваме нов канал). (Кодаджията)
    const transcript = buildTranscript(app.form.questions, app.answers, app.questionSnapshot);
    // Т6: мястото се заема ПРЕДИ каналът да бъде създаден (lib/applicationReview.js).
    const r = await openApplicationDiscussion({ app, serverId, reviewerId, reviewerTag, transcript });
    if (r.status === 200 && r.body.ticketId && !r.body.alreadyExists) {
      await writeAudit({
        actorId: reviewerId,
        actorTag: reviewerTag || "BOT",
        serverId,
        action: "APPLICATION_DISCUSSION_STARTED",
        targetId: app.id,
        metadata: { channelId: r.body.channelId, ticketId: r.body.ticketId, via: "discord_button" },
      });
    }
    res.status(r.status).json(r.body);
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/bot/application/:appId/reviewers?serverId= ─────────────────────
// Т11: ботът пита кои роли са „мениджъри на кандидатури“ на формата (скоуп по serverId).
router.get("/application/:appId/reviewers", async (req, res, next) => {
  const serverId = req.query.serverId;
  if (typeof serverId !== "string" || !/^\d{17,20}$/.test(serverId)) return res.status(400).json({ error: "serverId required" });
  try {
    const row = await prisma.application.findFirst({
      where: { id: req.params.appId, serverId },
      select: { form: { select: { managerRoleIds: true } } },
    });
    if (!row) return res.status(404).json({ error: "Application not found" });
    res.json({ managerRoleIds: row.form?.managerRoleIds || [] });
  } catch (err) { next(err); }
});

// ─── GET /api/bot/application/:appId/history?serverId= (3.13.0, А6–А7) ──────────
// Бутонът „History“: предишните кандидатури на СЪЩИЯ човек в СЪЩАТА форма и сървър. 3.14.1 —
// собственикът: „…да показва само в текущата форма.“ Кандидатурата се търси по id И сървър
// (чужда → 404). Ботът пуска бутона само на ревюъри.
const HISTORY_LIMIT = 10;
router.get("/application/:appId/history", async (req, res, next) => {
  const serverId = req.query.serverId;
  if (typeof serverId !== "string" || !/^\d{17,20}$/.test(serverId)) return res.status(400).json({ error: "serverId required" });
  try {
    const row = await prisma.application.findFirst({ where: { id: req.params.appId, serverId }, select: { userId: true, formId: true } });
    if (!row) return res.status(404).json({ error: "Application not found" });
    const where = { serverId, userId: row.userId, formId: row.formId };
    const [items, grouped] = await Promise.all([
      prisma.application.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: HISTORY_LIMIT,
        select: { id: true, status: true, createdAt: true, reviewerId: true, reviewNote: true, form: { select: { name: true } } },
      }),
      prisma.application.groupBy({ by: ["status"], where, _count: { _all: true } }),
    ]);
    const counts = { PENDING: 0, APPROVED: 0, DENIED: 0 };
    for (const g of grouped) counts[g.status] = g._count._all;
    res.json({
      userId: row.userId,
      total: Object.values(counts).reduce((a, b) => a + b, 0),
      counts,
      // К2.4: бележката се отваря ПРЕДИ рязането (изрязан шифротекст не би се отворил).
      items: items.map(openApplication).map((a) => ({
        id: a.id, status: a.status, createdAt: a.createdAt, reviewerId: a.reviewerId,
        reviewNote: a.reviewNote ? a.reviewNote.slice(0, 200) : null, formName: a.form?.name || null,
      })),
    });
  } catch (err) { next(err); }
});

// ─── GET /api/bot/application/:appId ─────────────────────────────────────────
// Bot fetches application details
router.get("/application/:appId", async (req, res, next) => {
  try {
    const application = await prisma.application.findUnique({
      where: { id: req.params.appId },
      include: {
        form: { include: { questions: { orderBy: { order: "asc" } } } },
        user: USER_NAME,
      },
    });
    if (!application) return res.status(404).json({ error: "Application not found" });
    // К2.4: „Ботът не вижда разлика“ — answers е обект, reviewNote е открит.
    res.json(openApplication(application));
  } catch (err) {
    next(err);
  }
});

export default router;
