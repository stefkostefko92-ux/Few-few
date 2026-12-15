// bot/src/internal/applicationHandler.js
// Решение от таблото (APPLICATION_REVIEWED) — същото съобщение като решение от бутон в Discord.
import { decidedReviewMessage } from "../utils/applicationReview.js";
import { resolveLangForGuild } from "../i18n/index.js";

export async function handleApplicationReviewed(client, {
  serverId, applicationId, action, reviewMessageId, reviewChannelId, reviewerTag, note
}) {
  if (!reviewChannelId || !reviewMessageId) return;

  // Fallback към REST fetch — кешът може да е студен след рестарт/sharding.
  const channel = client.channels.cache.get(reviewChannelId)
    || await client.channels.fetch(reviewChannelId).catch(() => null);
  // А14 (3.14.0): само канал от сървъра на кандидатурата — никога чужд.
  if (!channel || String(channel.guildId) !== String(serverId)) return;

  const msg = await channel.messages.fetch(reviewMessageId).catch(() => null);
  if (!msg) return;

  // А1/А2: зелено/червено по решението, бутоните за решение изключени — „History“ и линкът към
  // таблото остават. А12 (3.14.0): кой, кога и защо влиза в същия embed, на езика на сървъра —
  // отделно съобщение под кандидатурата вече няма.
  const decision = { by: reviewerTag || "—", note, at: Date.now(), lang: await resolveLangForGuild(serverId) };
  await msg.edit(decidedReviewMessage(msg, action, decision)).catch(() => {});
}
