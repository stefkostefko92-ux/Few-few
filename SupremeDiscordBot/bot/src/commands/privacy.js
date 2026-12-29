// bot/src/commands/privacy.js
// /privacy — правата върху данните за ВСЕКИ Discord потребител, без табло.
//
// Discord Developer Terms §5(b) (сверено 13.09.2026): „You will give users an
// easily accessible way to ask for their API Data to be modified and deleted."
// Хората, чиито данни пазим най-много (създатели на тикети, кандидати), никога
// не влизат в таблото. Тази команда е техният път:
//   /privacy info    — какво пазим, къде е политиката, как се изтрива
//   /privacy delete  — изтриване/анонимизиране на данните за ТЕБ (потвърждение с бутон)
//
// Два бутона (3.17.0, Р2): „identity“ (профил, подпис на съобщенията, сесии,
// ключове, снимки на роли, опити за верификация, членство) и „full“ — същото
// плюс текста на собствените съобщения в тикетите и отговорите в кандидатурите
// (транскриптите се генерират наново). Само за натисналия; никога за друг човек.
// Преди пълното изтриване искаше имейл до нас — сега е един бутон.
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, EmbedBuilder, MessageFlags, SlashCommandBuilder,
} from "discord.js";
import api from "../utils/api.js";
import { friendlyError } from "../utils/friendlyError.js";
import { BRAND, DANGER } from "../utils/colors.js";
import { CMD_DESC_L10N } from "../utils/commandLocalizations.js";
import { claim, trackComponents } from "../utils/liveComponents.js";

const DASHBOARD_URL = process.env.DASHBOARD_URL || "https://supremebot.carbonstealth.eu";
const PRIVACY_URL = `${DASHBOARD_URL}/privacy`;
const PRIVACY_EMAIL = "info@carbonstealth.eu";
// Едно изречение на две места — преди и след изтриването; същото като в политиката и таблото (гейт: Д18.18).
const BLOCK_AND_NOTES =
  "Notes our team wrote about you are deleted. If you are blocked from Supreme Bot, we keep the block, its dates and its reason until the block ends, to prevent abuse. " +
  `You can object at ${PRIVACY_EMAIL}.`;
// 3.25.1 (ТС1): абонаментът не спира изтриването и изтриването не спира абонамента — къде се спира.
const CANCEL_HOW = "cancel it in Discord (User Settings → Subscriptions); a legacy Stripe subscription — sign in to the dashboard again and use the server's Premium page";
/** Редът след изтриване: на притежаван сървър остава платен план или броенето не е минало (null). */
function stillPaid(n) {
  if (n === 0) return "";
  if (n == null) return `⚠️ We could not check whether a server you own has a paid plan. Deleting your data does not cancel one. If you pay for a plan, ${CANCEL_HOW}.\n`;
  return `⚠️ ${n} ${n === 1 ? "server you own still has" : "servers you own still have"} a paid plan. Deleting your data did not cancel it. If you pay for it, ${CANCEL_HOW}.\n`;
}
// Охлаждане по потребител (10 min) — изтриването е идемпотентно, но всяко
// повикване пише одитен ред; без дросел командата е усилвател на шум.
const COOLDOWN_MS = 10 * 60 * 1000;
const recent = new Map();

