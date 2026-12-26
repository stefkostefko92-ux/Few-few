// bot/src/utils/ticketLog.js
// Лог на тикет събития + парсване на цвят. Изнесени от interactionCreate.js, за да
// ги ползват и ticketLifecycle.js / formSession.js без цикличен импорт.
import { BRAND } from "./colors.js";

export function parseColor(hex) {
  if (!hex) return BRAND;
  const clean = String(hex).replace("#", "");
  const n = parseInt(clean, 16);
  return Number.isFinite(n) ? n : BRAND;
}

export async function logTicketEvent(guild, logChannelId, eventType, data) {
  const logChannel = guild.channels.cache.get(logChannelId) || await guild.channels.fetch(logChannelId).catch(() => null);
  if (!logChannel) return;

  const { ticketNumber, padding = 4, channel, user, actor, reason, color, extra } = data;
  const ticketTag = `#${String(ticketNumber ?? "").padStart(padding, "0")}`;

  const icons = {
    OPEN:       "🎫",
    CLOSE:      "🔒",
    REOPEN:     "🔓",
    CLAIM:      "👋",
    UNCLAIM:    "✋",
    DELETE:     "🗑️",
    RENAME:     "✏️",
    TRANSCRIPT: "📜",
  };

  // 3.12: името на канала като текст, не <#id>. Връзката става „#unknown“ щом каналът
  // бъде изтрит, а дневникът трябва да се чете и после (заявка на собственика,
  // пример: „Ticket other-testerinodriverino24 delete - #XXXX“).
  const channelName = typeof channel?.name === "string" ? channel.name.replace(/[\r\n]+/g, " ").trim().slice(0, 100) : "";

  const lines = [
    user ? `**User**: <@${user.id}>${user.username ? ` (${user.username})` : ""}` : null,
    actor && (!user || actor.id !== user.id) ? `**By**: <@${actor.id}>` : null,
    reason ? `**Reason**: ${reason}` : null,
    extra ? `**Info**: ${extra}` : null,
  ].filter(Boolean).join("\n");

  await logChannel.send({
    embeds: [{
      title: `${icons[eventType] || "ℹ️"} Ticket ${channelName ? `${channelName} ` : ""}${String(eventType).toLowerCase()} - ${ticketTag}`.slice(0, 256),
      description: lines || undefined, // празно описание Discord отхвърля
      color: color ?? BRAND,
      timestamp: new Date().toISOString(),
    }],
  }).catch(() => {});
}
