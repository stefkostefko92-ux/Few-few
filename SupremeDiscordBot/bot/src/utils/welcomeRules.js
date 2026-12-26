// bot/src/utils/welcomeRules.js
// Р4 (3.17.0): без непоискани лични съобщения. Преди ботът пращаше „welcome DM“
// на всеки нов член още при влизане — член, който не е поискал нищо, получаваше
// ЛС от бот. Сега приветствието в канала носи бутон „Send me the rules“ и текстът
// тръгва САМО към човека, който го натисне.
//
// Правила:
//   • бутонът е `welcome_rules:<guildId>` — от друг сървър не праща нищо;
//   • ЛС-то е изключено в таблото → нищо не тръгва, човекът получава бележка;
//   • дросел 60 s на човек и сървър — бутонът не става ЛС-спам;
//   • затворени ЛС (50007, 50278 — utils/discordErrors.js) → лична бележка как да ги отвори.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from "discord.js";
import api from "./api.js";
import { interpolate } from "./variables.js";
import { t, resolveLang } from "../i18n/index.js";
import { BRAND } from "./colors.js";
import { isDmClosedError } from "./discordErrors.js";

export const WELCOME_RULES_PREFIX = "welcome_rules:";
const THROTTLE_MS = 60_000;
const MAX_ENTRIES = 5_000;
const recent = new Map(); // `${guildId}:${userId}` → кога е пратено

/** Редът с бутона под приветствието в канала. */
export function welcomeRulesRow(guildId, lang = "en") {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${WELCOME_RULES_PREFIX}${guildId}`)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji("📬")
      .setLabel(t("welcomer.rules.button", lang).slice(0, 80)),
  );
}

function parseHex(hex) {
  if (!hex) return BRAND;
  const n = parseInt(String(hex).replace("#", ""), 16);
  return Number.isFinite(n) ? n : BRAND;
}

function throttled(key, now) {
  const at = recent.get(key);
  if (at && now - at < THROTTLE_MS) return true;
  if (recent.size >= MAX_ENTRIES) {
    for (const [k, v] of recent) if (now - v >= THROTTLE_MS) recent.delete(k);
    if (recent.size >= MAX_ENTRIES) recent.delete(recent.keys().next().value);
  }
  recent.set(key, now);
  return false;
}

/** Обработчикът на бутона — праща текста в ЛС на натисналия. */
export async function handleWelcomeRules(interaction) {
  const lang = await resolveLang(interaction).catch(() => "en");
  const say = (content) => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  const guildId = interaction.customId.slice(WELCOME_RULES_PREFIX.length);
  if (!interaction.guildId || guildId !== interaction.guildId) {
    return interaction.reply(say(t("welcomer.rules.off", lang)));
  }
  const userId = interaction.user.id;
  if (throttled(`${guildId}:${userId}`, Date.now())) {
    return interaction.reply(say(t("welcomer.rules.wait", lang)));
  }

  // Конфигурацията и ЛС-то минават през мрежата — отлагаме, за да не изтече
  // прозорецът от 3 s на Discord („This interaction failed“).
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const done = (key) => interaction.editReply({ content: t(key, lang), allowedMentions: { parse: [] } });

  let server;
  try {
    ({ data: server } = await api.get(`/bot/server/${guildId}`));
  } catch {
    recent.delete(`${guildId}:${userId}`);
    return done("welcomer.rules.failed");
  }
  if (!server?.welcomerDmEnabled || !server.welcomerDmMessage) {
    recent.delete(`${guildId}:${userId}`);
    return done("welcomer.rules.off");
  }

  const guild = interaction.guild;
  const ctx = {
    user: { id: userId, username: interaction.user.username, tag: interaction.user.tag },
    server: { id: guildId, name: guild?.name },
    memberCount: guild?.memberCount,
  };
  try {
    await interaction.user.send({
      embeds: [{
        title: `Welcome to ${guild?.name ?? "the server"}!`,
        description: interpolate(server.welcomerDmMessage, ctx),
        color: parseHex(server.welcomerEmbedColor),
        // Иконата на сървъра: получателят вижда откъде идва съобщението.
        thumbnail: guild?.iconURL?.({ size: 128 }) ? { url: guild.iconURL({ size: 128 }) } : undefined,
        footer: { text: guild?.name ?? "" },
        timestamp: new Date().toISOString(),
      }],
      allowedMentions: { parse: [] },
    });
  } catch (err) {
    recent.delete(`${guildId}:${userId}`);
    return done(isDmClosedError(err) ? "welcomer.rules.dmClosed" : "welcomer.rules.failed");
  }
  return done("welcomer.rules.sent");
}

export const __test = { recent, THROTTLE_MS };