export default {
  data: new SlashCommandBuilder()
    .setName("privacy")
    .setDescription("Your data rights: see what Supreme Bot stores about you and request deletion.")
    .setDescriptionLocalizations(CMD_DESC_L10N.privacy)
    .addSubcommand((sub) => sub.setName("info").setDescription("What we store about you and how to exercise your rights"))
    .addSubcommand((sub) => sub.setName("delete").setDescription("Delete / anonymise the data Supreme Bot holds about you")),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (sub === "info") {
      try {
        const { data } = await api.get(`/bot/dsr/${interaction.user.id}`);
        const c = data.counts || {};
        return interaction.editReply({
          embeds: [new EmbedBuilder()
            .setTitle("🔐 Your data at Supreme Bot")
            .setColor(BRAND)
            .setDescription(
              `Supreme Bot stores only what the servers you use need: tickets you opened, messages inside those tickets, applications you submitted, ` +
              `verification attempts, (if the server enables it) a snapshot of your roles so they can be restored if you rejoin, ` +
              `temporary roles you were given (which role, until when and who gave it), ` +
              `(if you are on a server's staff) your place in its round-robin ticket list, ` +
              `your poll votes, the giveaways you entered and how many times you sent each form, ` +
              `and (if the server enables the Server Season game) your game progress — XP, sparks, companions, purchases, quest contributions and trivia answers. Ordinary messages are never read for the game; only a message that mentions the bot in the counting channel is read, to get the number. ` +
              `We also store any block on your account (dates and reason) and any internal note our team wrote about you.\n\n` +
              `Full details: ${PRIVACY_URL}`
            )
            .addFields(
              { name: "Dashboard account", value: data.registered ? "yes" : "no", inline: true },
              { name: "Tickets opened", value: String(c.tickets ?? 0), inline: true },
              { name: "Ticket messages", value: String(c.messages ?? 0), inline: true },
              { name: "Applications", value: String(c.applications ?? 0), inline: true },
              { name: "Role snapshots", value: String(c.roleSnapshots ?? 0), inline: true },
              { name: "Temporary roles", value: String(c.tempRoles ?? 0), inline: true },
              { name: "Verification attempts", value: String(c.verificationAttempts ?? 0), inline: true },
              { name: "Round-robin staff lists", value: String(c.roundRobinLists ?? 0), inline: true },
              { name: "Polls · giveaways · forms sent", value: `${c.pollVotes ?? 0} · ${c.giveawayEntries ?? 0} · ${c.formCooldowns ?? 0}`, inline: true },
              { name: "Game (servers · companions · purchases)", value: `${c.gameProfiles ?? 0} · ${c.companions ?? 0} · ${c.purchases ?? 0}`, inline: true },
              { name: "Game (quest contributions · trivia answers)", value: `${c.questContributions ?? 0} · ${c.triviaAnswers ?? 0}`, inline: true },
              { name: "Delete your data", value: `\`/privacy delete\` here offers two buttons: delete your data, or also erase the text of your ticket messages and application answers. The dashboard (Privacy settings) does the same as the first button (identity only: the text of your messages stays). For a full copy of your data, use "Export your data" there. If you cannot sign in (for example, because you are blocked), ask for a copy at ${PRIVACY_EMAIL}. Questions: ${PRIVACY_EMAIL}` },
            )],
        });
      } catch (err) {
        return interaction.editReply(friendlyError(err, interaction));
      }
    }

    if (sub === "delete") {
      const last = recent.get(interaction.user.id) || 0;
      if (Date.now() - last < COOLDOWN_MS) {
        return interaction.editReply({ content: `⏳ Your data was already erased ${Math.ceil((Date.now() - last) / 60000)} min ago. Wait a few minutes before running this again.` });
      }
      const confirmId = `privacy:erase:${interaction.user.id}:${interaction.id}`;
      const fullId = `privacy:erasefull:${interaction.user.id}:${interaction.id}`;
      const cancelId = `privacy:cancel:${interaction.user.id}:${interaction.id}`;
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(confirmId).setLabel("Yes, delete my data").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(fullId).setLabel("Also erase the text of my ticket messages").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(cancelId).setLabel("Cancel").setStyle(ButtonStyle.Secondary),
      );
      // Преди съобщението: общият обработчик върви пръв и иначе отговаря „бутонът вече не работи“ (Д3.6).
      const release = trackComponents([confirmId, fullId, cancelId]);
      const msg = await interaction.editReply({
        embeds: [new EmbedBuilder()
          .setTitle("⚠️ Delete your data?")
          .setColor(DANGER)
          .setDescription(
            // 17.12.2026 (ревюто на Разбивача): ключовете се отменят (revokedAt), не се трият — dsr.js.
            "This anonymises your profile and the author signature on your ticket messages, deletes your sessions, role snapshots, " +
            "verification attempts and membership records, removes your temporary roles, and revokes your API keys, across **all servers** that use Supreme Bot. " +
            "You also lose your game progress (levels, sparks, companions, purchases), your poll votes, your giveaway entries and your place in round-robin lists. It cannot be undone.\n\n" +
            // LG5 (3.18.0): dsr.js (К16.2) трие белия бот на притежаваните сървъри — казваме го преди необратимото.
            "For servers you own, it also erases the custom bot token, name and avatar — the white-label bot stops.\n\n" +
            "**Yes, delete my data** keeps the text of your ticket messages as the server's record, under an anonymous name. " +
            "**Also erase the text of my ticket messages** does all of the above and also replaces the text of every ticket message you wrote, " +
            "and your answers in applications, with a removal marker; transcripts are rebuilt without them. " +
            "It also deletes your feedback comments, the close reasons of your tickets and the review notes on your applications.\n\n" +
            `${BLOCK_AND_NOTES}\n\n` +
            // KD (3.18.0): същото изречение като в таблото (privacy.retainedBody) и в политиката.
            "Billing records are not deleted automatically: we keep them for at least 7 years, as accounting law requires. For former Agency plans, the invoices are kept in our Stripe account, not in Supreme's database. " +
            `**This does not cancel a paid subscription in Discord or Stripe.** If you pay for one, you keep being charged until you ${CANCEL_HOW}.`
          )],
        components: [row],
      }).catch((err) => { release(); throw err; });

      let click;
      try {
        click = await msg.awaitMessageComponent({
          componentType: ComponentType.Button,
          filter: (i) => i.user.id === interaction.user.id && [confirmId, fullId, cancelId].includes(i.customId),
          time: 60_000,
        });
        claim(click);
      } catch {
        return interaction.editReply({ content: "⏱️ Timed out — nothing was deleted.", embeds: [], components: [] });
      } finally {
        release();
      }

      if (click.customId === cancelId) {
        const cancelled = { content: "Cancelled — nothing was deleted.", embeds: [], components: [] };
        return click.update(cancelled).catch(() => interaction.editReply(cancelled));
      }

      const scope = click.customId === fullId ? "full" : "identity";
      // Провал тук е само липсваща отметка в Discord — човекът вече е потвърдил изтриването.
      await click.deferUpdate().catch((err) => console.warn(`[privacy] deferUpdate: ${err?.code ?? ""} ${err?.message}`));
      try {
        const { data } = await api.post("/bot/dsr/erase", { userId: interaction.user.id, guildId: interaction.guildId ?? null, scope });
        recent.set(interaction.user.id, Date.now());
        if (recent.size > 5000) recent.clear();
        const c = data.counts || {};
        // Записите вече ги няма и никой няма да пробва пак → човекът трябва да знае кого да пита (3.22.1).
        const stuck = (c.tempRoleRevokeFailed ?? 0) + (c.roleRevokeFailed ?? 0);
        return interaction.editReply({
          content:
            `✅ Done. Anonymised profile: ${data.registered ? "yes" : "n/a"} · message signatures: ${c.messageTags ?? 0} · ` +
            (data.scope === "full" ? `message text: ${c.messageContent ?? 0} · application answers: ${c.applicationAnswers ?? 0} · ` : "") +
            `role snapshots: ${c.roleSnapshots ?? 0} · temporary roles: ${c.tempRoles ?? 0} · verification attempts: ${c.verificationAttempts ?? 0} · memberships: ${c.memberships ?? 0} · ` +
            // LG5: броят идва от backend-а (dsr.js, стъпка ownedCustomBots → counts.ownedCustomBots).
            `custom bots: ${c.ownedCustomBots ?? 0}.\n` +
            stillPaid(data.subscriptions?.servers) +
            (stuck ? `⚠️ ${stuck} temporary ${stuck === 1 ? "role" : "roles"} could not be removed. Ask the server's staff to remove ${stuck === 1 ? "it" : "them"}.\n` : "") +
            // 17.12.2026: пълният списък на колоните, които dsr.js оставя (гейт: backend dsrRetainedDisclosure.test.js).
            `Your Discord ID remains as a plain number: on your profile record (name, avatar and email removed), in tickets you opened, were assigned or closed, in the author field of ticket messages, in applications you submitted or reviewed, on server items you created (polls, giveaways, scheduled and sticky messages, saved replies, webhooks, knowledge-base articles), on your revoked API keys, in audit and billing records, and as owner ID of servers you own. ${BLOCK_AND_NOTES}`,
          embeds: [], components: [],
        });
      } catch (err) {
        const code = err?.response?.data?.code;
        if (code === "DSR_COOLDOWN") {
          return interaction.editReply({ content: "⏳ An erasure for your account was just processed. Try again in a few minutes.", embeds: [], components: [] });
        }
        if (code === "STAFF_ACCOUNT") {
          return interaction.editReply({ content: "❌ Staff accounts cannot self-erase. Contact the platform owner.", embeds: [], components: [] });
        }
        return interaction.editReply({ ...friendlyError(err, interaction), embeds: [], components: [] });
      }
    }
  },
};
