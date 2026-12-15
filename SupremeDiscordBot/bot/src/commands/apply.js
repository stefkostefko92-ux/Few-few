// bot/src/commands/apply.js
import { MessageFlags, SlashCommandBuilder } from "discord.js";
import api from "../utils/api.js";
import { runFormSession } from "../utils/formSession.js";
import { CMD_DESC_L10N } from "../utils/commandLocalizations.js";
import { checkAccessGate, formGateSettings } from "../utils/accessGate.js";
import { resolveLang } from "../i18n/index.js";

export default {
  data: new SlashCommandBuilder()
    .setName("apply")
    .setDMPermission(false)
    .setDescription("Submit an application")
    .setDescriptionLocalizations(CMD_DESC_L10N.apply)
    .addStringOption((opt) =>
      opt.setName("form").setDescription("Name of the application form").setRequired(true).setAutocomplete(true)
    ),

  async autocomplete(interaction) {
    try {
      const { data } = await api.get(`/bot/server/${interaction.guildId}`);
      const focused = interaction.options.getFocused().toLowerCase();
      const appForms = (data.forms || []).filter(
        (f) => f.isApplication && f.name.toLowerCase().includes(focused)
      );
      await interaction.respond(
        appForms.slice(0, 25).map((f) => ({ name: f.name, value: f.id }))
      );
    } catch {
      await interaction.respond([]);
    }
  },

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const formId = interaction.options.getString("form");

    try {
      const { data: server } = await api.get(`/bot/server/${interaction.guildId}`);
      const form = server.forms?.find((f) => f.id === formId);

      if (!form || !form.isApplication) {
        return interaction.editReply("❌ Application form not found.");
      }

      // 3.12: вратата на формата (задължителни и забранени роли) важи и за /apply —
      // досега командата я заобикаляше изцяло.
      const gate = checkAccessGate({ member: interaction.member, settings: formGateSettings(form), lang: await resolveLang(interaction) });
      if (!gate.allowed) return interaction.editReply({ content: gate.message });

      await interaction.editReply("📬 Check your DMs to start your application!");
      await runFormSession(interaction, form, { id: null, name: form.name, supportRoleIds: [], categoryId: null });
    } catch (err) {
      await interaction.editReply(`❌ ${err?.response?.data?.error || err.message}`);
    }
  },
};
