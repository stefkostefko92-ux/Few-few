// bot/src/utils/api.js
import axios from "axios";

// API_SECRET е споделената тайна между бота и backend-а. Никога не падаме на
// слаб дефолт ("changeme") — това би оставило internal API-то отворено, ако
// тайната не е зададена. Fail-fast при стартиране вместо мълчалива несигурност.
const API_SECRET = process.env.API_SECRET;
if (!API_SECRET) {
  throw new Error("API_SECRET е задължителен (липсва в средата) — спирам стартирането.");
}

const api = axios.create({
  baseURL: process.env.API_URL || "http://localhost:3000/api",
  headers: { "x-bot-secret": API_SECRET },
  timeout: 10000,
});

export default api;

// Convenience helpers

export async function getServer(serverId) {
  const { data } = await api.get(`/bot/server/${serverId}`);
  return data;
}

export async function registerServer(guild) {
  const { data } = await api.post("/bot/server/register", {
    id: guild.id,
    name: guild.name,
    icon: guild.icon,
    ownerId: guild.ownerId,
  });
  return data;
}

// 3.16.0: причината от /new не се праща при създаването на тикета — тя остава в
// самия тикет и служи само за търсене в базата знания (suggestKbArticle).
export async function createTicket(serverId, panelId, creatorId, channelId, formId = null, creatorRoleIds = []) {
  try {
    const { data } = await api.post("/bot/ticket/create", {
      serverId, panelId, creatorId, channelId,
      // v60: формата, от която е тикетът (настройките и лимитите са нейни). Ролите на човека са за
      // приоритета по роля (3.24.0) — бекендът ги сверява с формата и не ги пази.
      ...(formId && { formId, creatorRoleIds }),
    });
    return data;
  } catch (err) {
    // Return the error payload so caller can handle maxOpenPerUser gracefully
    if (err?.response?.data?.code) return err.response.data;
    throw err;
  }
}

/** Махнал ли е екипът отворилия (3.24.2): махнат не се връща при местене. Само за отворен тикет; хвърля при отказ. */
export const markOpenerRemoved = (ticket, removed) =>
  api.post(`/bot/ticket/${ticket.id}/opener`, { serverId: ticket.serverId, removed });

export async function logTicketMessage(ticketId, authorId, authorTag, content, attachments = [], messageId = null) {
  const { data } = await api.post(`/bot/ticket/${ticketId}/message`, {
    authorId, authorTag, content, attachments, messageId,
  });
  return data;
}

/**
 * v36 — отбелязва в тикет транскрипта, че съобщение е редактирано или изтрито.
 * Съобщение извън тикет канал → backend връща 204 и няма какво да правим,
 * затова повикващият може да игнорира резултата.
 *
 * @param {string} messageId Discord ID на съобщението
 * @param {"edit"|"delete"} action
 * @param {string} [content] новият текст (само при edit)
 */
export async function markTicketMessage(messageId, action, content) {
  const { data } = await api.patch(`/bot/ticket-message/${messageId}`, { action, content });
  return data;
}

export async function closeTicketApi(ticketId, closedById, reason) {
  const { data } = await api.post(`/bot/ticket/${ticketId}/close`, { closedById, reason });
  return data;
}

/**
 * Подава кандидатура. Връща `{ ok: true, application }` или `{ ok: false, ... }`.
 *
 * ЗАЩО не хвърля (Кодаджията, одит кръг 2, 07.08.2026): сървърът вече отказва с
 * 403/429 при затворена форма, изчерпан таван или активен cooldown — правила,
 * които клиентът ПЛАЩА. Дотук тези отговори излизаха като axios изключение,
 * `formSession` го гълташе в общ catch и кандидатът получаваше „подадено“.
 * Тоест платената функция работеше, а човекът срещу нея беше лъган.
 */
export async function submitApplication(serverId, formId, userId, answers, reviewMessageId, reviewChannelId) {
  try {
    const { data } = await api.post("/bot/application/submit", {
      serverId, formId, userId, answers, reviewMessageId, reviewChannelId,
    });
    return { ok: true, application: data };
  } catch (err) {
    const res = err?.response;
    // Само ОТКАЗ по правило се превежда; мрежов/сървърен срив се вдига нагоре,
    // за да не се представи авария за „формата е затворена“.
    if (res && res.status >= 400 && res.status < 500) {
      return {
        ok: false,
        status: res.status,
        code: res.data?.code || null,
        error: res.data?.error || null,
        remainingSeconds: res.data?.remainingSeconds ?? null,
      };
    }
    throw err;
  }
}

// `withSiblings` иска и останалите панели от СЪЩОТО групово съобщение — нужно
// САМО при редакция (пресглобяване). НЕ го ползвай на горещия път (клик на
// бутон): там всяка допълнителна заявка яде от 3-секундния ack бюджет.
// `serverId` е ЗАДЪЛЖИТЕЛЕН: backend-ът търси панела по (id, serverId) — id от
// друг сървър връща 404 (червен екип, 10.10.2026: `/panel spawn` с чужд id).
export async function getPanel(panelId, { withSiblings = false, serverId } = {}) {
  const params = { serverId };
  if (withSiblings) params.siblings = "1";
  const { data } = await api.get(`/bot/panel/${panelId}`, { params });
  return data;
}

