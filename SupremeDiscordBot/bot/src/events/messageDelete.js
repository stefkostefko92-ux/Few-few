// bot/src/events/messageDelete.js
// Server Event Logging — category "messages", action "message_delete".
// Actor best-effort от audit log (MessageDelete) — Discord пише запис там САМО
// когато трие ДРУГ потребител (модератор); самоизтриване няма actor.
// Partials.Message: изтрит стар пост извън кеша идва без автор/съдържание.

import { logServerEvent, fetchAuditActor, isEventCategoryEnabled, yieldToOtherBot, AuditLogEvent } from "../utils/serverEventLog.js";
import api, { markTicketMessage } from "../utils/api.js";
import { ticketChannelState } from "../utils/ticketChannel.js";

function tagOf(user) {
  if (!user) return null;
  return user.discriminator && user.discriminator !== "0"
    ? `${user.username}#${user.discriminator}`
    : user.username;
}

export default {
  name: "messageDelete",
  once: false,
  async execute(message) {
    try {
      const guild = message.guild;
      if (!guild?.id) return;
      // Кеширан ботски пост (панел/анкета) — шум; при partial авторът е
      // неизвестен и пускаме лога (по-добре запис с "(unknown)", отколкото
      // сляпо петно за изтритото).
      // З9: изтрито съобщение с роли по реакция се маркира като непубликувано в таблото.
      // Съобщението е ботско → ПРЕДИ ранния изход за ботове; backend-ът е no-op за чужди съобщения.
      if (message.author?.bot || message.partial || !message.author) {
        api.post(`/bot/reaction-roles/message/${message.id}/deleted`, { serverId: guild.id }).catch(() => {});
      }
      if (message.author?.bot) return;

      // ── Одитна следа в ТИКЕТ транскрипта (v36) ──────────────────────────
      // Върви НЕЗАВИСИМО от Server Event Logging: изтриването не бива да е
      // начин да изчистиш следите си от одитния документ. Backend-ът връща
      // 204 за съобщения извън тикет канал. Съдържанието се запазва — само
      // се маркира като изтрито. Р8.1 (3.17.0): само ако каналът е тикет —
      // преди id-то на всяко изтрито съобщение от всеки канал тръгваше натам.
      const state = ticketChannelState(message.channelId).catch(() => "unknown");
      state.then((s) => s === "ticket" && markTicketMessage(message.id, "delete")).catch(() => {});

      // Гейт ПРЕДИ скъпия audit fetch — иначе всяко изтрито съобщение във
      // всеки guild бие fetchAuditLogs дори с изключено логване (rate limit).
      if (!(await isEventCategoryEnabled(guild.id, "messages"))) return;
      // Р6 (3.17.0): тикет канал → текстът е в транскрипта, не в лог канала;
      // „не знам“ → нищо (fail closed).
      if ((await state) !== "none") return;

      const actor = message.author?.id
        ? await fetchAuditActor(guild, AuditLogEvent.MessageDelete, message.author.id)
        : null;

      const attachmentCount = message.attachments?.size || 0;

      if (message.partial) await yieldToOtherBot(message.client, guild);
      await logServerEvent(message.client, guild, {
        category: "messages",
        action: "message_delete",
        dedupe: `message_delete:${message.id}`,
        targetId: message.author?.id || null,
        targetTag: tagOf(message.author),
        actorId: actor?.executorId || null,
        actorTag: actor?.executorTag || null,
        channelId: message.channelId,
        metadata: {
          content: message.partial || message.content == null
            ? "(unknown — message was not cached)"
            : (message.content || "(no text content)"),
          ...(attachmentCount && { attachments: attachmentCount }),
        },
      });
    } catch (err) {
      console.warn(`[messageDelete] error: ${err?.message}`);
    }
  },
};
