// bot/src/commands/count.js
// 3.17.0 (Р1) — /count number:<1–999 999 999>: броене без четене на съобщения.
// Преди ботът четеше всяко съобщение в канала за броене (Message Content). Сега се брои с
// тази команда или със споменаване „@Supreme 12“ (utils/minigames.js). Съдията е бекендът,
// а редът по сървър е общ за двата пътя (една опашка).
import { SlashCommandBuilder, MessageFlags } from "discord.js";
import { t, resolveLang } from "../i18n/index.js";
import { CMD_DESC_L10N } from "../utils/commandLocalizations.js";
import { getGameSettings } from "../utils/game.js";
import { countFromCommand, countResultLines } from "../utils/minigames.js";

export const COUNT_MAX = 999_999_999;

export default {
  data: new SlashCommandBuilder()
    .setName("count")
    .setDescription("Add the next number in the counting channel")
    .setDescriptionLocalizations(CMD_DESC_L10N.count)
    .setDMPermission(false)
    .addIntegerOption((o) => o
      .setName("number")
      .setDescription("The next number")
      .setRequired(true)
      .setMinValue(1)
      .setMaxValue(COUNT_MAX)),
  async execute(interaction) {
    // Език + настройки са мрежа → първо публичен defer (3-секундният прозорец на Discord).
    // При отказ публичният отговор се маха и остава лична бележка — същият модел като /wyr
    // (одит на Дискорджията 25.09.2026).
    await interaction.deferReply();
    const [lang, settings] = await Promise.all([resolveLang(interaction), getGameSettings(interaction.guildId)]);
    const refuse = async (content) => {
      await interaction.deleteReply().catch(() => {});
      return interaction.followUp({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    };
    if (!settings?.enabled) return refuse(t("game.disabled", lang));
    if (!settings.countingChannelId) return refuse(t("game.counting.noChannel", lang));
    if (settings.countingChannelId !== interaction.channelId) {
      return refuse(t("game.counting.notHere", lang, { channel: `<#${settings.countingChannelId}>` }));
    }

    const number = interaction.options.getInteger("number");
    const userId = interaction.user.id;
    const res = await countFromCommand(interaction.guildId, userId, number);
    if (res.ignored) return refuse(t("game.counting.busy", lang));

    // Реакция върху interaction е невъзможна → резултатът е в самия отговор (Р1.4).
    const lines = res.ok
      ? [t("game.counting.ok", lang, { emoji: res.record ? "🥇" : "✅", user: `<@${userId}>`, number: res.number }), ...countResultLines(res, userId, lang)]
      : countResultLines(res, userId, lang);
    return interaction.editReply({ content: lines.join("\n"), allowedMentions: { users: [userId] } });
  },
};