export async function markPanelSpawned(panelId, channelId, messageId, serverId) {
  const { data } = await api.patch(`/bot/panel/${panelId}/spawned`, { serverId, channelId, messageId });
  return data;
}

export async function updateApplicationReviewMessage(appId, reviewMessageId, reviewChannelId) {
  const { data } = await api.patch(`/bot/application/${appId}`, { reviewMessageId, reviewChannelId });
  return data;
}

export async function isBlacklisted(userId) {
  const { data } = await api.get(`/bot/user/${userId}/blacklisted`);
  return data.blacklisted;
}

// Native Discord monetization — forward a gateway entitlement event to the
// backend (mounted at /api/discord). `type` is "create" | "update" | "delete".
// The x-bot-secret header is already set on the `api` instance, so only the bot
// can grant/revoke Premium this way. Fields map from the discord.js Entitlement.
export async function sendEntitlement(type, entitlement) {
  const { data } = await api.post("/discord/entitlement", {
    type,
    entitlement: {
      id: entitlement.id,
      skuId: entitlement.skuId,
      guildId: entitlement.guildId ?? null,
      userId: entitlement.userId ?? null,
      endsAt: entitlement.endsTimestamp ?? null,
      // v3.3 — типът и `deleted` флагът стигат до backend-а: refund идва като
      // deleted=true и трябва да сваля достъпа независимо от вида събитие.
      type: entitlement.type ?? null,
      deleted: entitlement.deleted ?? null,
    },
  });
  return data;
}

// v3.3 — SUBSCRIPTION_CREATE/UPDATE/DELETE (Premium App Subscription). Само
// състояние („подновява се“/„изтича на …“) — правата идват от entitlement-а.
// Статусът се праща като СУРОВО число: discord-api-types 0.38.48 обявява
// Ending=1/Inactive=2, а документацията — Inactive=1/Ending=2; преводът е на
// едно място в backend/src/lib/discordSubscription.js, по документацията.
export async function sendSubscription(type, subscription) {
  const { data } = await api.post("/discord/subscription", {
    type,
    subscription: {
      id: subscription.id,
      userId: subscription.userId ?? null,
      skuIds: subscription.skuIds ?? [],
      entitlementIds: subscription.entitlementIds ?? [],
      renewalSkuIds: subscription.renewalSkuIds ?? null,
      status: typeof subscription.status === "number" ? subscription.status : null,
      currentPeriodStart: subscription.currentPeriodStartTimestamp ?? null,
      currentPeriodEnd: subscription.currentPeriodEndTimestamp ?? null,
      canceledAt: subscription.canceledTimestamp ?? null,
    },
  });
  return data;
}

// ─── Canned responses (/tag) — v2.9 ────────────────────────────────────────

export async function getTags(serverId) {
  const { data } = await api.get(`/bot/tag/${serverId}`);
  return data;
}

export async function createTag(serverId, name, content, createdBy, isPremium) {
  const { data } = await api.post("/bot/tag", { serverId, name, content, createdBy, isPremium });
  return data;
}

export async function deleteTag(serverId, name) {
  const { data } = await api.delete(`/bot/tag/${serverId}/${encodeURIComponent(name)}`);
  return data;
}

export async function useTag(serverId, name) {
  const { data } = await api.post(`/bot/tag/${serverId}/${encodeURIComponent(name)}/use`);
  return data;
}

export async function getStats(serverId) {
  const { data } = await api.get(`/bot/stats/${serverId}`);
  return data;
}

// ─── Knowledge Base (v32) — auto-suggest on new tickets ────────────────────

export async function suggestKbArticle(serverId, query) {
  const { data } = await api.get(`/bot/kb/${serverId}/suggest`, { params: { q: query || "" } });
  return data.article || null;
}

export async function sendKbFeedback(articleId, helpful) {
  const { data } = await api.post(`/bot/kb/${articleId}/feedback`, { helpful });
  return data;
}

// Startup convergence: POST the application's FULL active entitlement list so
// the backend can grant anything missed while offline and revoke servers whose
// entitlement expired/was refunded meanwhile. Discord never redelivers
// entitlement gateway events, so this sweep is the source of truth on boot.
export async function reconcileEntitlements(entitlements, listedAt = null) {
  const { data } = await api.post("/discord/entitlements/reconcile", {
    listedAt,
    entitlements: entitlements.map((e) => ({
      id: e.id,
      skuId: e.skuId,
      guildId: e.guildId ?? null,
      userId: e.userId ?? null,
      endsAt: e.endsTimestamp ?? null,
      type: e.type ?? null,
      deleted: e.deleted ?? null,
    })),
  });
  return data;
}
