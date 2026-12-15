// bot/src/commands/setup.js
import {
  MessageFlags, SlashCommandBuilder, PermissionFlagsBits, ChannelType,
  ActionRowBuilder, ButtonBuilder, ButtonStyle,
  RoleSelectMenuBuilder, ChannelSelectMenuBuilder,
} from "discord.js";
import api from "../utils/api.js";
import { handlePanelUpdate } from "../internal/panelHandler.js";
import { friendlyError } from "../utils/friendlyError.js";
import { BRAND, SUCCESS } from "../utils/colors.js";
import { t, resolveLang, resolveLangForGuild } from "../i18n/index.js";
import { CMD_DESC_L10N } from "../utils/commandLocalizations.js";

const DASHBOARD_URL = process.env.DASHBOARD_URL || "https://supremebot.carbonstealth.eu";

export default {
  data: new SlashCommandBuilder()
    .setName("setup")
    .setDMPermission(false)
    .setDescription("Server setup commands")
    .setDescriptionLocalizations(CMD_DESC_L10N.setup)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub.setName("sync")
        .setDescription("Force-sync all panels and forms from the dashboard")
    )
    .addSubcommand((sub) =>
      sub.setName("wizard")
        .setDescription("Interactive quick-start wizard — support roles, ticket category, log channel")
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === "wizard") {
      return startSetupWizard(interaction);
    }

    // sub === "sync"
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      // Fetch fresh server config from API
      const { data: server } = await api.get(`/bot/server/${interaction.guildId}`);

      // Re-post all spawned panels. Групов панел (няколко панела в едно съобщение, общ
      // messageId) минава през същия път като таблото (handlePanelUpdate + siblings) и
      // всяко съобщение се редактира ВЕДНЪЖ — иначе последният панел би презаписал групата.
      let updated = 0;
      const seen = new Set();
      for (const panel of server.panels || []) {
        if (panel.channelId && panel.messageId) {
          if (seen.has(panel.messageId)) continue;
          seen.add(panel.messageId);
          try {
            if (await handlePanelUpdate(interaction.client, { panelId: panel.id, serverId: interaction.guildId })) updated++;
          } catch (e) {
            console.error(`Failed to update panel ${panel.id}:`, e.message);
          }
        }
      }

      const lang = await resolveLang(interaction);
      await interaction.editReply(t("setup.syncComplete", lang, { count: updated }));
    } catch (err) {
      await interaction.editReply(friendlyError(err, interaction));
    }
  },
};

// ─── Quick Setup wizard (4 steps, all ephemeral) ──────────────────────────────
// Последната стъпка записва избора като чернова на панел (28.11.2026; backend
// routes/bot_setup.js). Досега съветникът само показваше избраното.
// Session state lives in-memory keyed by `${guildId}:${userId}` — the wizard is
// a short-lived, single-user flow, so no Redis needed (form sessions use Redis
// because they cross DM/bot-restart boundaries; this doesn't).
const wizardSessions = new Map(); // key → { roleIds, categoryId, logChannelId, expiresAt }
const WIZARD_TTL = 10 * 60 * 1000; // 10 минути

function sessionKey(interaction) {
  return `${interaction.guildId}:${interaction.user.id}`;
}

/** Само съществуваща и неизтекла сесия — за последната стъпка (без нова празна). */
function peekSession(interaction) {
  const s = wizardSessions.get(sessionKey(interaction));
  return s && s.expiresAt > Date.now() ? s : null;
}

function getSession(interaction) {
  const key = sessionKey(interaction);
  const s = wizardSessions.get(key);
  if (s && s.expiresAt > Date.now()) return s;
  const fresh = { roleIds: [], categoryId: null, logChannelId: null, expiresAt: Date.now() + WIZARD_TTL };
  wizardSessions.set(key, fresh);
  return fresh;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of wizardSessions) if (v.expiresAt <= now) wizardSessions.delete(k);
}, 60_000).unref();

