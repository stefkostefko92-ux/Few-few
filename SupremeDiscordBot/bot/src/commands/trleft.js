// bot/src/commands/trleft.js
// 3.20.0 — /trleft [user]: колко остава до края на временните роли. За всички; отговорът е само към питащия и
// не казва кой ги е дал. Критерии: docs/TEMP_ROLES_SPEC.md, ВР2.
import { SlashCommandBuilder, MessageFlags } from "discord.js";
import api from "../utils/api.js";
import { t, resolveLang } from "../i18n/index.js";
import { BRAND } from "../utils/colors.js";
import { CMD_DESC_L10N } from "../utils/commandLocalizations.js";
import { friendlyError } from "../utils/friendlyError.js";
import { formatLeft } from "../utils/tempRoles.js";

const SHOWN = 20;

export default {
  data: new SlashCommandBuilder()
    .setName("trleft")
    .setDescription("See how much time is left on temporary roles")
    .setDescriptionLocalizations(CMD_DESC_L10N.trleft)
    .setDMPermission(false)
    .addUserOption((o) => o.setName("user").setDescription("Whose roles (leave empty for yours)")),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const userId = (interaction.options.getUser("user") || interaction.user).id;
    const user = `<@${userId}>`;
    const [lang, res] = await Promise.all([
      resolveLang(interaction),
      api.get(`/bot/temp-roles/${interaction.guildId}/member/${userId}`).catch((err) => ({ err })),
    ]);
    if (res.err) return interaction.editReply(friendlyError(res.err, interaction, t("tr.err.UNAVAILABLE", lang)));
    const roles = Array.isArray(res.data?.roles) ? res.data.roles : [];
    if (!roles.length) return interaction.editReply({ content: t("tr.left.none", lang, { user }), allowedMentions: { parse: [] } });

    const now = Date.now();
    const lines = roles.slice(0, SHOWN).map((r) => {
      const at = Date.parse(r.expiresAt);
      return `<@&${r.roleId}> · **${formatLeft(at - now, lang)}** · <t:${Math.floor(at / 1000)}:f>`;
    });
    if (roles.length > SHOWN) lines.push(t("tr.left.more", lang, { count: roles.length - SHOWN }));
    return interaction.editReply({
      embeds: [{ color: BRAND, description: [t("tr.left.head", lang, { user }), "", ...lines].join("\n") }],
      allowedMentions: { parse: [] },
    });
  },
};
