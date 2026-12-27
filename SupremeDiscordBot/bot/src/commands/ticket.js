// bot/src/commands/ticket.js
import { ChannelType, MessageFlags, SlashCommandBuilder } from "discord.js";
import api from "../utils/api.js";
import { buildStatusEmbed } from "../utils/embed.js";
import { friendlyError } from "../utils/friendlyError.js";
import { INFO, WARNING } from "../utils/colors.js";
import { TICKET_PRIORITIES, priorityColor } from "../utils/priority.js";
import { t, resolveLang, resolveLangForGuild } from "../i18n/index.js";
import { describeTicketError, describeActionConflict } from "../utils/ticketErrors.js";
import { CMD_DESC_L10N } from "../utils/commandLocalizations.js";
import { announceTicketMoved, announceUserAdded, announceUserRemoved } from "../utils/ticketManage.js";
import { moveTicketToCategory } from "../utils/ticketCategory.js";
import { hideOpenerIfClosed } from "../utils/ticketLifecycle.js";
import { priorityPingPayload } from "../utils/ticketPing.js";
import { ourBotIds } from "../services/guildScope.js";

const MOVE_REFUSED = { THREAD: "tkt.moveThread", BAD_CATEGORY: "tkt.moveBadCategory", CATEGORY_FULL: "tkt.err.maxChannels" };
const NO_ACCESS = new Set([50001, 50013]); // Missing Access · Missing Permissions
// Съобщението в Discord е до 2000 знака, а сървърът — до 250 роли.
const MAX_ROLES_SHOWN = 20;
const mentions = (roleIds) => roleIds.slice(0, MAX_ROLES_SHOWN).map((id) => `<@&${id}>`).join(" ")
  + (roleIds.length > MAX_ROLES_SHOWN ? ` +${roleIds.length - MAX_ROLES_SHOWN}` : "");

/**
 * /ticket move (3.24.0, docs/TICKET_MOVE_PRIORITY_SPEC.md): друга категория, ролите — от нея, хората
 * в тикета остават. Проверката за Premium е ПРЕДИ Discord; записът — след него (той казва кои роли
 * имат достъп). Записът падне ли, второ пускане със същата категория го довършва.
 */
async function moveToCategory(interaction, ticket, lang) {
  const { channel, guild } = interaction;
  const reply = (key, vars) => interaction.editReply(t(key, lang, vars));
  if (channel.isThread()) return reply("tkt.moveThread");
  const category = interaction.options.getChannel("category");
  try {
    await api.get(`/bot/ticket/${ticket.id}/move-check`, { params: { serverId: interaction.guildId } });
  } catch (err) {
    const code = err?.response?.data?.code;
    return interaction.editReply(code ? describeActionConflict(code, lang) : t("tkt.err.generic", lang));
  }

  const from = channel.parent;
  // homeTeam: наблюдателите на формата, ако тикетът вече е местен веднъж.
  const current = [ticket.panel, ticket.panel?.homeTeam].flatMap((p) => p?.observerRoleIds || []).concat(ticket.panel?.supportRoleIds || []);
  let moved;
  try {
    moved = await moveTicketToCategory(channel, category, { guild, teamRoleIds: current, openerId: ticket.creatorId, reason: `Ticket moved by ${interaction.user.id}` });
  } catch (err) {
    console.error(`[ticket:move] ${ticket.id}: ${err?.code} ${err?.message}`);
    return NO_ACCESS.has(Number(err?.code))
      ? reply("tkt.moveMissingPerms", { category: category.name })
      : interaction.editReply(describeTicketError(err, lang));
  }
  if (!moved.ok) return reply(MOVE_REFUSED[moved.code]);
  await hideOpenerIfClosed(channel, guild, ticket.creatorId, { supportRoleIds: current }); // екипът отпреди местенето

  let notSaved = "tkt.moveNotSaved";
  const saved = await api.post(`/bot/ticket/${ticket.id}/moved`, {
    serverId: interaction.guildId, categoryId: category.id, fromCategoryId: moved.fromCategoryId,
    roleIds: moved.roleIds, modRoleIds: moved.modRoleIds, actorId: interaction.user.id,
    // Тикетът отпреди Discord: сменил ли го е някой междувременно, записът се отказва.
    before: { panelId: ticket.panelId ?? null, formId: ticket.formId ?? null, movedCategoryId: ticket.movedCategoryId ?? null },
  }).then((r) => r.data).catch((err) => {
    console.error(`[ticket:moved] ${ticket.id}: ${err?.message}`);
    if (err?.response?.data?.code === "TICKET_NOT_OPEN") notSaved = "tkt.moveClosed";
    return null;
  });

  if (!moved.same) {
    const gl = await resolveLangForGuild(interaction.guildId).catch(() => lang);
    await announceTicketMoved(channel, { from, to: category, by: interaction.user, lang: gl });
  }
  const team = saved?.teamRoleIds || [];
  const viewers = moved.roleIds.filter((id) => !team.includes(id));
  await interaction.editReply([
    t(moved.same ? "tkt.moveSynced" : "tkt.moveOk", lang, { category: category.name }),
    !saved && t(notSaved, lang),
    team.length && t("tkt.moveTeam", lang, { roles: mentions(team) }),
    saved && viewers.length && t("tkt.moveViewers", lang, { roles: mentions(viewers) }),
    saved && viewers.length && !team.length && t("tkt.moveNoTeam", lang),
    ...moved.warnings.map((w) => t(`tkt.moveWarn.${w}`, lang)),
  ].filter(Boolean).join("\n"));
}

