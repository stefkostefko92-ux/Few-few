// bot/src/commands/tr.js
// 3.20.0 — /tr user role time: роля за „1h“ или „1d“. Правата и записът — utils/tempRoles.js, същият път като в
// таблото. Критерии: docs/TEMP_ROLES_SPEC.md, ВР1.
import { SlashCommandBuilder, MessageFlags, PermissionFlagsBits } from "discord.js";
import { t, resolveLang, resolveLangForGuild } from "../i18n/index.js";
import { CMD_DESC_L10N } from "../utils/commandLocalizations.js";
import { grantTempRole, formatFor } from "../utils/tempRoles.js";

const MAX_HOURS = 8760; // една година — същото като TEMP_ROLE_MAX_HOURS в бекенда
const UNITS = { h: "h", "ч": "h", d: "d", "д": "d" };

/** „1h“, „1d“, „1ч“, „1д“; число без буква е в часове. null = не се разбира или е извън 1 час – 365 дни. */
function parseTime(text) {
  const [, digits, letter = "h"] = /^(\d{1,4})\s*([hdчд])?$/.exec(String(text ?? "").trim().toLowerCase()) || [];
  const n = Number(digits), unit = UNITS[letter], hours = unit === "d" ? n * 24 : n;
  return hours >= 1 && hours <= MAX_HOURS ? { n, unit, hours } : null;
}

export default {
  data: new SlashCommandBuilder()
    .setName("tr")
    .setDescription("Give someone a role for a number of hours or days")
    .setDescriptionLocalizations(CMD_DESC_L10N.tr)
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addUserOption((o) => o.setName("user").setDescription("Who gets the role").setRequired(true))
    .addRoleOption((o) => o.setName("role").setDescription("Which role").setRequired(true))
    .addStringOption((o) => o.setName("time").setDescription("For how long: 1h = one hour, 1d = one day (up to 365d)")
      .setRequired(true)),
  async execute(interaction) {
    const time = parseTime(interaction.options.getString("time"));
    if (!time) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      return interaction.editReply({ content: t("tr.badTime", await resolveLang(interaction)) });
    }
    // Публичен отговор: екипът вижда кой какво е дал. При отказ той се маха и причината е само за човека (като /count).
    await interaction.deferReply();
    const userId = interaction.options.getUser("user").id;
    const roleId = interaction.options.getRole("role").id;
    const [lang, r] = await Promise.all([
      resolveLangForGuild(interaction.guildId), // съобщението е за целия канал, не за модератора
      // Скритата команда не е проверка: администратор може да я отвори за всеки. Правото се гледа там, на живо.
      grantTempRole(interaction.client, { serverId: interaction.guildId, actorId: interaction.user.id, userId, roleId, hours: time.hours, via: "discord" }),
    ]);
    if (!r.ok) {
      // Докато публичният отговор чака, първият followUp го редактира и причината става видима за всички.
      const cleared = await interaction.deleteReply().catch(() => interaction.editReply({ content: "❌" })).then(() => true, () => false);
      if (!cleared) return;
      return interaction.followUp({ content: t(`tr.err.${r.code}`, await resolveLang(interaction)), flags: MessageFlags.Ephemeral });
    }
    const ts = Math.floor(Date.parse(r.expiresAt) / 1000);
    const lines = [
      t("tr.given", lang, { user: `<@${userId}>`, role: `<@&${roleId}>`, time: formatFor(time.n, time.unit, lang) }),
      `-# ${t("tr.until", lang, { at: `<t:${ts}:f>` })}`,
    ];
    if (r.extended) lines.push(t("tr.extended", lang));
    else if (r.hadRole) lines.push(t("tr.hadRole", lang));
    return interaction.editReply({ content: lines.join("\n"), allowedMentions: { parse: [] } });
  },
};
