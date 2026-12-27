// backend/src/services/botNotifier.js
import axios from "axios";
import { prisma } from "../lib/prisma.js";
import { DM_PURPOSES } from "../lib/dmPurposes.js";

/**
 * Send an event notification to the Discord bot's internal HTTP server.
 * The bot listens on its own port for these webhook-style events.
 * Env vars are read lazily inside the function to ensure dotenv has loaded.
 */
export async function notifyBot(event, data) {
  const BOT_API_URL = process.env.BOT_API_URL || "http://bot:3001"; // docker service name
  const API_SECRET = process.env.API_SECRET;

  if (!API_SECRET) {
    console.error("notifyBot: API_SECRET not set — cannot communicate with bot");
    return null;
  }

  try {
    const res = await axios.post(
      `${BOT_API_URL}/internal/${event.toLowerCase().replace(/_/g, "-")}`,
      data,
      {
        headers: { "x-bot-secret": API_SECRET },
        timeout: 10000,
      }
    );
    return res.data;
  } catch (err) {
    // Log but don't crash — bot might be temporarily offline
    console.error(`Failed to notify bot of event [${event}]:`, err?.response?.data || err.message);
    return null;
  }
}

/**
 * Изпраща лично съобщение (DM) до Discord потребител през бота.
 * Продуктът няма имейл инфраструктура → това е каналът за транзакционни
 * известия по абонамента (изтичащ пробен период, провалено плащане).
 *
 * Ползва СЪЩИЯ вътрешен канал като notifyBot (x-bot-secret / API_SECRET) —
 * не въвежда нов secret.
 *
 * Връща:
 *   { ok: true }                      — доставено
 *   { ok: false, reason: "..." }      — ТРАЙНА пречка (DM затворен, блокиран
 *                                       бот, непознат потребител) → няма смисъл
 *                                       от повторен опит
 *   null                              — ВРЕМЕНЕН провал (ботът е недостъпен,
 *                                       timeout, 5xx) → повикващият може да
 *                                       опита пак по-късно
 * Никога не хвърля — известието е страничен ефект, не бизнес-ефект.
 *
 * @param {string} userId Discord user ID (снежинка, /^\d{17,20}$/)
 * @param {object} embed  Discord embed обект (title/description/color/fields…)
 * @param {{ purpose: string, serverId?: string, ticketId?: string }} opts
 *        К11.2: целта от lib/dmPurposes.js и контекстът, по който се сверява получателят.
 *        Отказ → { ok:false, reason:"dm_purpose_not_allowed" | "dm_recipient_mismatch" }.
 *        (Самата функция е по-долу, след notifyBotVerbose.)
 */
/**
 * Като notifyBot, но при провал връща { botError } вместо null — за маршрутите,
 * които показват причината на човека. „Bot is offline" при жив бот (одит
 * 09.08.2026: групово публикуване) беше точно това смачкване: ботът казваше
 * „Channel X not found" / „Invalid emoji", backend-ът връщаше null, UI лъжеше.
 *
 * `timedOut`: ботът не отговори навреме — това НЕ е отказ, той може да довърши след нас.
 */
const NO_ANSWER = new Set(["ECONNABORTED", "ETIMEDOUT", "ECONNRESET"]);
export async function notifyBotVerbose(event, data, { timeout = 15000 } = {}) {
  const BOT_API_URL = process.env.BOT_API_URL || "http://bot:3001";
  const API_SECRET = process.env.API_SECRET;
  if (!API_SECRET) return { botError: "API_SECRET not set" };
  try {
    const res = await axios.post(
      `${BOT_API_URL}/internal/${event.toLowerCase().replace(/_/g, "-")}`,
      data,
      { headers: { "x-bot-secret": API_SECRET }, timeout },
    );
    return res.data;
  } catch (err) {
    // Някои маршрути на бота казват причината в `error`, други в `reason`.
    const body = err?.response?.data;
    const botReason = typeof body?.error === "string" ? body.error : typeof body?.reason === "string" ? body.reason : null;
    const reason = botReason || err?.message || "bot unreachable";
    console.error(`notifyBotVerbose [${event}]:`, reason);
    // botStatus: HTTP кодът от бота (няма отговор → null). lib/announce.js различава 4xx
    // (окончателно — съобщението/каналът ги няма) от временен провал.
    // botReason: само причина, казана от самия бот (не текстът на axios).
    return { botError: reason, botStatus: err?.response?.status ?? null, botReason, timedOut: !err?.response && NO_ANSWER.has(err?.code) };
  }
}

// К11.2 — ЛС само с цел и само до получателя, когото целта позволява.
// Без цел/с непозната цел → { ok:false, reason:"dm_purpose_not_allowed" }, без бота.
// Грешен получател (или липсващ контекст) → { ok:false, reason:"dm_recipient_mismatch" }.
// Получателят се смята от НАШАТА база по serverId/ticketId, не от повикващия.
// Ботът (`/internal/...`) проверява целта и формата на embed-а отново (К11.3).
const SNOWFLAKE_RE = /^\d{17,20}$/;
const isSnowflake = (v) => typeof v === "string" && SNOWFLAKE_RE.test(v);