export default {
  data: new SlashCommandBuilder()
    .setName("ticket")
    .setDMPermission(false)
    .setDescription("Manage tickets")
    .setDescriptionLocalizations(CMD_DESC_L10N.ticket)
    .addSubcommand((sub) =>
      sub.setName("add")
        .setDescription("Add a user to the current ticket")
        .addUserOption((opt) => opt.setName("user").setDescription("User to add").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub.setName("remove")
        .setDescription("Remove a user from the current ticket")
        .addUserOption((opt) => opt.setName("user").setDescription("User to remove").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub.setName("claim")
        .setDescription("Claim this ticket as yours")
    )
    .addSubcommand((sub) =>
      sub.setName("unclaim")
        .setDescription("Unclaim this ticket")
    )
    .addSubcommand((sub) =>
      sub.setName("close")
        .setDescription("Close this ticket and generate an archive")
        .addStringOption((opt) => opt.setName("reason").setDescription("Reason for closing").setRequired(false).setMaxLength(1000))
    )
    .addSubcommand((sub) =>
      sub.setName("priority")
        .setDescription("Set this ticket's priority")
        .addStringOption((opt) =>
          opt.setName("level").setDescription("Priority level").setRequired(true)
            .addChoices(
              { name: "Low", value: "LOW" },
              { name: "Normal", value: "NORMAL" },
              { name: "High", value: "HIGH" },
              { name: "Urgent", value: "URGENT" },
            )
        )
    )
    .addSubcommand((sub) =>
      sub.setName("move")
        .setDescription("Move this ticket to another category and take that category's permissions")
        .addChannelOption((opt) =>
          opt.setName("category").setDescription("The category to move the ticket to").setRequired(true)
            .addChannelTypes(ChannelType.GuildCategory)
        )
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    // Т13: ПЪРВО отговор (defer), после мрежа. Преди: заявка към бекенда с
    // 10-секунден таван преди ack — при бавен бекенд „interaction failed“.
    // Всичко е ephemeral; публичното обявяване (claim/unclaim/priority) става в
    // канала, така че отказът (Premium, не е тикет, без права) не се вижда на клиента.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const lang = await resolveLang(interaction);

    // Fetch ticket record from backend by Discord channel ID. Връща ПЪЛНИЯ,
    // изчистен по план панел (Т5) — същият като бутоновия път.
    let ticket;
    try {
      const { data } = await api.get(`/bot/ticket/by-channel/${interaction.channelId}`);
      ticket = data;
    } catch {}

    if (!ticket) {
      return interaction.editReply(t("tkt.notATicket", lang));
    }
    // Изолация: тикет от друг сървър не се пипа през тази команда.
    if (ticket.serverId && ticket.serverId !== interaction.guildId) {
      return interaction.editReply(t("tkt.notATicket", lang));
    }

    // ── Authz (OWASP A01) — същият модел като бутоните.
    // add/remove/claim/unclaim/move/priority → само support екипът; close → екип ИЛИ създателят.
    const panel = ticket.panel || null;
    const hasSupportRole = (panel?.supportRoleIds || []).some((r) =>
      interaction.member?.roles?.cache?.has(r)
    );
    const isStaff = hasSupportRole || interaction.member?.permissions?.has("ManageGuild");
    // Обсъждане на кандидатура (3.12.1): създателят е кандидатът — затваря само екипът.
    const isApplication = Boolean(ticket.applicationId);
    const isCreator = !isApplication && ticket.creatorId && interaction.user.id === ticket.creatorId;

    if (["add", "remove", "claim", "unclaim", "move"].includes(sub) && !isStaff) {
      return interaction.editReply(t("ticket.staffOnly", lang));
    }
    if (sub === "priority" && !isStaff) {
      return interaction.editReply(t("ticket.priorityStaffOnly", lang));
    }
    if (sub === "close" && !isStaff && !isCreator) {
      return interaction.editReply(t(isApplication ? "ticket.staffOnly" : "tkt.closeStaffOrCreator", lang));
    }

    // Публично обявяване в канала (не ephemeral отговорът).
    const announce = (title, description, color, ping = { allowedMentions: { parse: [] } }) =>
      interaction.channel.send({
        ...ping,
        embeds: [buildStatusEmbed(title, description, color, { client: interaction.client })],
      }).catch(() => {});

    if (sub === "add") {
      const user = interaction.options.getUser("user");
      try {
        if (interaction.channel.isThread()) {
          // Private threads — add as member instead of permission overwrite
          await interaction.channel.members.add(user.id);
        } else {
          await interaction.channel.permissionOverwrites.create(user, {
            ViewChannel: true,
            SendMessages: true,
            ReadMessageHistory: true,
          });
        }
        await interaction.editReply(t("tkt.userAdded", lang, { user: String(user) }));
        // 3.18.3: и в канала — всички в тикета виждат кой е добавен и от кого.
        const gl = await resolveLangForGuild(interaction.guildId).catch(() => lang);
        await announceUserAdded(interaction.channel, user.id, { by: interaction.user, lang: gl });
      } catch (err) {
        await interaction.editReply(describeTicketError(err, lang, { thread: interaction.channel.isThread() }));
      }
    }

    else if (sub === "remove") {
      const user = interaction.options.getUser("user");
      // Без личното си право ботът губи канала (3.24.0); важи и за втория ни бот (White-label).
      if (ourBotIds(interaction.guildId, interaction.client).has(user.id)) return interaction.editReply(t("tkt.cantRemoveBot", lang));
      try {
        if (interaction.channel.isThread()) {
          await interaction.channel.members.remove(user.id);
        } else {
          await interaction.channel.permissionOverwrites.delete(user);
        }
        await interaction.editReply(t("tkt.userRemoved", lang, { user: String(user) }));
        // 3.18.4: и в канала — всички в тикета виждат кой е премахнат и от кого.
        const gl = await resolveLangForGuild(interaction.guildId).catch(() => lang);
        await announceUserRemoved(interaction.channel, user.id, { by: interaction.user, lang: gl });
      } catch (err) {
        await interaction.editReply(describeTicketError(err, lang, { thread: interaction.channel.isThread() }));
      }
    }

    else if (sub === "claim") {
      try {
        await api.post(`/bot/ticket/${ticket.id}/claim`, { userId: interaction.user.id });
      } catch (err) {
        const code = err?.response?.data?.code;
        return interaction.editReply(code ? describeActionConflict(code, lang) : t("tkt.err.generic", lang));
      }
      const gl = await resolveLangForGuild(interaction.guildId);
      await announce(t("tkt.claimedTitle", gl), t("ticket.claimedConfirm", gl, { user: String(interaction.user) }), INFO);
      await interaction.editReply(t("tkt.claimedAck", lang));
    }

    else if (sub === "priority") {
      const level = interaction.options.getString("level");
      if (!TICKET_PRIORITIES.includes(level)) {
        await interaction.editReply(t("tkt.priorityInvalid", lang));
      } else {
        try {
          const { data } = await api.patch(`/bot/ticket/${ticket.id}/priority`, { priority: level, actorId: interaction.user.id });
          const gl = await resolveLangForGuild(interaction.guildId);
          // Ролите на новия приоритет — само ако точно тази команда го е сменила (3.24.0). Нишка: само поддръжката.
          const ping = !(data?.changed ?? level !== ticket.priority) ? undefined : priorityPingPayload(panel, level, {
            guildId: interaction.guildId, hasRole: (id) => interaction.guild?.roles?.cache?.has(id) === true,
            restrictTo: interaction.channel.isThread() ? (panel?.supportRoleIds || []) : undefined,
          });
          await announce("🎯 Ticket Priority", t("ticket.priorityUpdated", gl, { priority: level }), priorityColor(level), ping);
          await interaction.editReply(t("ticket.priorityUpdated", lang, { priority: level }));
        } catch (err) {
          const closed = err?.response?.data?.code === "TICKET_NOT_OPEN";
          await interaction.editReply(closed ? t("tkt.notOpen", lang) : friendlyError(err, interaction));
        }
      }
    }

    else if (sub === "move") {
      await moveToCategory(interaction, ticket, lang);
    }

    else if (sub === "unclaim") {
      try {
        await api.post(`/bot/ticket/${ticket.id}/unclaim`);
      } catch (err) {
        const code = err?.response?.data?.code;
        return interaction.editReply(code === "NOT_CLAIMED" ? t("tkt.notClaimed", lang) : t("tkt.err.generic", lang));
      }
      const gl = await resolveLangForGuild(interaction.guildId);
      await announce(t("tkt.unclaimedTitle", gl), t("tkt.unclaimedBody", gl), WARNING);
      await interaction.editReply(t("tkt.unclaimedAck", lang));
    }

    else if (sub === "close") {
      const reason = (interaction.options.getString("reason") || "").slice(0, 1000) || null;
      // Същият път като бутона Close (handleTicketCloseFinalize → closeTicket):
      // условно затваряне, категория „затворени“/заключена нишка, Reopen/Delete,
      // транскрипт, ЛС и оценка по пълния панел, лог. Никога изтриване на канал.
      const { handleTicketCloseFinalize } = await import("../events/interactionCreate.js");
      await handleTicketCloseFinalize(interaction, ticket, panel, reason);
    }
  },
};
