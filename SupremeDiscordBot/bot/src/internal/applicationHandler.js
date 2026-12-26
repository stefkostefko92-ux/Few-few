// bot/src/internal/applicationHandler.js
// Решение от таблото (APPLICATION_REVIEWED) — същото съобщение като решение от бутон в Discord.
import { decidedReviewMessage } from "../utils/applicationReview.js";
import { ownMessage } from "../services/guildScope.js";
import { resolveLangForGuild } from "../i18n/index.js";

export async function handleApplicationReviewed(client, {
  serverId, applicationId, action, reviewMessageId, reviewChannelId, reviewerTag, note
}) {
  if (!reviewChannelId || !reviewMessageId) return;

  // А14 (3.14.0): само канал от сървъра на кандидатурата — никога чужд. Редактира го ботът, който
  // го е пратил: главният или бранд ботът на сървъра (3.19.0, Д12).
  const own = await ownMessage(serverId, reviewChannelId, reviewMessageId, client).catch(() => null);
  if (!own) return;
  const { msg } = own;

  // А1/А2: зелено/червено по решението, бутоните за решение изключени — „History“ и линкът към
  // таблото остават. А12 (3.14.0): кой, кога и защо влиза в същия embed, на езика на сървъра —
  // отделно съобщение под кандидатурата вече няма.
  const decision = { by: reviewerTag || "—", note, at: Date.now(), lang: await resolveLangForGuild(serverId) };
  await msg.edit(decidedReviewMessage(msg, action, decision)).catch(() => {});
}
