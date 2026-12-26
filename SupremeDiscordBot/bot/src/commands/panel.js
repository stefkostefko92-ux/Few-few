// bot/src/commands/panel.js
import { MessageFlags, SlashCommandBuilder, PermissionFlagsBits } from "discord.js";
import api, { getPanel, markPanelSpawned } from "../utils/api.js";
import { buildPanelMessage } from "../utils/embed.js";
import { friendlyError } from "../utils/friendlyError.js";
import { CMD_DESC_L10N } from "../utils/commandLocalizations.js";

export default {
  data: new SlashCommandBuilder()
    .setName("panel")
    .setDMPermission(false)
    .setDescription("Manage ticket panels")
    .setDescriptionLocalizations(CMD_DESC_L10N.panel)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub.setName("spawn")
        .setDescription("Post a ticket panel in this channel")
        .addStringOption((opt) =>
          opt.setName("name").setDescription("Panel name").setRequired(true).setAutocomplete(true)
        )
    ),

  async autocomplete(interaction) {
    try {
      const { data } = await api.get(`/bot/server/${interaction.guildId}`);
      const focused = interaction.options.getFocused().toLowerCase();
      const panels = (data.panels || []).filter((p) => p.name.toLowerCase().includes(focused));
      await interaction.respond(panels.slice(0, 25).map((p) => ({ name: p.name, value: p.id })));
    } catch {
      await interaction.respond([]);
    }
  },

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (sub === "spawn") {
      const panelId = interaction.options.getString("name");

      try {
        const panel = await getPanel(panelId, { serverId: interaction.guildId });
        if (!panel) return interaction.editReply("❌ Panel not found.");

        const { embeds, components } = buildPanelMessage(panel);
        const msg = await interaction.channel.send({ embeds, components });

        await markPanelSpawned(panel.id, interaction.channelId, msg.id, interaction.guildId);
        await interaction.editReply(`✅ Panel **${panel.name}** spawned successfully!`);
      } catch (err) {
        await interaction.editReply(friendlyError(err, interaction));
      }
    }
  },
};
