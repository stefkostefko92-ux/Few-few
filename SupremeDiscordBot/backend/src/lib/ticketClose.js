// backend/src/lib/ticketClose.js
// Т2 (LAUNCH_READINESS_SPEC) — ЕДНО затваряне на тикет за всички входове:
// бутон, `/ticket close`, таблото, неактивност, напуснал създател, изтрит канал.
//
// ЗАЩО УСЛОВЕН ЗАПИС: „прочети статуса, после запиши“ даваше двойно затваряне
// (две съобщения Reopen/Delete, два транскрипта) и затваряне на тикет, в който
// току-що е имало нова активност. Тук печели ТОЧНО един `updateMany` със старото
// състояние в условието; губещият получава `ok:false` и не прави нищо друго.
import { prisma } from "./prisma.js";
import { generateHtmlTranscript } from "../utils/archive.js";
import { ensureArchiveToken, tokenizedArchiveUrl } from "./archiveToken.js";
import { sealTranscript } from "./transcriptAtRest.js";
import { sealText, openTicket } from "./textAtRest.js";
import { withTranscriptLock, isLockTimeout } from "./transcriptLock.js";
import { awardTicketSlaXp } from "./game/xp.js";
import { writeAudit } from "./auditLog.js";
import { fireWebhooks } from "../services/webhooks.js";
import { normalizeTicketSettings } from "./ticketSettings.js";
import { ensureUserStub } from "./ensureUser.js";
import { TRANSCRIPT_INCLUDE } from "./transcriptInclude.js";

export const CLOSEABLE_STATUSES = ["OPEN", "CLAIMED"];
export const CLOSE_REASON_MAX = 1000;
export const CLOSER_NAME_MAX = 64;

const SNOWFLAKE = /^\d{15,22}$/;
// Управляващи и невидими символи за посока (RLO и др.) — нямат място в име в транскрипт.
const UNSAFE_NAME_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

/** Discord ID на затварящия или null (автоматично затваряне, нещо, което не е snowflake). */
function closerId(v) {
  return typeof v === "string" && SNOWFLAKE.test(v) ? v : null;
}

/** Името от Discord — изчистено, с таван; празно → null. */
function closerName(v) {
  if (typeof v !== "string") return null;
  const n = v.replace(UNSAFE_NAME_CHARS, "").trim().slice(0, CLOSER_NAME_MAX);
  return n || null;
}

/**
 * В транзакцията `tx`: условното затваряне (печели точно един), после тикетът с всичко за
 * затварянето и токенът на архива. `null` — не спечели (вече затворен, няма го, активен).
 */
async function claimAndLoad(tx, { ticketId, serverId, inactiveBefore, reason, closedById, closedByName }) {
  // 3.18.4: редът в users — в СЪЩАТА транзакция, преди записа, който сочи към него (FK). При
  // загубено затваряне редът остава (минимален: ID + име, както при създател и назначен), но
  // заместващо име се сменя само след спечелено затваряне (долу).
  if (closedById) await ensureUserStub(tx, closedById, { username: closedByName || undefined });
  const won = await tx.ticket.updateMany({
    where: {
      id: ticketId,
      status: { in: CLOSEABLE_STATUSES },
      ...(serverId && { serverId }),
      ...(inactiveBefore && { lastActivityAt: { lt: inactiveBefore } }),
    },
    // К2.2 — причината се пази запечатана; без причина остава null.
    data: { status: "CLOSED", closeReason: sealText(reason), closedAt: new Date(), closedById },
  });
  if (won.count === 0) return null;
  // Заместващо име (= самото ID, ensureUser.js) → истинското. Истинско име от таблото или
  // анонимизирано след изтриване по искане (lib/dsr.js) НЕ се пипа.
  if (closedById && closedByName) {
    await tx.user.updateMany({ where: { id: closedById, username: closedById }, data: { username: closedByName } });
  }

  // К2.4 — отворен веднъж тук: транскриптът, XP, одитът и отговорът към бота/таблото получават
  // открит текст, никога шифротекст.
  const t = openTicket(await tx.ticket.findUnique({
    where: { id: ticketId },
    include: {
      ...TRANSCRIPT_INCLUDE,
      panel: { select: { transcriptChannelId: true, name: true, slaFirstResponseMinutes: true, slaResolutionMinutes: true } },
      form: { select: { ticketSettings: true } },
      server: { select: { ...TRANSCRIPT_INCLUDE.server.select, archiveChannelId: true } },
    },
  }));
  // v60: тикет от форма — транскриптът и SLA (за XP) са на формата.
  if (t.formId && t.form) {
    const s = normalizeTicketSettings(t.form.ticketSettings);
    t.panel = {
      ...(t.panel || {}),
      transcriptChannelId: s.transcriptChannelId,
      slaFirstResponseMinutes: s.slaFirstResponseMinutes,
      slaResolutionMinutes: s.slaResolutionMinutes,
    };
  }
  delete t.form;
  // Токенът — през транзакцията: редът вече е заключен от нея (updateMany горе).
  const token = await ensureArchiveToken(t.id, t.archiveToken || null, tx);
  return { ticket: t, archiveUrl: tokenizedArchiveUrl(t.id, token) };
}

