// bot/src/internal/ticketChannelDelete.js
// RB3 (финално ревю на 3.17.0): затворен тикет, изтрит от таблото, губи и канала си в
// Discord. Бекендът вече е изтрил реда условно и праща ID-тата от своята база.
// Трием само канал от СЪЩИЯ сървър. Изчезнал канал е успех (каквото искаме вече е
// станало). Липсващо право е честен провал — таблото казва на администратора.
import { invalidateTicketChannel } from "../utils/ticketCaches.js";

const SNOWFLAKE = /^\d{15,22}$/;
const UNKNOWN_CHANNEL = 10003;
const MISSING_PERMISSIONS = 50013;

async function findGuild(clients, serverId) {
  for (const c of clients) {
    if (!c?.guilds) continue;
    const g = c.guilds.cache.get(serverId) || await c.guilds.fetch(serverId).catch(() => null);
    if (g) return g;
  }
  return null;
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
  const guild = await findGuild(clients, serverId);
  if (!guild) return { ok: false, code: "GUILD_NOT_FOUND" };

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
