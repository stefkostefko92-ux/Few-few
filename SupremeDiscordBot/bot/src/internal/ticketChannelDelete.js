// bot/src/internal/ticketChannelDelete.js
// RB3 (финално ревю на 3.17.0): затворен тикет, изтрит от таблото, губи и канала си в
// Discord. Бекендът вече е изтрил реда условно и праща ID-тата от своята база.
// Трием само канал от СЪЩИЯ сървър. Изчезнал канал е успех (каквото искаме вече е
// станало). Липсващо право е честен провал — таблото казва на администратора.
// DC3 (финално ревю): ако white-label клиентът няма право, опитва и главният, щом е в сървъра.
import { invalidateTicketChannel } from "../utils/ticketCaches.js";

const SNOWFLAKE = /^\d{15,22}$/;
const UNKNOWN_CHANNEL = 10003;
const MISSING_PERMISSIONS = 50013;

// Отказ, при който има смисъл да опита следващият клиент (друг бот, други права).
const RETRYABLE = new Set(["MISSING_PERMISSIONS", "DELETE_FAILED", "FETCH_FAILED"]);

async function guildOf(c, serverId) {
  if (!c?.guilds) return null;
  return c.guilds.cache.get(serverId) || await c.guilds.fetch(serverId).catch(() => null);
}

/** HTTP статусът за отговора на маршрута /internal/ticket-channel-delete. */
export function channelDeleteStatus(r) {
  if (r?.ok) return 200;
  return r?.code === "BAD_REQUEST" ? 400 : 502;
}

/**
 * @param {Array} clients white-label клиентът (ако има) и после главният
 * @param {{serverId: string, channelId: string}} body
 * @returns {Promise<{ok: true, gone?: true} | {ok: false, code: string}>}
 */
export async function deleteTicketChannel(clients, { serverId, channelId } = {}) {
  if (!SNOWFLAKE.test(String(serverId || "")) || !SNOWFLAKE.test(String(channelId || ""))) {
    return { ok: false, code: "BAD_REQUEST" };
  }
  let last = { ok: false, code: "GUILD_NOT_FOUND" };
  for (const c of clients) {
    const guild = await guildOf(c, serverId);
    if (!guild) continue;
    last = await deleteInGuild(guild, serverId, channelId);
    if (!RETRYABLE.has(last.code)) return last; // успех, изчезнал или чужд канал — край
  }
  return last;
}

async function deleteInGuild(guild, serverId, channelId) {
  let channel;
  try {
    channel = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId);
  } catch (err) {
    if (err?.code === UNKNOWN_CHANNEL) {
      invalidateTicketChannel(channelId);
      return { ok: true, gone: true };
    }
    return { ok: false, code: "FETCH_FAILED" };
  }
  if (!channel) {
    invalidateTicketChannel(channelId);
    return { ok: true, gone: true };
  }
  if ((channel.guildId || channel.guild?.id) !== serverId) return { ok: false, code: "FOREIGN_CHANNEL" };

  try {
    await channel.delete("Ticket deleted from the dashboard");
  } catch (err) {
    if (err?.code === UNKNOWN_CHANNEL) {
      invalidateTicketChannel(channelId);
      return { ok: true, gone: true };
    }
    return { ok: false, code: err?.code === MISSING_PERMISSIONS ? "MISSING_PERMISSIONS" : "DELETE_FAILED" };
  }
  invalidateTicketChannel(channelId);
  return { ok: true };
}
