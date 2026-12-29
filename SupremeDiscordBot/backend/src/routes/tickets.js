// backend/src/routes/tickets.js
import { Router } from "express";
import { openTranscript } from "../lib/transcriptAtRest.js";
import { sealText, openTicket } from "../lib/textAtRest.js";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, loadUser, requireServerAdmin } from "../middleware/auth.js";
import { notifyBotVerbose, sendTicketReply } from "../services/botNotifier.js";
import { check, recordFailure, recordSuccess } from "../lib/bruteForce.js";
import { requirePremium } from "../lib/premium.js";
import { tokenizedArchiveUrl, archiveTokenMatches, archiveTokenFresh, ensureArchiveToken } from "../lib/archiveToken.js";
import { closeTicketIfOpen, archiveBase } from "../lib/ticketClose.js";
import { writeAudit } from "../lib/auditLog.js";
import { normalizeTicketSettings, priorityCategoryId, priorityPingRoleIds } from "../lib/ticketSettings.js";
import { ACTIVE_TICKET, CLEAR_MOVE, recordTicketMove, setOpenerRemoved, ticketMoveSchema } from "../lib/ticketMove.js";
import { loadTicketPanel } from "../lib/ticketPanel.js";
import { setTicketPriority } from "../lib/ticketPriority.js";
import { PUBLIC_USER, TICKET_COLUMNS, publicTicket } from "../lib/publicRows.js";

const router = Router();

// ─── GET /api/tickets/archives/:ticketId ─────────────────────────────────────
// PUBLIC endpoint — no auth required. Must be before router.use(requireAuth).
// Mounted BEFORE the auth middleware so guests can view HTML archives via link.
// Requires the unguessable ?t= archive token (transcripts contain PII).

router.get("/archives/:ticketId", async (req, res, next) => {
  try {
    // ВТОРАТА врата към същите транскрипти. `routes/archive.js` получи защита
    // срещу налучкване на токени, а този маршрут — не: същите лични данни,
    // същият вид тайна, по-слаба охрана. Класически „едно правило, две
    // определения". Обхватът е СЪЩИЯТ („archive"), за да е един бюджетът —
    // иначе нападателят просто редува двата адреса. (Одит етап 3, 12.08.2026)
    const blocked = await check("archive", req.ip);
    if (blocked.blocked) {
      res.setHeader("Retry-After", String(blocked.retryAfterSec));
      return res.status(429).send("Too many attempts. Please try again later.");
    }

    const ticket = await prisma.ticket.findUnique({
      where: { id: req.params.ticketId },
      select: { archiveHtml: true, status: true, archiveToken: true, archiveTokenExpiresAt: true },
    });

    if (!ticket || !ticket.archiveHtml) {
      await recordFailure("archive", req.ip);
      return res.status(404).send("Archive not found");
    }
    if (!archiveTokenMatches(ticket, req.query.t)) {
      await recordFailure("archive", req.ip);
      return res.status(404).send("Archive not found");
    }
    await recordSuccess("archive", req.ip);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    // Токенът е в URL-а (`?t=`). Всеки външен линк в транскрипта (прикачен файл,
    // адрес в съобщение) би го изнесъл през Referer към чужд сървър — тоест
    // тайната, която пази личните данни, тръгва към третата страна, чийто линк
    // някой е пуснал в тикета. `archive.js` го имаше, тази врата — не: пак „едно
    // правило, две определения". (Одит по сигурност, 08.09.2026)
    res.setHeader("Referrer-Policy", "no-referrer");
    // CSP на архивния HTML (F8, defense-in-depth): транскриптът е генериран от
    // потребителско съдържание — заключваме до self стилове/картинки, нула
    // скриптове/обекти/форми, за да не може вграден вектор да изпълни JS в
    // нашия origin. Съгласувано с inline print-стиловете (self позволява
    // <style>, но 'unsafe-inline' е нужен само за style; скриптове са забранени).
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; img-src 'self' https://cdn.discordapp.com data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'"
    );
    res.send(openTranscript(ticket.archiveHtml));
  } catch (err) {
    next(err);
  }
});

// All routes below require authentication
router.use(requireAuth, loadUser);

// ─── GET /api/tickets/:serverId ───────────────────────────────────────────────

// 3.18.1, трето ревю (Разбивача R1): филтрите от query частта се проверяват ПРЕДИ Prisma. Невалиден статус
// или масив (`?status=a&status=b`) стигаше до двигателя → PrismaClientValidationError → 500, а съобщението
// носи аргументите на заявката (и търсеното име) към лога и Sentry. Сега — 400 с ясно съобщение.
const LIST_QUERY = z.object({
  status: z.enum(["OPEN", "CLAIMED", "CLOSED", "ARCHIVED"]).optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
  // Търсенето се отрязва (не се отказва): до 100 знака стигат за ID или потребителско име. Реже се по
  // кодови точки — четвърти кръг (RR1): по UTF-16 единици емоджи на позиция 100 оставаше самотен
  // сурогат и Prisma връщаше 500. NUL не се приема (RR2): Postgres го отхвърля в text (22021) → 500.
  search: z.string().refine((v) => !v.includes("\u0000") && v.isWellFormed())
    .transform((v) => Array.from(v).slice(0, 100).join("")).optional(),
}).passthrough();

