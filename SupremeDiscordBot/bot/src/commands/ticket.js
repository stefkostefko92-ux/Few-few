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
import { announceUserAdded, announceUserRemoved } from "../utils/ticketManage.js";
import { moveForPriority, moveTicketFlow } from "../utils/ticketMoveFlow.js";
import { setMember } from "../utils/ticketAccess.js";
import { priorityPingPayload } from "../utils/ticketPing.js";
import { ourBotIds } from "../services/guildScope.js";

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
        await setMember(ticket, user.id, false, () => (interaction.channel.isThread()
          // Private threads — add as member instead of permission overwrite
          ? interaction.channel.members.add(user.id)
          : interaction.channel.permissionOverwrites.create(user, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true })));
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
        await setMember(ticket, user.id, true, () => (interaction.channel.isThread()
          ? interaction.channel.members.remove(user.id)
          : interaction.channel.permissionOverwrites.delete(user)));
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
          const changed = data?.changed ?? level !== ticket.priority;
          // Първо мести, после тагва: Discord не известява роля, която още не вижда канала (3.25.0).
          const move = changed ? await moveForPriority({
            channel: interaction.channel, guild: interaction.guild, ticket, priority: level, by: interaction.user, lang,
          }) : null;
          // Ролите на новия приоритет — само ако точно тази команда го е сменила (3.24.0). Нишка: само поддръжката.
          const ping = !changed ? undefined : priorityPingPayload(panel, level, {
            guildId: interaction.guildId, hasRole: (id) => interaction.guild?.roles?.cache?.has(id) === true,
            restrictTo: interaction.channel.isThread() ? (panel?.supportRoleIds || []) : undefined,
          });
          // Затворен, докато се е местил: обява и таг в затворен тикет никой не чака.
          if (!move?.closed) await announce("🎯 Ticket Priority", t("ticket.priorityUpdated", gl, { priority: level }), priorityColor(level), ping);
          await interaction.editReply([t("ticket.priorityUpdated", lang, { priority: level }), ...(move?.lines || [])].join("\n"));
        } catch (err) {
          const closed = err?.response?.data?.code === "TICKET_NOT_OPEN";
          await interaction.editReply(closed ? t("tkt.notOpen", lang) : friendlyError(err, interaction));
        }
      }
    }

    else if (sub === "move") {
      const { lines } = await moveTicketFlow({
        channel: interaction.channel, guild: interaction.guild, ticket, category: interaction.options.getChannel("category"),
        by: interaction.user, lang,
      });
      await interaction.editReply(lines.join("\n"));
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