/**
 * @param {string} ticketId
 * @param {object} opts
 * @param {string} [opts.serverId]       ако е подаден — тикетът ТРЯБВА да е от този сървър (изолация)
 * @param {string|null} [opts.closedById]   Discord ID; не-snowflake → null (не се записва)
 * @param {string|null} [opts.closedByName] името от Discord — за „Closed by“ в транскрипта
 * @param {string|null} [opts.reason]
 * @param {Date|null} [opts.inactiveBefore] затваря само ако `lastActivityAt < inactiveBefore`
 * @param {"manual"|"inactivity"|"creator_left"|"channel_deleted"|"dashboard"} [opts.source]
 * @returns {Promise<{ok:true, ticket:object, archiveUrl:string}|{ok:false, code:"NOT_FOUND"|"ALREADY_CLOSED"|"ACTIVE_AGAIN"}>}
 */
export async function closeTicketIfOpen(ticketId, opts = {}) {
  const { inactiveBefore = null, source = "manual" } = opts;
  const closedById = closerId(opts.closedById);
  const closedByName = closedById ? closerName(opts.closedByName) : null;
  const serverId = typeof opts.serverId === "string" && opts.serverId ? opts.serverId : null;
  const reason = typeof opts.reason === "string" && opts.reason.trim()
    ? opts.reason.trim().slice(0, CLOSE_REASON_MAX)
    : null;

  // Затварянето и транскриптът — в ЕДНА транзакция под споделената заключалка с изтриването
  // по искане (lib/transcriptLock.js). Иначе изтриване между четенето и записа оставяше
  // името и текста на изтрития човек в транскрипта (ревю на Кодаджията 16.12.2026).
  const claim = { ticketId, serverId, inactiveBefore, reason, closedById, closedByName };
  let closed;
  try {
    closed = await withTranscriptLock(async (tx) => {
      const c = await claimAndLoad(tx, claim);
      if (!c) return null;
      await tx.ticket.update({
        where: { id: c.ticket.id },
        // Discord Developer Terms §5(c)(i) — транскриптът при покой е шифриран.
        data: { archiveHtml: sealTranscript(generateHtmlTranscript(c.ticket)), archiveUrl: c.archiveUrl },
      });
      return c;
    });
  } catch (err) {
    if (!isLockTimeout(err)) throw err;
    // Изтриване по искане държи заключалката по-дълго от чакането. Затваряме БЕЗ транскрипт —
    // с одит и webhook, както винаги. Транскриптът се генерира по-късно под заключалката, от
    // вече анонимизираните редове: при първото отваряне на архива (routes/archive.js) или от
    // нощното възстановяване. Иначе затварянето падаше, а при изтрит канал тикетът оставаше
    // OPEN — Discord праща събитието веднъж (ревю на Кодаджията 16.12.2026).
    console.warn(`[ticket:close] ${ticketId}: транскриптът се отлага — изтриване по искане държи заключалката`);
    closed = await prisma.$transaction(async (tx) => {
      const c = await claimAndLoad(tx, claim);
      if (c) await tx.ticket.update({ where: { id: c.ticket.id }, data: { archiveUrl: c.archiveUrl } });
      return c;
    });
  }

  if (!closed) {
    const cur = await prisma.ticket.findFirst({
      where: { id: ticketId, ...(serverId && { serverId }) },
      select: { status: true },
    });
    if (!cur) return { ok: false, code: "NOT_FOUND" };
    // Още отворен, но условието за неактивност не е изпълнено → има нова активност.
    if (CLOSEABLE_STATUSES.includes(cur.status)) return { ok: false, code: "ACTIVE_AGAIN" };
    return { ok: false, code: "ALREADY_CLOSED" };
  }

  const { ticket, archiveUrl } = closed;
  // Кандидатурата се зарежда само за транскрипта — отговорите не пътуват към бота и таблото.
  delete ticket.application;

  // v50 — XP за персонал, затворил тикет без пробив на SLA.
  if (closedById) awardTicketSlaXp(ticket, closedById)?.catch?.(() => {});

  await writeAudit({
    actorId: closedById || null,
    actorTag: closedById ? undefined : "SYSTEM",
    serverId: ticket.serverId,
    action: source === "inactivity" ? "TICKET_AUTO_CLOSED" : "TICKET_CLOSED",
    targetId: ticket.id,
    // KA: текстът на причината е запечатан в Ticket.closeReason — в одита само флаг (и за TICKET_AUTO_CLOSED).
    metadata: { hasReason: Boolean(reason), source },
  });

  // А2: webhook на ВСЕКИ път (бот, табло, планировчик) — на едно място.
  fireWebhooks(ticket.serverId, "TICKET_CLOSE", {
    ticketId: ticket.id,
    number: ticket.number,
    creatorId: ticket.creatorId,
    assigneeId: ticket.assigneeId,
    reason,
    closedBy: closedById,
    source,
  })?.catch?.(() => {});

  return { ok: true, ticket, archiveUrl };
}

/** Пълният адрес на архива: env има предимство, иначе от хедърите на заявката. */
export function archiveBase(req) {
  let base = process.env.FRONTEND_URL || process.env.ARCHIVE_BASE_URL || "";
  if (!base && req?.headers?.["x-forwarded-host"]) {
    const proto = req.headers["x-forwarded-proto"] || "https";
    base = `${proto}://${req.headers["x-forwarded-host"]}`;
  }
  if (!base && req?.headers?.host) base = `https://${req.headers.host}`;
  return base;
}
