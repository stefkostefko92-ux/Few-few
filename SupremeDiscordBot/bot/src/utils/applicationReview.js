// bot/src/utils/applicationReview.js
// Съобщението за преглед на кандидатура като в Appy (docs/APPLICATION_REVIEW_SPEC.md, 3.13.0).
// Собственикът: „If an application was accepted or refused the color of the embed should be Green
// (Accepted) or Red (Refused).“ и „the applications submissions on Appy have the history of the
// submissions of that user“. Тук: оцветяване след решение, историята и текстът на напомнянето.
import { t } from "../i18n/index.js";
import { SUCCESS, DANGER, INFO } from "./colors.js";

const plain = (x) => (typeof x?.toJSON === "function" ? x.toJSON() : { ...(x || {}) });

/** Бутон, който остава активен след решение: „History“ и линковете (таблото). */
function staysEnabled(c) {
  return c.style === 5 || String(c.custom_id || "").endsWith(":history");
}

/**
 * А1/А2: съобщението след решение — първият embed в зелено (одобрена) или червено (отказана),
 * бутоните за решение и „Open a ticket“ изключени; „History“ и линкът към таблото остават.
 * @returns {{embeds: object[], components: object[]}}
 */
export function decidedReviewMessage(message, action) {
  const color = action === "approve" ? SUCCESS : action === "deny" ? DANGER : INFO;
  const embeds = (message?.embeds || []).map((e, i) => (i === 0 ? { ...plain(e), color } : plain(e)));
  const components = (message?.components || []).map((row) => {
    const r = plain(row);
    return { ...r, components: (r.components || []).map((c) => ({ ...plain(c), disabled: !staysEnabled(plain(c)) })) };
  });
  return { embeds, components };
}

/**
 * А1 за `/form review`: оцветява записаното съобщение за преглед. Каналът се търси САМО в
 * гилдията на командата (никога глобален кеш). Липсва нещо или Discord откаже → false, тихо —
 * решението вече е записано, само цветът не се е сменил.
 */
export async function markReviewMessageDecided(guild, { reviewChannelId, reviewMessageId } = {}, action) {
  if (!guild || !reviewChannelId || !reviewMessageId) return false;
  try {
    const channel = await guild.channels.fetch(reviewChannelId);
    const msg = await channel?.messages?.fetch(reviewMessageId);
    if (!msg) return false;
    await msg.edit(decidedReviewMessage(msg, action));
    return true;
  } catch {
    return false;
  }
}

/**
 * А10 (ревю на Кодаджията): бекендът връща напомнянето назад, ако ботът не отговори за 10 s —
 * но ботът може да е пратил и просто да е закъснял. Повторният опит носи същия id и номер;
 * тази памет го разпознава и не тагва втори път. В паметта на процеса (рестарт я губи — тогава
 * най-много още един таг), с TTL и таван.
 */
export function createReminderLedger({ ttlMs = 6 * 60 * 60 * 1000, max = 5000, now = Date.now } = {}) {
  const sent = new Map(); // ключ → кога изтича
  const key = (id, n) => (id && Number.isInteger(n) ? `${id}:${n}` : null);
  const prune = () => {
    const t = now();
    for (const [k, exp] of sent) if (exp <= t) sent.delete(k);
    while (sent.size > max) sent.delete(sent.keys().next().value); // най-старите първи
  };
  return {
    seen(id, n) {
      const k = key(id, n);
      if (!k) return false;
      const exp = sent.get(k);
      if (exp === undefined) return false;
      if (exp <= now()) { sent.delete(k); return false; }
      return true;
    },
    mark(id, n) {
      const k = key(id, n);
      if (!k) return;
      sent.delete(k);
      sent.set(k, now() + ttlMs);
      prune();
    },
    size: () => sent.size,
  };
}

/** „25m 48s“ / „42s“ / „2h 1m“ — времето за попълване в „Submission stats“. */
export function formatDuration(ms) {
  const s = Math.max(0, Math.round(Number(ms) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${sec}s`;
  return `${sec}s`;
}

const STATUS_EMOJI = { PENDING: "⏳", APPROVED: "✅", DENIED: "❌" };
const ts = (d) => `<t:${Math.floor(new Date(d).getTime() / 1000)}:R>`;

/**
 * А6: ephemeral embed с историята на кандидата в сървъра (до 10 последни, текущата отбелязана).
 * @param {{total:number, counts:object, items:object[]}} data — от `GET /bot/application/:id/history`
 */
export function historyEmbed(data, { currentId, lang, applicantId }) {
  const counts = data?.counts || {};
  const items = data?.items || [];
  const total = data?.total ?? items.length;
  const head = [
    applicantId ? `<@${applicantId}>` : null,
    t("app.history.summary", lang, { total, approved: counts.APPROVED || 0, denied: counts.DENIED || 0, pending: counts.PENDING || 0 }),
  ].filter(Boolean).join("\n");
  const lines = items.map((a) => {
    let line = `${STATUS_EMOJI[a.status] || "•"} **${String(a.formName || "—").slice(0, 80)}** — ${ts(a.createdAt)}`;
    if (a.reviewerId) line += ` · <@${a.reviewerId}>`;
    if (a.id === currentId) line += ` · **${t("app.history.thisOne", lang)}**`;
    if (a.reviewNote) line += `\n> ${String(a.reviewNote).replace(/\s+/g, " ").slice(0, 120)}`;
    return line;
  });
  if (total > items.length) lines.push(t("app.history.more", lang, { count: total - items.length }));
  return {
    title: t("app.history.title", lang),
    description: `${head}\n\n${lines.join("\n")}`.slice(0, 4096),
    color: INFO,
  };
}

/**
 * А11: напомнянето — тагва само ролите от същия сървър, кандидатът се споменава без пинг,
 * отговор на съобщението за преглед. Без нито една валидна роля → null (трайна пречка).
 */
export function reminderMessage({ roleIds = [], guildRoleIds, applicantId, formName, waitingHours, reminder, max, lang, messageId }) {
  const has = (id) => (typeof guildRoleIds?.has === "function" ? guildRoleIds.has(id) : false);
  const roles = [...new Set(roleIds.map(String))].filter(has);
  if (!roles.length) return null;
  const text = t("app.reminder.text", lang, {
    user: `<@${applicantId}>`, form: String(formName || "—").slice(0, 100), hours: waitingHours, n: reminder, max,
  });
  return {
    content: `${roles.map((r) => `<@&${r}>`).join(" ")} ${text}`,
    allowedMentions: { roles },
    ...(messageId && { reply: { messageReference: messageId, failIfNotExists: false } }),
  };
}
