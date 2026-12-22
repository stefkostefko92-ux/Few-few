// bot/src/events/messageCreate.js
// Логва съобщения в тикет канали към DB transcript-а + sticky repost (v1.8).
// Изнесено от index.js в event модул, за да се закача И на главния клиент, И на
// всеки white-label клиент (clientManager.loadEventModules чете само /events/).
// Клиентът се взима от message.client (не се подава изрично).

import * as Sentry from "@sentry/node";
import api, { logTicketMessage } from "../utils/api.js";
import { onMessageForXp, getGameSettings } from "../utils/game.js";
import { onCounting, countNumberForMe } from "../utils/minigames.js";
import { firstSeen } from "../utils/messageDedupe.js";
import { scheduleStickyRepost } from "../utils/stickyRepost.js";
import { onBaitMessage } from "../utils/bait.js";
import { stickyCache, STICKY_CACHE_TTL } from "../utils/ticketCaches.js";
import { resolveTicketId } from "../utils/ticketChannel.js";

export default {
  name: "messageCreate",
  once: false,
  async execute(message) {
    if (message.author.bot) return;
    if (!message.guildId) return;
    // v52 — капан за спам ботове: съобщение в канала-капан не стига до нищо
    // друго (XP, counting, sticky…). Решава каналът, съдържанието не се чете.
    if (await onBaitMessage(message).catch(() => false)) return;
    // v50 — Server Season: брои събитието за XP (не чете съдържание). Fire-and-forget.
    onMessageForXp(message).catch(() => {});
    // Етап 3 — Counting: само в обявения counting канал И само при споменаване
    // на бота с числото (3.17.0 — голо число не се чете; другият път е `/count`).
    // Настройките са кеширани 60 s в utils/game.js; извън канала е един if.
    // И3: едно съобщение се брои веднъж — event модулите работят и за главния, и
    // за white-label клиента (един процес); без заявка вторият клиент виждаше
    // „грешно число“ за същото съобщение и нулираше броенето.
    // RB1: ключът го заявява само клиентът, който реално брои (споменат е и има число).
    // Иначе неспоменатият клиент, стигнал пръв, го взимаше и броенето се губеше.
    getGameSettings(message.guildId).then((s) => {
      if (countNumberForMe(message, s) === null) return null;
      if (!firstSeen(`count:${message.id}`)) return null;
      return onCounting(message, s);
    }).catch(() => {});

    // ═══ v1.8 Sticky Messages ═══
    // Ако каналът има sticky — преизпраща го най-долу. С debounce и заключване по канал
    // (utils/stickyRepost.js, одит за готовност 14.12.2026): рояк съобщения → едно
    // преизпращане, без дубликати от едновременни съобщения.
    try {
      let sticky;
      const cachedSticky = stickyCache.get(message.channelId);
      if (cachedSticky && cachedSticky.expiresAt > Date.now()) {
        sticky = cachedSticky.sticky; // null = confirmed no sticky for this channel
      } else {
        ({ data: sticky } = await api.get(`/bot/sticky/channel/${message.channelId}`).catch(() => ({ data: null })));
        stickyCache.set(message.channelId, { sticky: sticky || null, expiresAt: Date.now() + STICKY_CACHE_TTL });
      }
      if (sticky && sticky.enabled && sticky.content) {
        const channel = message.channel;
        scheduleStickyRepost(message.channelId, async () => {
          // Най-новото копие от кеша — може да е сменено между съобщенията.
          const cur = stickyCache.get(channel.id)?.sticky || sticky;
          if (!cur?.enabled || !cur.content) return;
          if (cur.currentMessageId) {
            try {
              const old = await channel.messages.fetch(cur.currentMessageId);
              await old.delete();
            } catch { /* already gone */ }
          }
          const embed = {
            description: cur.content,
            color: parseInt((cur.embedColor || "#00e5ff").replace("#", ""), 16),
          };
          if (cur.embedTitle) embed.title = cur.embedTitle;
          embed.footer = { text: "📌 Sticky" };
          const msg = await channel.send({ embeds: [embed] }).catch(() => null);
          if (msg) {
            cur.currentMessageId = msg.id; // keep the cached copy in sync
            await api.patch(`/bot/sticky/channel/${channel.id}`, { currentMessageId: msg.id }).catch(() => {});
          }
        });
      }
    } catch { /* non-fatal */ }

    try {
      // „Тикет ли е каналът“ ПРЕДИ текстът да напусне бота (utils/ticketChannel.js — същото
      // определение ползва и messageUpdate). null = не е тикет или не знам → нищо не се праща.
      const ticketId = await resolveTicketId(message.channelId);
      if (!ticketId) return;

      const attachments = [...message.attachments.values()].map((a) => a.url);
      const authorTag = message.author.discriminator && message.author.discriminator !== "0"
        ? `${message.author.username}#${message.author.discriminator}`
        : message.author.username;

      try {
        await logTicketMessage(
          ticketId,
          message.author.id,
          authorTag,
          message.content || "[attachment only]",
          attachments,
          // v36 — Discord ID-то е ключът, по който по-късно намираме реда при
          // редакция/изтриване. Без него одитната следа е невъзможна.
          message.id
        );
        // Uncomment for debugging: console.log(`[msg-log] ✓ ticket=${ticketId} by=${authorTag}`);
      } catch (err) {
        console.error(`[msg-log] ❌ Failed to log message for ticket ${ticketId}:`, err?.response?.status, err?.response?.data || err.message);
      }
    } catch (err) {
      console.error(`[msg-log] ❌ Unexpected error:`, err.message);
      if (process.env.SENTRY_DSN) Sentry.captureException(err);
    }
  },
};
