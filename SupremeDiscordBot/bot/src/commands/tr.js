// bot/src/commands/tr.js
// 3.20.0 — /tr user role hours: роля за определен брой часове. Правата и записът — utils/tempRoles.js, същият
// път като в таблото. Критерии: docs/TEMP_ROLES_SPEC.md, ВР1.
import { SlashCommandBuilder, MessageFlags, PermissionFlagsBits } from "discord.js";
import { t, resolveLang } from "../i18n/index.js";
import { CMD_DESC_L10N } from "../utils/commandLocalizations.js";
import { grantTempRole } from "../utils/tempRoles.js";

export const MAX_HOURS = 8760; // една година — същото като TEMP_ROLE_MAX_HOURS в бекенда

export default {
  data: new SlashCommandBuilder()
    .setName("tr")
    .setDescription("Give someone a role for a number of hours")
    .setDescriptionLocalizations(CMD_DESC_L10N.tr)
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addUserOption((o) => o.setName("user").setDescription("Who gets the role").setRequired(true))
    .addRoleOption((o) => o.setName("role").setDescription("Which role").setRequired(true))
    .addIntegerOption((o) => o.setName("hours").setDescription("For how many hours (24 = one day, 168 = one week)")
      .setRequired(true).setMinValue(1).setMaxValue(MAX_HOURS)),
  async execute(interaction) {
    // Публичен отговор: екипът вижда кой какво е дал. При отказ той се маха и причината е само за човека (като /count).
    await interaction.deferReply();
    const userId = interaction.options.getUser("user").id;
    const roleId = interaction.options.getRole("role").id;
    const hours = interaction.options.getInteger("hours");
    const [lang, r] = await Promise.all([
      resolveLang(interaction),
      // Скритата команда не е проверка: администратор може да я отвори за всеки. Правото се гледа там, на живо.
      grantTempRole(interaction.client, { serverId: interaction.guildId, actorId: interaction.user.id, userId, roleId, hours, via: "discord" }),
    ]);
    if (!r.ok) {
      await interaction.deleteReply().catch(() => {});
      return interaction.followUp({ content: t(`tr.err.${r.code}`, lang), flags: MessageFlags.Ephemeral });
    }
    const ts = Math.floor(Date.parse(r.expiresAt) / 1000);
    const lines = [t("tr.given", lang, { user: `<@${userId}>`, role: `<@&${roleId}>`, at: `<t:${ts}:f>`, left: `<t:${ts}:R>` })];
    if (r.extended) lines.push(t("tr.extended", lang));
    else if (r.hadRole) lines.push(t("tr.hadRole", lang));
    return interaction.editReply({ content: lines.join("\n"), allowedMentions: { parse: [] } });
  },
};