// Кой е единственият допустим получател за целта. `null` = няма такъв (затворено).
async function expectedRecipient(recipient, { serverId, ticketId }) {
  if (recipient === "main_owner") {
    const main = process.env.MAIN_OWNER_ID;
    return isSnowflake(main) ? main : null;
  }
  if (typeof serverId !== "string" || !serverId) return null;
  if (recipient === "server_owner") {
    const server = await prisma.server.findUnique({ where: { id: serverId }, select: { id: true, ownerId: true } });
    return server?.ownerId ?? null;
  }
  if (recipient === "ticket_assignee_or_owner") {
    if (typeof ticketId !== "string" || !ticketId) return null;
    // Изолация по сървър: тикет от чужд сървър не се намира.
    const ticket = await prisma.ticket.findFirst({
      where: { id: ticketId, serverId },
      select: { id: true, serverId: true, assigneeId: true, server: { select: { ownerId: true } } },
    });
    if (!ticket || ticket.serverId !== serverId) return null;
    // Назначен тикет → само назначеният (както праща scheduler.js).
    return ticket.assigneeId || ticket.server?.ownerId || null;
  }
  return null;
}

export async function dmUser(userId, embed, opts) {
  const { purpose, serverId, ticketId } = opts ?? {};
  // Собствен ключ, не `in`: „toString“/„__proto__“ идват от прототипа.
  if (typeof purpose !== "string" || !Object.hasOwn(DM_PURPOSES, purpose)) {
    return { ok: false, reason: "dm_purpose_not_allowed" };
  }
  if (!isSnowflake(userId)) return { ok: false, reason: "dm_recipient_mismatch" };
  if (!embed || typeof embed !== "object" || Array.isArray(embed)) return { ok: false, reason: "missing_userId_or_embed" };
  let expected;
  try {
    expected = await expectedRecipient(DM_PURPOSES[purpose].recipient, { serverId, ticketId });
  } catch (err) {
    // Базата мигна → временен провал (повикващият може да опита пак); dmUser не хвърля.
    console.error(`dmUser [${purpose}]: проверката на получателя се провали: ${err?.code || err?.message}`);
    return null;
  }
  if (!expected || expected !== userId) return { ok: false, reason: "dm_recipient_mismatch" };
  // serverId: сървър само с бранд бот няма общ сървър с главния → ботът опитва и през бранд бота.
  return notifyBot("DM_USER", { userId, embed, purpose, ...(serverId && { serverId }) });
}

/**
 * Публикува отговор от dashboard-а в Discord тикет канала — ботът праща embed
 * от името на staff члена („Име · via dashboard“), без staff-ът да влиза в
 * Discord. Ползва СЪЩИЯ вътрешен канал като notifyBot (x-bot-secret).
 *
 * Връща:
 *   { ok: true, messageId }      — доставено в канала
 *   { ok: false, reason: "..." } — ботът отказа (несъществуващ канал и т.н.)
 *   null                         — ботът е недостъпен (timeout, 5xx, мрежа)
 * Никога не хвърля — повикващият решава как да докладва провала.
 *
 * @param {object} p
 * @param {string} p.channelId  Discord channel/thread ID на тикета
 * @param {string} p.content    Изчистеният текст на отговора (без mass mentions)
 * @param {string} p.authorName Показвано име на staff члена
 * @param {string} p.authorId   Discord user ID на staff члена (за одит в бота)
 * @param {string} p.ticketId   Ticket ID (за логове)
 * @param {number} [p.number]   Пореден номер на тикета (за footer „Ticket #N“)
 */
export async function sendTicketReply({ serverId, channelId, content, authorName, authorId, ticketId, number }) {
  if (!channelId || !content) return { ok: false, reason: "missing_channelId_or_content" };
  // Тестер (15.12.2026): notifyBot смачкваше ВСЕКИ не-2xx до null, а ботът
  // връща 502 { ok:false, reason } и когато е жив, но няма канал или права →
  // таблото казваше „ботът е недостъпен“. Отказът с причина вече стига до човека.
  const r = await notifyBotVerbose("TICKET_REPLY", { serverId, channelId, content, authorName, authorId, ticketId, number });
  if (r?.ok) return r;
  if (r?.botStatus && r.botReason) return { ok: false, reason: r.botReason };
  return null;
}

/**
 * Каже на бота да приведе работещите white-label клиенти към ЕФЕКТИВНИЯ tier.
 *
 * Викай след ВСЯКА промяна, която може да смени дали сървър има право на бранд
 * бот, БЕЗ да пипа `customBotToken`: отмяна/refund/chargeback, дунинг
 * деактивация, изтичане на grace или на безплатния грант. Смяната на самия
 * токен минава през WHITELABEL_UPDATE (servers.js) и не се нуждае от това.
 *
 * `single serverId` → целенасочен рестарт на един клиент; без него → пълна
 * реконсилиация (за преходи, където се засягат много сървъри наведнъж).
 * Fire-and-forget: провалът само отлага сваляне до периодичната метла на бота —
 * никога не бива да поваля паричния път, който го извика.
 */
export async function reconcileWhitelabel(serverId) {
  if (serverId) return notifyBot("WHITELABEL_UPDATE", { serverId }).catch(() => null);
  return notifyBot("WHITELABEL_RECONCILE", {}).catch(() => null);
}