/**
 * Entry point — triggered by `/setup wizard` AND the `setup:start` button
 * posted in the guildCreate welcome message. Both paths need the same
 * server-side ManageGuild check: the button isn't gated by
 * setDefaultMemberPermissions the way the slash subcommand is.
 */
export async function startSetupWizard(interaction) {
  const lang = await resolveLang(interaction);
  if (!interaction.member?.permissions?.has(PermissionFlagsBits.ManageGuild)) {
    const payload = { content: t("setup.noPermission", lang), flags: MessageFlags.Ephemeral };
    return interaction.replied || interaction.deferred ? interaction.followUp(payload) : interaction.reply(payload);
  }

  wizardSessions.delete(sessionKey(interaction));
  const step1 = buildStep1(lang);
  return interaction.reply({ ...step1, flags: MessageFlags.Ephemeral });
}

/**
 * Routes every `setup:wizard:*` component interaction (role select, channel
 * selects, skip/finish buttons) to the right step.
 */
export async function handleSetupComponent(interaction) {
  const lang = await resolveLang(interaction);
  if (!interaction.member?.permissions?.has(PermissionFlagsBits.ManageGuild)) {
    return interaction.reply({ content: t("setup.noPermissionShort", lang), flags: MessageFlags.Ephemeral });
  }

  const id = interaction.customId;
  if (id === "setup:wizard:finish") return finishWizard(interaction, lang);
  const session = getSession(interaction);

  if (id === "setup:wizard:roles") {
    // @everyone има ID-то на сървъра — като роля за поддръжка би показал тикетите на всички.
    session.roleIds = (interaction.values || []).filter((r) => r !== interaction.guildId);
    return interaction.update(buildStep2(lang));
  }

  if (id === "setup:wizard:category") {
    session.categoryId = interaction.values?.[0] || null;
    return interaction.update(buildStep3(lang));
  }
  if (id === "setup:wizard:category:skip") {
    return interaction.update(buildStep3(lang));
  }

  if (id === "setup:wizard:log") {
    session.logChannelId = interaction.values?.[0] || null;
    return interaction.update(buildStep4(interaction, session, lang));
  }
  if (id === "setup:wizard:log:skip") {
    return interaction.update(buildStep4(interaction, session, lang));
  }

}

function dashboardRow(interaction, lang) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel(t("setup.openDashboard", lang))
      .setURL(`${DASHBOARD_URL}/dashboard/${interaction.guildId}/panels`),
  );
}

/**
 * „Създай панел“ — записва избора като ЧЕРНОВА на панел (не се публикува).
 * Сесията се маха ПРЕДИ заявката: второ натискане (или изтекла сесия) не прави втори панел.
 * Текстовете на панела са на езика на сървъра — членовете ги четат, не само този, който настройва.
 */
async function finishWizard(interaction, lang) {
  const session = peekSession(interaction);
  wizardSessions.delete(sessionKey(interaction));
  await interaction.deferUpdate();
  if (!session) {
    return interaction.editReply({
      embeds: [{ title: t("setup.step1.title", lang), description: t("setup.expired", lang), color: BRAND }],
      components: [],
    });
  }
  const panelLang = await resolveLangForGuild(interaction.guildId);
  try {
    const { data } = await api.post(`/bot/setup-wizard/${interaction.guildId}`, {
      userId: interaction.user.id,
      roleIds: session.roleIds,
      categoryId: session.categoryId,
      logChannelId: session.logChannelId,
      name: t("setup.panel.name", panelLang),
      title: t("setup.panel.title", panelLang),
      description: t("setup.panel.description", panelLang),
      buttonLabel: t("setup.panel.button", panelLang),
    });
    return interaction.editReply({
      embeds: [{
        title: t("setup.done.title", lang),
        description: t("setup.done.body", lang, { name: data?.name || t("setup.panel.name", panelLang) }),
        color: SUCCESS,
      }],
      components: [dashboardRow(interaction, lang)],
    });
  } catch (err) {
    const body = err?.response?.data;
    if (err?.response?.status === 403 && body?.code === "LIMIT_REACHED") {
      return interaction.editReply({
        embeds: [{ title: t("setup.limit.title", lang), description: t("setup.limit.body", lang, { limit: body.limit }), color: BRAND }],
        components: [dashboardRow(interaction, lang)],
      });
    }
    return interaction.editReply({ embeds: [], components: [], ...friendlyError(err, interaction) });
  }
}

