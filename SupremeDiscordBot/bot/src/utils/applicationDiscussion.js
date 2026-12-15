// bot/src/utils/applicationDiscussion.js
// Каналът за обсъждане на кандидатура (docs/APPLICATION_DISCUSSION_SPEC.md, 3.12.1).
// Решението НЕ го затваря: затваря екипът (ролите-мениджъри на формата или „Управление на
// сървъра“) с бутона „Затвори“ — същият бутон и същото затваряне като при тикетите.
import { ActionRowBuilder, ButtonBuilder } from "discord.js";
import { t } from "../i18n/index.js";
import { BRAND } from "./colors.js";

/** Приветствието в канала: споменаване, контекст и бутон `ticket:close:<ticketId>`. */
export function discussionWelcome({ applicantId, applicantKnown, reviewerId, managerRoleIds = [], formName, applicationId, ticketId, lang }) {
  const managers = managerRoleIds.length ? ` + ${managerRoleIds.map((r) => `<@&${r}>`).join(" ")}` : "";
  // Стар бекенд без ticketId → без бутон (празен customId би бил счупен бутон).
  const components = ticketId
    ? [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`ticket:close:${ticketId}`).setLabel(t("tkt.btnClose", lang)).setStyle(4).setEmoji("🔒"),
    )]
    : [];
  return {
    content: `<@${applicantId}> <@${reviewerId}>`,
    allowedMentions: { parse: ["users", "roles"] }, // само споменатите users/roles, без @everyone
    embeds: [{
      title: `📋 Application Discussion — ${formName}`,
      description:
        `Hi ${applicantKnown ? `<@${applicantId}>` : "applicant"}! ` +
        `Staff (<@${reviewerId}>${managers}) want to discuss your application before making a decision.\n\n` +
        "Feel free to answer any follow-up questions here. A staff member will close this channel when the conversation is over.",
      color: BRAND,
      footer: { text: `Application ID: ${applicationId}` },
      timestamp: new Date().toISOString(),
    }],
    components,
  };
}

/** Решението, обявено в канала — без заключване; екипът затваря, когато разговорът приключи. */
export function discussionDecisionText(outcome, lang) {
  return t(outcome === "approve" ? "app.review.discussionDecisionApproved" : "app.review.discussionDecisionDenied", lang);
}
