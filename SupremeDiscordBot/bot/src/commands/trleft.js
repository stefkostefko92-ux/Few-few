// bot/src/commands/trleft.js
// 3.20.0 — /trleft [user]: колко остава до края на временните роли. За всички; отговорът е съобщение в канала,
// като на /tr, и не казва кой ги е дал. Критерии: docs/TEMP_ROLES_SPEC.md, ВР2.
import { SlashCommandBuilder } from "discord.js";
import api from "../utils/api.js";
import { t, resolveLang, resolveLangForGuild } from "../i18n/index.js";
import { CMD_DESC_L10N } from "../utils/commandLocalizations.js";
import { friendlyError } from "../utils/friendlyError.js";
import { formatLeft } from "../utils/tempRoles.js";
import { refusePrivately } from "../utils/refusePrivately.js";

const SHOWN = 15; // толкова се побират в 2000 знака и на най-дългия превод

export default {
  data: new SlashCommandBuilder()
    .setName("trleft")
    .setDescription("See how much time is left on temporary roles")
    .setDescriptionLocalizations(CMD_DESC_L10N.trleft)
    .setDMPermission(false)
    .addUserOption((o) => o.setName("user").setDescription("Whose roles (leave empty for yours)")),
  async execute(interaction) {
    await interaction.deferReply();
    const userId = (interaction.options.getUser("user") || interaction.user).id;
    const user = `<@${userId}>`;
    const [lang, res] = await Promise.all([
      resolveLangForGuild(interaction.guildId), // съобщението е за целия канал, не за питащия
      api.get(`/bot/temp-roles/${interaction.guildId}/member/${userId}`).catch((err) => ({ err })),
    ]);
    if (res.err) {
      return refusePrivately(interaction, friendlyError(res.err, interaction, t("tr.err.UNAVAILABLE", await resolveLang(interaction))));
    }
    const roles = Array.isArray(res.data?.roles) ? res.data.roles : [];

    const now = Date.now();
    const lines = roles.slice(0, SHOWN).flatMap((r) => {
      const at = Date.parse(r.expiresAt);
      return [
        t("tr.left", lang, { user, role: `<@&${r.roleId}>`, time: formatLeft(at - now, lang) }),
        `-# ${t("tr.until", lang, { at: `<t:${Math.floor(at / 1000)}:f>` })}`,
      ];
    });
    if (!lines.length) lines.push(t("tr.left.none", lang, { user }));
    if (roles.length > SHOWN) lines.push(t("tr.left.more", lang, { count: roles.length - SHOWN }));
    return interaction.editReply({ content: lines.join("\n"), allowedMentions: { parse: [] } });
  },
};