function progressFooter(step, lang) {
  return { text: t("setup.footer", lang, { step }) };
}

function buildStep1(lang) {
  const select = new RoleSelectMenuBuilder()
    .setCustomId("setup:wizard:roles")
    .setPlaceholder(t("setup.step1.placeholder", lang))
    .setMinValues(0)
    .setMaxValues(5);

  return {
    embeds: [{
      title: t("setup.step1.title", lang),
      description: t("setup.step1.desc", lang),
      color: BRAND,
      footer: progressFooter(1, lang),
    }],
    components: [new ActionRowBuilder().addComponents(select)],
  };
}

function buildStep2(lang) {
  const select = new ChannelSelectMenuBuilder()
    .setCustomId("setup:wizard:category")
    .setPlaceholder(t("setup.step2.placeholder", lang))
    .setChannelTypes(ChannelType.GuildCategory)
    .setMinValues(1)
    .setMaxValues(1);

  const skipRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("setup:wizard:category:skip").setLabel(t("setup.skipButton", lang)).setStyle(ButtonStyle.Secondary)
  );

  return {
    embeds: [{
      title: t("setup.step1.title", lang),
      description: t("setup.step2.desc", lang),
      color: BRAND,
      footer: progressFooter(2, lang),
    }],
    components: [new ActionRowBuilder().addComponents(select), skipRow],
  };
}

function buildStep3(lang) {
  const select = new ChannelSelectMenuBuilder()
    .setCustomId("setup:wizard:log")
    .setPlaceholder(t("setup.step3.placeholder", lang))
    .setChannelTypes(ChannelType.GuildText)
    .setMinValues(0)
    .setMaxValues(1);

  const skipRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("setup:wizard:log:skip").setLabel(t("setup.skipButton", lang)).setStyle(ButtonStyle.Secondary)
  );

  return {
    embeds: [{
      title: t("setup.step1.title", lang),
      description: t("setup.step3.desc", lang),
      color: BRAND,
      footer: progressFooter(3, lang),
    }],
    components: [new ActionRowBuilder().addComponents(select), skipRow],
  };
}

function buildStep4(interaction, session, lang) {
  const none = `_${t("setup.summary.none", lang)}_`;
  const lines = [
    `**${t("setup.summary.roles", lang)}**: ${session.roleIds.length ? session.roleIds.map((r) => `<@&${r}>`).join(", ") : none}`,
    `**${t("setup.summary.category", lang)}**: ${session.categoryId ? `<#${session.categoryId}>` : none}`,
    `**${t("setup.summary.log", lang)}**: ${session.logChannelId ? `<#${session.logChannelId}>` : none}`,
  ];
  // Без роли тагът при нов тикет е празен — никой не научава (одит 15.12.2026).
  if (!session.roleIds.length) lines.push("", t("setup.summary.noRolesWarn", lang));
  const summary = lines.join("\n");

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("setup:wizard:finish").setLabel(t("setup.doneButton", lang)).setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel(t("setup.openDashboard", lang))
      .setURL(`${DASHBOARD_URL}/dashboard/${interaction.guildId}/panels`),
  );

  return {
    embeds: [{
      title: t("setup.step4.title", lang),
      description: `${summary}\n\n${t("setup.step4.body", lang)}`,
      color: BRAND,
      footer: progressFooter(4, lang),
    }],
    components: [row],
  };
}
