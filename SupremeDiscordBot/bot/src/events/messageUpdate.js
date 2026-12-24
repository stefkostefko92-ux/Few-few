// bot/src/events/messageUpdate.js
// Server Event Logging — category "messages", action "message_edit".
// Изисква GuildMessages + MessageContent intents и Partials.Message (стар
// пост извън кеша идва partial — тогава старото съдържание е неизвестно).
// Закача се и на white-label клиентите (clientManager.loadEventModules).

import { logServerEvent, isEventCategoryEnabled, yieldToOtherBot } from "../utils/serverEventLog.js";
import { markTicketMessage } from "../utils/api.js";
import { ticketChannelState } from "../utils/ticketChannel.js";

function tagOf(user) {
  if (!user) return null;
  return user.discriminator && user.discriminator !== "0"
    ? `${user.username}#${user.discriminator}`
    : user.username;
}

export default {
  name: "messageUpdate",
  once: false,
  async execute(oldMessage, newMessage) {
    try {
      const guildId = newMessage.guildId || newMessage.guild?.id;
      if (!guildId) return;

      // ── Одитна следа в ТИКЕТ транскрипта (v36) ──────────────────────────
      // Независимо от Server Event Logging: транскриптът е одитен документ и
      // трябва да знае, че съобщение е редактирано, дори собственикът да не е
      // включил логването на съобщения. 3.15.2: текстът тръгва САМО от тикет
      // канал — преди отиваше към бекенда от всеки канал (той връщаше 204), а
      // пред Discord декларираме, че извън тикетите съдържание не се обработва.
      // На заден план (Кодаджията): бавен бекенд не бива да бави лога по-долу с до 10 s.
      const state = ticketChannelState(newMessage.channelId).catch(() => "unknown");
      if (!newMessage.author?.bot && !newMessage.partial && newMessage.content != null) {
        const newContent = newMessage.content;
        state.then((s) => s === "ticket" && markTicketMessage(newMessage.id, "edit", newContent)).catch(() => {});
      }

      // ── Server Event Logging (отделна, изборна функция) ─────────────────
      // Евтин гейт ПРЕДИ REST fetch-а — иначе всяка редакция във всеки guild
      // дърпа съобщението дори с изключено логване (Кодаджията). guildId е
      // наличен и на partial съобщение.
      if (!(await isEventCategoryEnabled(guildId, "messages"))) return;
      // Р6 (3.17.0): тикет канал → редакцията е в транскрипта, не в лог канала;
      // „не знам“ → нищо (fail closed).
      if ((await state) !== "none") return;

      // Partial НОВО съобщение → дръпни го (без него няма какво да логнем).
      if (newMessage.partial) {
        newMessage = await newMessage.fetch().catch(() => null);
        if (!newMessage) return;
      }
      const guild = newMessage.guild;
      if (!guild?.id) return;
      if (newMessage.author?.bot) return; // ботски embeds (панели/анкети) шумят

      const before = oldMessage?.partial ? null : (oldMessage?.content ?? null);
      const after = newMessage.content ?? "";

      // Discord емитва messageUpdate и при добавен link preview / embed —
      // съдържанието е същото → не е редакция, не логваме шум.
      if (before !== null && before === after) return;

      if (before === null) await yieldToOtherBot(newMessage.client, guild);
      await logServerEvent(newMessage.client, guild, {
        category: "messages",
        action: "message_edit",
        dedupe: `message_edit:${newMessage.id}`,
        targetId: newMessage.author?.id || null,
        targetTag: tagOf(newMessage.author),
        channelId: newMessage.channelId,
        metadata: {
          before: before ?? "(unknown — message was not cached)",
          after,
          messageUrl: newMessage.url,
        },
      });
    } catch (err) {
      console.warn(`[messageUpdate] error: ${err?.message}`);
    }
  },
};