router.get("/:serverId", requireServerAdmin, async (req, res, next) => {
  const q = LIST_QUERY.safeParse({ ...req.query, ...(req.query.status === "" && { status: undefined }), ...(req.query.priority === "" && { priority: undefined }), ...(req.query.search === "" && { search: undefined }) });
  if (!q.success) return res.status(400).json({ error: "Invalid filter: status, priority and search must each be a single valid value." });
  const { status, priority, search } = q.data;
  const { dateFrom, dateTo } = req.query;
  // Клампваме page/limit — клиентски подаван `limit` беше неограничен `take`
  // (напр. limit=999999 → пълно изсипване + натиск върху базата).
  // Цели и крайни (четвърти кръг, RR2): page=1e400 даваше skip: Infinity, а дробните — нецели skip/take → 500.
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(req.query.limit)) || 20));
  const page = Math.min(10_000, Math.max(1, Math.trunc(Number(req.query.page)) || 1));

  try {
    const where = {
      serverId: req.params.serverId,
      ...(status && { status }),
      ...(priority && { priority }),
      ...(search && {
        OR: [
          { id: { contains: search } },
          { creator: { username: { contains: search, mode: "insensitive" } } },
        ],
      }),
      // Невалидна дата дава Invalid Date, което Prisma отхвърля с грешка,
      // носеща нашия изходен код. Валидираме ТУК и просто пренебрегваме боклука.
      ...(() => {
        const from = dateFrom ? new Date(dateFrom) : null;
        const to = dateTo ? new Date(dateTo + "T23:59:59Z") : null;
        const okFrom = from && !Number.isNaN(from.getTime());
        const okTo = to && !Number.isNaN(to.getTime());
        if (!okFrom && !okTo) return {};
        return { createdAt: { ...(okFrom && { gte: from }), ...(okTo && { lte: to }) } };
      })(),
    };

    // Броячите за табовете (концепцията на таблото, 10.10.2026): същите
    // филтри БЕЗ статуса — колко са отворени/поети/затворени в търсения
    // обхват. `serverId` остава в условието, така че броим само своя сървър.
    const { status: _status, ...whereAnyStatus } = where;

    const [tickets, total, byStatus] = await Promise.all([
      prisma.ticket.findMany({
        where,
      include: {
        creator: { select: { id: true, username: true, avatar: true } },
        assignee: { select: { id: true, username: true } },
        panel: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (Number(page) - 1) * Number(limit),
      take: Number(limit),
    }).then(async (rows) => {
      // К5.4: изтеклият токен се подменя, та екипът да получи работещ линк (валидният не се пипа).
      for (const t of rows) {
        if (t.archiveToken && !archiveTokenFresh(t)) {
          t.archiveToken = await ensureArchiveToken(t.id, null);
        }
      }
      return rows;
    }).then((rows) =>
      // К2.4 — feedbackComment/closeReason при покой са запечатани; списъкът ги връща открити.
      rows.map((t) => ({
        ...publicTicket(openTicket(t)),
        hasArchive: !!t.archiveHtml || t.status === "CLOSED" || t.status === "ARCHIVED",
        archiveUrl: tokenizedArchiveUrl(t.id, t.archiveToken),
      }))
    ),
      prisma.ticket.count({ where }),
      prisma.ticket.groupBy({ by: ["status"], where: whereAnyStatus, _count: { _all: true } }),
    ]);
    const statusCounts = Object.fromEntries(byStatus.map((r) => [r.status, r._count._all]));

    res.json({ tickets, total, statusCounts, page: Number(page), limit: Number(limit) });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/tickets/:serverId/:ticketId ─────────────────────────────────────

// ═══ Действия с тикет от таблото — паритет с командите (28.11.2026) ═════════
// /ticket priority, /rename, /escalate, /ticket add|remove вече имат място и в таблото.
// Правилата са същите като в бота: rename и escalate са Premium. Действието в Discord
// става ПРЕДИ записа (ботът през /internal/ticket-manage) — ако Discord откаже, нищо не се
// записва и човекът вижда защо. Изключение е приоритетът: той е наше поле, а обявата в
// канала е вторична.
const PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"];
const SNOWFLAKE = /^\d{15,22}$/;

const ticketClosed = (res) => res.status(409).json({ error: "This ticket is closed.", code: "TICKET_NOT_OPEN" });
const movedElsewhere = (res) => res.status(409).json({ error: "The ticket was moved by someone else.", code: "MOVED_ELSEWHERE" });
const refusal = (status, code, error, extra) => ({ ok: false, status, body: { error, code, ...extra } });
const send = (res, { status, body }) => res.status(status).json(body);
const MOVED_CLOSED = refusal(409, "MOVED_CLOSED", "The ticket was closed while it was being moved. Reopen it, then move it again.");
/** Още ли е отворен: пита се наново, след като Discord или друг човек може да го е променил. */
const isActive = async (tk) => (await prisma.ticket.count({ where: { id: tk.id, serverId: tk.serverId, status: { in: ACTIVE_TICKET } } })) > 0;

async function activeTicket(req, res) {
  const tk = await prisma.ticket.findFirst({
    where: { id: req.params.ticketId, serverId: req.params.serverId },
    select: { id: true, serverId: true, status: true, channelId: true, panelId: true, formId: true, applicationId: true, priority: true, movedCategoryId: true, teamRoleIds: true, creatorId: true, creatorRemoved: true },
  });
  if (!tk) { res.status(404).json({ error: "Ticket not found" }); return null; }
  if (!ACTIVE_TICKET.includes(tk.status)) { ticketClosed(res); return null; }
  return tk;
}
// Ботът прави действието в Discord. `botError` = Discord отказа или ботът не отговаря.
async function botTicketAction(data, opts) {
  const r = await notifyBotVerbose("TICKET_MANAGE", data, opts);
  return r && !r.botError && r.ok !== false
    ? { ok: true, warnings: r.warnings || [], queued: !!r.queued, result: r }
    : { ok: false, error: r?.botError || r?.error || "bot error", code: r?.code || null, timedOut: !!r?.timedOut };
}
/** При местене ботът пази достъпа на отворилия, освен ако екипът го е махнал (3.24.2). */
const openerOf = ({ creatorId, creatorRemoved }) => ({ creatorId, creatorRemoved });
// Местенето е по заявка на роля, а Discord ги бави при лимит: чака повече, но под 60-те секунди на nginx.
const MOVE_TIMEOUT = { timeout: 45_000 };
// Изтеклото време не е отказ: ботът може да довърши. Записът остава какъвто беше, затова второ местене на
// СЪЩОТО място го изравнява с Discord. На друго място екипът от първото местене би останал в канала.
const BOT_TIMEOUT = refusal(504, "BOT_TIMEOUT", "Discord took too long to answer. Wait a minute, then move the ticket to the same place again to finish.");
const botRefusal = (error) => refusal(502, "BOT_ACTION_FAILED",
  "The bot could not do this in Discord. Check that its role has Manage Channels and Manage Roles and sits above the roles it manages.",
  { detail: String(error || "").slice(0, 200) });
const botFailed = (res, error) => send(res, botRefusal(error));
/** Същото чистене като /rename в бота: малки латински букви, цифри, тирета; без тире в краищата. */
export function cleanTicketName(raw) {
  return String(raw || "").toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100);
}

// ─── GET /api/tickets/:serverId/member-search?q= ──────────────────────────────
// За „добави човек в тикета“ — по име, не по Discord ID на ръка. Връща само ID и имена.
router.get("/:serverId/member-search", requireServerAdmin, async (req, res, next) => {
  const q = String(req.query.q || "").trim();
  if (q.length < 2 || q.length > 32) return res.status(400).json({ error: "Type at least 2 characters." });
  try {
    const r = await notifyBotVerbose("MEMBER_SEARCH", { guildId: req.params.serverId, q });
    if (!r || r.botError || !Array.isArray(r.members)) return res.status(503).json({ error: "The bot could not search members right now.", code: "BOT_UNAVAILABLE" });
    res.json({ members: r.members.slice(0, 10).map((m) => ({ id: String(m.id), name: String(m.name || "").slice(0, 100), username: String(m.username || "").slice(0, 100) })).filter((m) => SNOWFLAKE.test(m.id)) });
  } catch (err) { next(err); }
});

// ─── PATCH /api/tickets/:serverId/:ticketId/priority ─────────────────────────
router.patch("/:serverId/:ticketId/priority", requireServerAdmin, async (req, res, next) => {
  const priority = String(req.body?.priority || "");
  if (!PRIORITIES.includes(priority)) return res.status(400).json({ error: `priority must be one of ${PRIORITIES.join(", ")}` });
  try {
    const tk = await activeTicket(req, res);
    if (!tk) return;
    // Преди записа: не се ли прочетат настройките, нищо не е сменено и човекът опитва пак. След записа същият
    // приоритет вече не е промяна и тикетът не би се преместил.
    const panel = tk.channelId ? await loadTicketPanel(tk) : null;
    const saved = await setTicketPriority(tk, priority, { actorId: req.user.id, via: "dashboard" });
    if (!saved) return ticketClosed(res);
    // Обявата в канала е като при командата — вторична: провал не връща записа назад.
    // 3.24.0: при реална смяна ботът тагва ролите на новия приоритет (проверява ги в Discord).
    let move = null;
    if (tk.channelId) {
      // 3.25.0: първо мести, после тагва — Discord не известява роля, която още не вижда канала.
      const categoryId = saved.changed ? priorityCategoryId(panel, priority) : null;
      if (categoryId) move = await moveToCategory(tk, categoryId, { actorId: req.user.id, panel, cause: "priority" });
      // Затворен, докато се е местил: обява и таг в затворен тикет никой не чака.
      if (move?.body?.code !== "MOVED_CLOSED") botTicketAction({
        action: "priority", serverId: tk.serverId, channelId: tk.channelId, priority, actorId: req.user.id,
        pingRoleIds: saved.changed ? priorityPingRoleIds(panel, priority) : [], supportRoleIds: panel?.supportRoleIds || [],
      }).catch(() => {});
    }
    const row = openTicket(await prisma.ticket.findUnique({ where: { id: tk.id }, select: TICKET_COLUMNS }));
    // Нишката няма категория — това не е отказ, за който човекът да направи нещо.
    const tell = move && move.body?.code !== "THREAD";
    res.json(tell ? { ...row, move: move.ok ? move : { ok: false, ...move.body } } : row);
  } catch (err) { next(err); }
});

// ─── POST /api/tickets/:serverId/:ticketId/rename ────────────────────────────
router.post("/:serverId/:ticketId/rename", requireServerAdmin, requirePremium("ticket.rename"), async (req, res, next) => {
  const name = cleanTicketName(req.body?.name);
  if (!name) return res.status(400).json({ error: "Use letters a–z, digits or dashes.", code: "INVALID_NAME" });
  try {
    const tk = await activeTicket(req, res);
    if (!tk) return;
    if (!tk.channelId) return res.status(409).json({ error: "This ticket has no channel.", code: "NO_CHANNEL" });
    const bot = await botTicketAction({ action: "rename", serverId: tk.serverId, channelId: tk.channelId, name, actorId: req.user.id });
    if (!bot.ok) return botFailed(res, bot.error);
    await prisma.ticket.updateMany({ where: { id: tk.id, serverId: tk.serverId }, data: { renamedFrom: name, lastActivityAt: new Date() } });
    await writeAudit({ actorId: req.user.id, serverId: tk.serverId, action: "TICKET_RENAMED", targetId: tk.id, metadata: { newName: name, via: "dashboard", queued: bot.queued } });
    // queued: Discord задържа преименуването (лимит) — ще се приложи след малко.
    res.json({ ok: true, name, queued: bot.queued });
  } catch (err) { next(err); }
});

// ─── POST /api/tickets/:serverId/:ticketId/move ──────────────────────────────
const PANEL_ROUTING = { id: true, name: true, supportRoleIds: true, observerRoleIds: true, categoryOpenId: true, categoryId: true };
router.post("/:serverId/:ticketId/move", requireServerAdmin, requirePremium("ticket.escalate"), async (req, res, next) => {
  const panelId = String(req.body?.panelId || "");
  if (!panelId || panelId.length > 40) return res.status(400).json({ error: "Choose a panel." });
  try {
    const tk = await activeTicket(req, res);
    if (!tk) return;
    const target = await prisma.panel.findFirst({ where: { id: panelId, serverId: tk.serverId }, select: PANEL_ROUTING });
    if (!target) return res.status(404).json({ error: "Panel not found" });
    // v73: преместен с /ticket move тикет може да се върне в собствения си панел.
    const goingHome = target.id === tk.panelId;
    if (goingHome && !tk.movedCategoryId) return res.status(409).json({ error: "The ticket is already in this panel.", code: "SAME_PANEL" });
    if (!tk.channelId) return res.status(409).json({ error: "This ticket has no channel.", code: "NO_CHANNEL" });
    const current = tk.panelId ? await prisma.panel.findUnique({ where: { id: tk.panelId }, select: PANEL_ROUTING }) : null;
    const pick = (p) => (p ? { supportRoleIds: p.supportRoleIds || [], observerRoleIds: p.observerRoleIds || [], categoryOpenId: p.categoryOpenId || null, categoryId: p.categoryId || null } : null);
    // v60: тикет от форма — сегашният екип и категорията са на ФОРМАТА (тях маха ботът).
    const form = tk.formId
      ? await prisma.form.findFirst({ where: { id: tk.formId, serverId: tk.serverId }, select: { ticketSettings: true } })
      : null;
    const fs = form ? normalizeTicketSettings(form.ticketSettings) : null;
    const originalRouting = fs
      ? { supportRoleIds: fs.supportRoleIds, observerRoleIds: fs.observerRoleIds, categoryOpenId: fs.categoryOpenId, categoryId: fs.categoryOpenId }
      : pick(current);
    // v73: преместен с /ticket move → сегашният екип е от категорията; ботът маха всичките ѝ роли.
    const currentRouting = tk.movedCategoryId
      ? { ...originalRouting, supportRoleIds: tk.teamRoleIds, categorySynced: true }
      : originalRouting;
    // Първо се ЗАЕМА записът, условно по стария панел — така от две едновременни „премести“
    // само едното стига до Discord (иначе Discord остава на по-късното, а базата на по-ранното).
    // Ако Discord откаже, записът се връща (ревю на Кодаджията, 28.11.2026).
    // v60: formId се чисти — тикетът минава изцяло под новия панел. При връщане в своя остава на формата си.
    const formId = goingHome ? tk.formId : null;
    const claim = await prisma.ticket.updateMany({
      where: { id: tk.id, serverId: tk.serverId, status: { in: ACTIVE_TICKET }, panelId: tk.panelId, formId: tk.formId, movedCategoryId: tk.movedCategoryId },
      data: { panelId: target.id, formId, ...CLEAR_MOVE, lastActivityAt: new Date() },
    });
    if (!claim.count) return (await isActive(tk)) ? movedElsewhere(res) : ticketClosed(res);
    const bot = await botTicketAction({ action: "move", serverId: tk.serverId, channelId: tk.channelId, ...openerOf(tk), currentPanel: currentRouting, targetPanel: goingHome ? originalRouting : pick(target), actorId: req.user.id }, MOVE_TIMEOUT);
    // Затворен, докато ботът е местил: каналът може вече да е сред затворените, а записът да сочи панел, в
    // който тикетът никога не е бил отворен. Връща се както при отказ и човекът научава (3.24.1).
    const closed = bot.ok && !(await isActive(tk));
    if (!bot.ok || closed) {
      // Връща се само нашето заемане: ако междувременно друг е местил тикета, неговият запис остава.
      await prisma.ticket.updateMany({
        where: { id: tk.id, serverId: tk.serverId, panelId: target.id, formId, movedCategoryId: null },
        data: { panelId: tk.panelId, formId: tk.formId, movedCategoryId: tk.movedCategoryId, teamRoleIds: tk.teamRoleIds },
      });
      if (closed) return send(res, MOVED_CLOSED);
      return bot.timedOut ? send(res, BOT_TIMEOUT) : botFailed(res, bot.error);
    }
    await writeAudit({ actorId: req.user.id, serverId: tk.serverId, action: "TICKET_ESCALATED", targetId: tk.id, metadata: { fromPanelId: tk.panelId, toPanelId: target.id, via: "dashboard" } });
    res.json({ ok: true, panel: { id: target.id, name: target.name }, warnings: bot.warnings });
  } catch (err) { next(err); }
});

// ─── POST /api/tickets/:serverId/:ticketId/category ──────────────────────────
/**
 * Мести канала и записва новия екип — общо за „Премести в категория“ и за приоритет с категория (3.25.0).
 * `panel` — сегашният екип на тикета, `cause` — защо се мести, ако не го е поискал човек.
 * @returns {Promise<{ok:true, teamRoleIds:string[], warnings:string[]} | {ok:false, status:number, body:object}>}
 */
async function moveToCategory(tk, categoryId, { actorId, panel, cause }) {
  const bot = await botTicketAction({
    action: "category", serverId: tk.serverId, channelId: tk.channelId, ...openerOf(tk), categoryId, actorId,
    // homeTeam: наблюдателите на формата, ако тикетът вече е местен веднъж.
    teamRoleIds: [...(panel?.supportRoleIds || []), ...(panel?.observerRoleIds || []), ...(panel?.homeTeam?.observerRoleIds || [])],
  }, MOVE_TIMEOUT);
  if (bot.timedOut) return BOT_TIMEOUT;
  if (!bot.ok && bot.code === "THREAD") return refusal(409, "THREAD", "A thread has no category.");
  if (!bot.ok && bot.code === "BAD_CATEGORY") return refusal(400, "BAD_CATEGORY", "Category not found.");
  if (!bot.ok && bot.code === "CATEGORY_FULL") return refusal(409, "CATEGORY_FULL", "This category already has 50 channels.");
  if (!bot.ok) return botRefusal(bot.error);
  // Каналът вече е преместен. Записът падне ли, човекът го научава: второ „Премести“ го довършва.
  const move = ticketMoveSchema.safeParse({ ...bot.result, categoryId, cause });
  const { teamRoleIds, refused } = move.success
    ? await recordTicketMove(tk, move.data, { actorId, via: "dashboard" }).catch((e) => { console.error(`[ticket:move] ${tk.id}: ${e?.message}`); return {}; })
    : {};
  if (refused === "closed") return MOVED_CLOSED;
  if (!teamRoleIds) return refusal(refused ? 409 : 500, "MOVE_NOT_SAVED", "The channel was moved, but the change was not saved. Move it again.");
  return { ok: true, teamRoleIds, warnings: bot.warnings };
}

// 3.24.0: /ticket move от таблото — друга категория, правата идват от нея (docs/TICKET_MOVE_PRIORITY_SPEC.md).
router.post("/:serverId/:ticketId/category", requireServerAdmin, requirePremium("ticket.escalate"), async (req, res, next) => {
  const categoryId = String(req.body?.categoryId || "");
  if (!SNOWFLAKE.test(categoryId)) return res.status(400).json({ error: "Choose a category.", code: "BAD_CATEGORY" });
  try {
    const tk = await activeTicket(req, res);
    if (!tk) return;
    if (!tk.channelId) return res.status(409).json({ error: "This ticket has no channel.", code: "NO_CHANNEL" });
    const moved = await moveToCategory(tk, categoryId, { actorId: req.user.id, panel: await loadTicketPanel(tk) });
    return moved.ok ? res.json(moved) : send(res, moved);
  } catch (err) { next(err); }
});

// ─── POST /api/tickets/:serverId/:ticketId/members ───────────────────────────
router.post("/:serverId/:ticketId/members", requireServerAdmin, async (req, res, next) => {
  const userId = String(req.body?.userId || "");
  const action = req.body?.action;
  if (!SNOWFLAKE.test(userId) || !["add", "remove"].includes(action)) return res.status(400).json({ error: "Choose a member and add or remove." });
  try {
    const tk = await activeTicket(req, res);
    if (!tk) return;
    if (!tk.channelId) return res.status(409).json({ error: "This ticket has no channel.", code: "NO_CHANNEL" });
    // Отворилият (3.24.2): решението се записва преди Discord — иначе следващото местене би го върнало. Откаже ли
    // Discord, записът се връща, но само ако тази заявка го е сменила (иначе би изтрил чуждо по-ново решение);
    // изтече ли времето — не, защото ботът може да довърши.
    const opener = userId === tk.creatorId;
    const out = action === "remove";
    if (opener && !(await setOpenerRemoved(tk, out))) return ticketClosed(res);
    const bot = await botTicketAction({ action, serverId: tk.serverId, channelId: tk.channelId, userId, opener, actorId: req.user.id });
    if (opener && !bot.ok && !bot.timedOut && tk.creatorRemoved !== out) await setOpenerRemoved(tk, !out);
    if (!bot.ok && bot.code === "NOT_A_MEMBER") return res.status(400).json({ error: "This is not a member of the server.", code: "NOT_A_MEMBER" });
    if (!bot.ok) return botFailed(res, bot.error);
    await writeAudit({ actorId: req.user.id, serverId: tk.serverId, action: action === "add" ? "TICKET_MEMBER_ADDED" : "TICKET_MEMBER_REMOVED", targetId: tk.id, metadata: { userId, via: "dashboard" } });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ─── DELETE /api/tickets/:serverId/:ticketId ─────────────────────────────────
// Р3.1 (3.17.0): операторът (контролерът на тикетите) трие затворен тикет от СВОЯ
// сървър — заедно със съобщенията и транскрипта (каскада). Отвореният още има канал в
// Discord: първо се затваря. Тикет на друг сървър → 404 (не издаваме, че съществува).
// Одитът пази само номера и кой е отворил тикета — никакво съдържание.
// RB3 (финално ревю, 16.12.2026): след записа в базата ботът трие и канала в Discord.
// Без това каналът на затворен тикет оставаше с цялата история. Ботът не успя (няма
// право, недостъпен) → редът пак е изтрит, а `channelDeleted: false` казва на таблото
// да предупреди администратора. Каналът се трие САМО след успешно условно триене.
router.delete("/:serverId/:ticketId", requireServerAdmin, async (req, res, next) => {
  try {
    const t = await prisma.ticket.findUnique({
      where: { id: req.params.ticketId },
      select: { id: true, serverId: true, number: true, status: true, creatorId: true, channelId: true },
    });
    if (!t || t.serverId !== req.params.serverId) return res.status(404).json({ error: "Ticket not found" });
    if (!["CLOSED", "ARCHIVED"].includes(t.status)) return res.status(409).json({ error: "Close the ticket first", code: "TICKET_OPEN" });
    // Условно (ревю на Кодаджията, 16.12.2026): ако бутонът в Discord го е отворил наново
    // между проверката и триенето, нищо не се трие. Съобщенията падат с каскада.
    const del = await prisma.ticket.deleteMany({ where: { id: t.id, serverId: req.params.serverId, status: { in: ["CLOSED", "ARCHIVED"] } } });
    if (del.count === 0) return res.status(409).json({ error: "Close the ticket first", code: "TICKET_OPEN" });
    await writeAudit({ actorId: req.user.id, serverId: t.serverId, action: "TICKET_DELETED", targetId: t.id, metadata: { number: t.number, creatorId: t.creatorId, via: "dashboard" } });
    let channelDeleted = null;
    if (t.channelId) {
      const bot = await notifyBotVerbose("TICKET_CHANNEL_DELETE", { serverId: t.serverId, channelId: t.channelId });
      channelDeleted = bot?.ok === true;
    }
    res.json({ ok: true, channelDeleted });
  } catch (err) { next(err); }
});

router.get("/:serverId/:ticketId", requireServerAdmin, async (req, res, next) => {
  try {
    const ticket = await prisma.ticket.findFirst({
      where: { id: req.params.ticketId, serverId: req.params.serverId },
      include: {
        creator: PUBLIC_USER,
        assignee: PUBLIC_USER,
        panel: true,
        application: {
          include: { form: { include: { questions: { orderBy: { order: "asc" } } } } },
        },
        messages: { orderBy: { createdAt: "asc" } },
      },
    });

    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    // К2.4 — съобщенията, коментарът, причината и кандидатурата излизат открити (К2.6: неотворимото е null).
    res.json(publicTicket(openTicket(ticket)));
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/tickets/:serverId/:ticketId/close ──────────────────────────────

router.post("/:serverId/:ticketId/close", requireServerAdmin, async (req, res, next) => {
  const reason = typeof req.body?.reason === "string" ? req.body.reason : undefined;

  try {
    // Т2/Т14: същото условно затваряне като от бота (статус, транскрипт, одит,
    // webhook TICKET_CLOSE). После ботът прави Discord частта по ЕДИН път.
    const r = await closeTicketIfOpen(req.params.ticketId, {
      serverId: req.params.serverId,
      closedById: req.user.id,
      reason,
      source: "dashboard",
    });
    if (!r.ok) {
      if (r.code === "NOT_FOUND") return res.status(404).json({ error: "Ticket not found" });
      return res.status(400).json({ error: "Ticket is already closed" });
    }
    const { ticket, archiveUrl } = r;
    const base = archiveBase(req);

    // Tell bot to finalize the Discord side (closed category / thread lock,
    // Reopen/Delete message, transcript post, DM, rating, log) — НЕ да трие канала.
    // Тих провал = „затворен" тикет в базата + ОТВОРЕН канал в Discord
    // (лъжещ успех). Записът е валиден, затова не грешка, а botWarning.
    const closeResult = await notifyBotVerbose("TICKET_CLOSE", {
      ticketId: ticket.id,
      serverId: req.params.serverId,
      channelId: ticket.channelId,
      archiveUrl,
      fullArchiveUrl: base ? `${base}${archiveUrl}` : archiveUrl,
      reason: ticket.closeReason,
      closedById: req.user.id,
    });
    const botWarning = closeResult?.botError
      ? `Ticket closed, but the Discord channel was not: ${String(closeResult.botError).slice(0, 300)}`
      : null;

    const updated = { ...publicTicket(ticket), messages: undefined, creator: undefined, assignee: undefined, closedBy: undefined, panel: undefined, server: undefined };
    res.json(botWarning ? { ...updated, botWarning } : updated);
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/tickets/:serverId/:ticketId/claim ──────────────────────────────

router.post("/:serverId/:ticketId/claim", requireServerAdmin, requirePremium("ticket.claim"), async (req, res, next) => {
  try {
    const existing = await prisma.ticket.findFirst({
      where: { id: req.params.ticketId, serverId: req.params.serverId },
      select: { id: true, status: true, assigneeId: true },
    });
    if (!existing) return res.status(404).json({ error: "Ticket not found" });
    // Т4: claim само на OPEN тикет — условен запис, чужд claim не се краде.
    const won = await prisma.ticket.updateMany({
      where: { id: req.params.ticketId, serverId: req.params.serverId, status: "OPEN" },
      data: { assigneeId: req.user.id, status: "CLAIMED", lastActivityAt: new Date() },
    });
    if (won.count === 0) {
      return res.status(409).json({
        error: existing.status === "CLAIMED" ? "Ticket is already claimed" : "Ticket is not open",
        code: existing.status === "CLAIMED" ? "ALREADY_CLAIMED" : "NOT_OPEN",
      });
    }
    const ticket = openTicket(await prisma.ticket.findUnique({ where: { id: req.params.ticketId }, select: TICKET_COLUMNS }));

    const claimResult = await notifyBotVerbose("TICKET_CLAIMED", {
      ticketId: ticket.id,
      serverId: req.params.serverId,
      channelId: ticket.channelId,
      claimerId: req.user.id,
    });
    const botWarning = claimResult?.botError
      ? `Claimed, but Discord was not notified: ${String(claimResult.botError).slice(0, 300)}`
      : null;

    res.json(botWarning ? { ...ticket, botWarning } : ticket);
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/tickets/:serverId/:ticketId/unclaim ────────────────────────────

router.post("/:serverId/:ticketId/unclaim", requireServerAdmin, async (req, res, next) => {
  try {
    const existing = await prisma.ticket.findFirst({
      where: { id: req.params.ticketId, serverId: req.params.serverId },
      select: { id: true },
    });
    if (!existing) return res.status(404).json({ error: "Ticket not found" });
    // Само CLAIMED → OPEN: иначе unclaim „съживяваше“ затворен тикет.
    const won = await prisma.ticket.updateMany({
      where: { id: req.params.ticketId, serverId: req.params.serverId, status: "CLAIMED" },
      data: { assigneeId: null, status: "OPEN" },
    });
    if (won.count === 0) return res.status(409).json({ error: "Ticket is not claimed", code: "NOT_CLAIMED" });
    res.json(openTicket(await prisma.ticket.findUnique({ where: { id: req.params.ticketId }, select: TICKET_COLUMNS })));
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/tickets/:serverId/:ticketId/reply ──────────────────────────────
// Отговор на тикет директно от dashboard-а — ботът публикува embed в тикет
// канала от името на staff члена, без той да влиза в Discord.

const replySchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Reply cannot be empty")
    .max(1500, "Reply is too long (max 1500 characters)"),
});

router.post("/:serverId/:ticketId/reply", requireServerAdmin, async (req, res, next) => {
  try {
    const parsed = replySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues?.[0]?.message || "Invalid reply" });
    }

    // Mass-mention неутрализация: @everyone/@here стават плейн текст (без "@").
    // Ботът праща и allowedMentions:{parse:[]} — defense in depth.
    const content = parsed.data.content.replace(/@(everyone|here)/g, "$1");

    const ticket = await prisma.ticket.findFirst({
      // IDOR guard: тикетът трябва да принадлежи точно на ТОЗИ сървър —
      // никога lookup само по ticketId от клиента.
      where: { id: req.params.ticketId, serverId: req.params.serverId },
      select: { id: true, status: true, channelId: true, number: true, firstResponseAt: true },
    });

    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    if (ticket.status === "CLOSED" || ticket.status === "ARCHIVED") {
      return res.status(400).json({ error: "Ticket is closed — it can no longer receive replies" });
    }
    if (!ticket.channelId) {
      return res.status(400).json({ error: "Ticket has no Discord channel to reply into" });
    }

    const result = await sendTicketReply({
      serverId: req.params.serverId,
      channelId: ticket.channelId,
      content,
      authorName: req.user.username,
      authorId: req.user.id,
      ticketId: ticket.id,
      number: ticket.number,
    });

    if (!result?.ok) {
      // null = ботът не отговори; { ok:false, reason } = жив, но отказа (няма
      // канал, няма права). Различни поправки → различни съобщения.
      return res.status(502).json({
        error: result
          ? `The reply was not delivered — the bot answered: ${String(result.reason).slice(0, 300)}`
          : "The bot is unreachable right now — the reply was not delivered. Please try again in a moment.",
      });
    }

    // Записваме TicketMessage директно: messageCreate listener-ът на бота
    // ИГНОРИРА бот съобщения (bot/src/events/messageCreate.js:
    // `if (message.author.bot) return`), затова embed-ът от бота никога няма
    // да се логне сам в transcript-а — този запис е каноничният, няма дублаж.
    const message = await prisma.ticketMessage.create({
      data: {
        ticketId: ticket.id,
        authorId: req.user.id,
        authorTag: `${req.user.username} (via dashboard)`,
        // К2.3 — отговорът на екипа се пази запечатан (схемата вече го ограничава до 1500 знака).
        content: sealText(content),
      },
    });

    // Т14: отговорът от таблото е активност на екипа — вдига lastActivityAt и
    // (първия път) firstResponseAt. Иначе: фалшива SLA аларма и авто-затваряне,
    // докато екипът отговаря активно. Вторично: провал не губи доставения отговор.
    const now = new Date();
    await prisma.ticket
      .update({
        where: { id: ticket.id },
        data: { lastActivityAt: now, ...(!ticket.firstResponseAt && { firstResponseAt: now }) },
      })
      .catch((e) => console.warn(`[tickets] activity bump failed for ${ticket.id}: ${e?.message}`));

    res.status(201).json({ ...message, content });
  } catch (err) {
    next(err);
  }
});

// Note: PDF export is handled by /api/export/:serverId/ticket/:ticketId/pdf (see export.js)
// which uses pdfkit to generate a real PDF. This route previously returned HTML
// with a .html extension and has been removed.

export default router;
