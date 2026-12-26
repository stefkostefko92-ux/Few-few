// bot/src/utils/applicationReview.js
// Съобщението за преглед на кандидатура като в Appy (docs/APPLICATION_REVIEW_SPEC.md, 3.13.0).
// Собственикът: „If an application was accepted or refused the color of the embed should be Green
// (Accepted) or Red (Refused).“ и „the applications submissions on Appy have the history of the
// submissions of that user“. Тук: оцветяване след решение, историята и текстът на напомнянето.
// 3.14.0: „Тези два ембеда трябва да са в 1 и вторият да излиза при приета или отхвърлена
// апликация.“ — решението влиза в същия embed (А12/А13); „Направи нишка към всяка кандидатура като
// Appy“ — нишка от съобщението (А15/А16); времето за попълване и при модал (А18).
// 3.15.0: твърде дълга кандидатура — пълните отговори в нишката, не в embed-а (А20–А24).
import { ThreadAutoArchiveDuration, PermissionFlagsBits, ChannelType, escapeMarkdown } from "discord.js";
import { t } from "../i18n/index.js";
import { SUCCESS, DANGER, INFO } from "./colors.js";

const plain = (x) => (typeof x?.toJSON === "function" ? x.toJSON() : { ...(x || {}) });

/** Бутон, който остава активен след решение: „History“ и линковете (таблото). */
function staysEnabled(c) {
  return c.style === 5 || String(c.custom_id || "").endsWith(":history");
}

/**
 * Първите знаци на текста, които се събират в `units` UTF-16 единици, без да се разполовява
 * емоджи (сурогатна двойка). Лимитите на Discord се мерят с `.length` — така сме под тях.
 */
export function cutUnits(text, units) {
  let out = "";
  for (const ch of text) {
    if (out.length + ch.length > units) break;
    out += ch;
  }
  return out;
}

// Discord: описание ≤4096, сборът от всички embed-и в съобщението ≤6000 знака.
const DESC_MAX = 4096;
const MESSAGE_MAX = 6000;

/** Знаците, които Discord брои към лимита от 6000 (без описанието, ако `withoutDescription`). */
function charCount(d, withoutDescription = false) {
  let n = (d.title?.length || 0) + (withoutDescription ? 0 : d.description?.length || 0)
    + (d.footer?.text?.length || 0) + (d.author?.name?.length || 0);
  for (const f of d.fields || []) n += (f.name?.length || 0) + (f.value?.length || 0);
  return n;
}

/**
 * А12/А13: текстът на решението в описанието на embed-а — „✅ Approved“, кой и кога, причината.
 * Причината се реже с „…“, ако иначе описанието или сборът от embed-ите минат лимита.
 * @param {number} room колко знака остават за описанието в цялото съобщение
 */
function decisionText(action, { by, note, at = Date.now(), lang = "en" }, room) {
  const approve = action === "approve";
  const who = escapeMarkdown(String(by).slice(0, 100));
  const head = `**${t(approve ? "app.review.approvedTitle" : "app.review.deniedTitle", lang)}**\n`
    + `${t(approve ? "app.review.approvedBy" : "app.review.deniedBy", lang, { user: who })} · <t:${Math.floor(at / 1000)}:R>`;
  const reason = String(note ?? "").trim();
  if (!reason) return head.slice(0, room);
  const full = `${head}\n${t("app.review.reasonLine", lang, { note: reason })}`;
  if (full.length <= room) return full;
  // Колко от причината се събира: махаме излишъка и слагаме „…“.
  const keep = reason.length - (full.length - room) - 1;
  if (keep < 1) return head.slice(0, room);
  return `${head}\n${t("app.review.reasonLine", lang, { note: `${cutUnits(reason, keep)}…` })}`;
}

/**
 * А1/А2: съобщението след решение — първият embed в зелено (одобрена) или червено (отказана),
 * бутоните за решение и „Open a ticket“ изключени; „History“ и линкът към таблото остават.
 * А12 (3.14.0): с `decision.by` решението влиза и в описанието на същия embed — отделно
 * съобщение под кандидатурата вече няма. Без `decision` (стар викащ) → само цветът.
 * @param {{by?: string, note?: string|null, at?: number, lang?: string}} [decision]
 * @returns {{embeds: object[], components: object[]}}
 */
export function decidedReviewMessage(message, action, decision = {}) {
  const color = action === "approve" ? SUCCESS : action === "deny" ? DANGER : INFO;
  const embeds = (message?.embeds || []).map((e, i) => (i === 0 ? { ...plain(e), color } : plain(e)));
  if (embeds[0] && decision.by && (action === "approve" || action === "deny")) {
    const first = embeds[0];
    const others = embeds.reduce((n, d, i) => n + charCount(d, i === 0), 0);
    // Съобщенията за преглед нямат описание; ако някое старо има — решението е отгоре.
    const kept = first.description ? `\n\n${first.description}` : "";
    const room = Math.max(0, Math.min(DESC_MAX, MESSAGE_MAX - others) - kept.length);
    const text = decisionText(action, decision, room);
    first.description = `${text}${kept}`.slice(0, Math.min(DESC_MAX, MESSAGE_MAX - others));
  }
  const components = (message?.components || []).map((row) => {
    const r = plain(row);
    return { ...r, components: (r.components || []).map((c) => ({ ...plain(c), disabled: !staysEnabled(plain(c)) })) };
  });
  return { embeds, components };
}

/**
 * А1 за `/form review`: оцветява записаното съобщение за преглед и слага решението в него (А12).
 * Каналът се търси САМО в гилдията на командата (никога глобален кеш). Липсва нещо или Discord
 * откаже → false, тихо — решението вече е записано, само съобщението не се е сменило.
 */
export async function markReviewMessageDecided(guild, { reviewChannelId, reviewMessageId } = {}, action, decision = {}) {
  if (!guild || !reviewChannelId || !reviewMessageId) return false;
  try {
    const channel = await guild.channels.fetch(reviewChannelId);
    const msg = await channel?.messages?.fetch(reviewMessageId);
    if (!msg) return false;
    await msg.edit(decidedReviewMessage(msg, action, decision));
    return true;
  } catch {
    return false;
  }
}

/** Името на нишката: „<потребител> — <форма>“, един ред, 1–100 знака (лимит на Discord). */
function threadName(username, formName) {
  const one = (x) => String(x ?? "").replace(/\s+/g, " ").trim();
  const name = `${one(username) || "applicant"} — ${one(formName) || "Application"}`;
  return name.length > 100 ? `${cutUnits(name, 99)}…` : name;
}

// Нишка от съобщение става само в текстов канал и в канал за обявления (discord.js хвърля иначе).
const THREADABLE = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement]);

/**
 * А15/А16: публична нишка от съобщението за преглед — място за обсъждане в екипа, като в Appy.
 * Опитва САМО когато знае, че може: ботът е намерен (при студен кеш — `fetchMe`), правото
 * „Create Public Threads“ е налице в канала и каналът поддържа нишки. Иначе — null без заявка
 * (403-ите към Discord се броят към лимита за невалидни заявки). Всяка грешка → null и лог;
 * подаването на кандидатурата никога не пада.
 * @returns {Promise<object|null>} нишката или null
 */
export async function startApplicationThread(message, { channel, me, guild, username, formName } = {}) {
  if (typeof message?.startThread !== "function") return null;
  if (channel?.type !== undefined && !THREADABLE.has(channel.type)) return null;
  try {
    const bot = me ?? guild?.members?.me ?? await Promise.resolve()
      .then(() => guild.members.fetchMe()).catch(() => null);
    // Без бота или без начин да проверим правата — не опитваме (fail-closed).
    if (!bot || typeof channel?.permissionsFor !== "function") return null;
    if (!channel.permissionsFor(bot)?.has(PermissionFlagsBits.CreatePublicThreads)) return null;
    return await message.startThread({
      name: threadName(username, formName),
      autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
      reason: "Application review thread",
    });
  } catch (err) {
    console.warn(`[applications] нишката към кандидатурата не се отвори: ${err?.message}`);
    return null;
  }
}

// А22 (3.15.0): лимитите на Discord за съобщенията с пълните отговори.
const ANSWER_MAX = 4096;      // описание на embed
const TITLE_MAX = 256;        // заглавие на embed
const EMBEDS_PER_MESSAGE = 10;
const CONTENT_MAX = 2000;     // текст на съобщение

/** Текстът на парчета от най-много `units` UTF-16 единици, без разполовено емоджи. */
function splitUnits(text, units) {
  const parts = [];
  let rest = text;
  while (rest.length > units) {
    const part = cutUnits(rest, units);
    parts.push(part);
    rest = rest.slice(part.length);
  }
  parts.push(rest);
  return parts;
}

/**
 * А22: пълните отговори на твърде дълга кандидатура — един embed на въпрос, по реда на въпросите,
 * „<номер>. <въпрос>“ и целият отговор. Отговор над 4096 знака → части „(1/2)“. Съобщенията са по
 * ≤10 embed-а и ≤6000 знака; първото носи заглавен ред на езика на сървъра. Никой не се пингва.
 * @returns {{content?: string, embeds: object[], allowedMentions: {parse: string[]}}[]}
 */
export function fullAnswersMessages(questions, answers, { lang = "en", formName = "", applicantId = null } = {}) {
  const embeds = [];
  (questions || []).forEach((q, i) => {
    const answer = String(answers?.[q.id] ?? "").trim();
    const parts = answer ? splitUnits(answer, ANSWER_MAX) : [`*${t("app.review.noAnswer", lang)}*`];
    const head = `${i + 1}. ${String(q.label ?? "").trim() || "—"}`;
    parts.forEach((description, k) => {
      const suffix = parts.length > 1 ? ` (${k + 1}/${parts.length})` : "";
      const room = TITLE_MAX - suffix.length;
      const title = head.length > room ? `${cutUnits(head, room - 1)}…` : head;
      embeds.push({ title: `${title}${suffix}`, description, color: INFO });
    });
  });

  const messages = [];
  let current = null;
  let used = 0;
  for (const e of embeds) {
    const n = e.title.length + e.description.length;
    if (!current || current.embeds.length >= EMBEDS_PER_MESSAGE || used + n > MESSAGE_MAX) {
      current = { embeds: [], allowedMentions: { parse: [] } };
      messages.push(current);
      used = 0;
    }
    current.embeds.push(e);
    used += n;
  }
  if (messages[0]) {
    // С кандидата (ментион без пинг): в канала, без нишка, се вижда чии са отговорите.
    const header = t("app.review.fullAnswersHeader", lang, {
      form: escapeMarkdown(String(formName ?? "")),
      user: applicantId ? `<@${applicantId}>` : "",
    }).replace(/\s*·\s*$/, "");
    messages[0] = { content: cutUnits(header, CONTENT_MAX), ...messages[0] };
  }
  return messages;
}

/**
 * А23: къде отиват пълните отговори — в нишката на кандидатурата, ако я има и ботът има „Send
 * Messages in Threads“ в канала; иначе в канала за преглед, веднага след съобщението. Не хвърля.
 * Нишката падне по средата → само останалото отива в канала (без дубли, нищо не се губи).
 * @returns {Promise<"thread"|"channel"|null>}
 */
export async function postFullAnswers({ thread, channel, me, guild, payloads } = {}) {
  if (!payloads?.length) return null;
  let bot = me;
  if (bot === undefined) {
    bot = guild?.members?.me ?? await Promise.resolve().then(() => guild.members.fetchMe()).catch(() => null);
  }
  // Fail-closed: без бота или без начин да проверим правата — не опитваме нишката.
  let canThread = false;
  try {
    canThread = typeof thread?.send === "function" && !!bot && typeof channel?.permissionsFor === "function"
      && !!channel.permissionsFor(bot)?.has(PermissionFlagsBits.SendMessagesInThreads);
  } catch {
    canThread = false;
  }
  let rest = payloads;
  if (canThread) {
    let sent = 0;
    try {
      for (const p of payloads) {
        await thread.send(p);
        sent++;
      }
      return "thread";
    } catch (err) {
      console.warn(`[applications] пълните отговори не стигнаха до нишката (${sent}/${payloads.length}): ${err?.message}`);
      rest = payloads.slice(sent);
      // В канала остатъкът също казва чии са отговорите (заглавният ред остана в нишката).
      if (sent > 0 && payloads[0].content) rest[0] = { content: payloads[0].content, ...rest[0] };
    }
  }
  try {
    for (const p of rest) await channel.send(p);
    return "channel";
  } catch (err) {
    console.warn(`[applications] пълните отговори не стигнаха до канала за преглед: ${err?.message}`);
    return null;
  }
}

/**
 * А18: кога е отворен модалът на формата — за „Duration“ в „Submission stats“. По потребител и
 * форма, в паметта на процеса (рестарт → редът просто липсва), с TTL и таван.
 */
export function createModalClock({ ttlMs = 60 * 60 * 1000, max = 5000, now = Date.now } = {}) {
  const opened = new Map(); // ключ → кога е отворен
  const key = (userId, formId) => `${userId}:${formId}`;
  return {
    open(userId, formId) {
      if (!userId || !formId) return;
      const k = key(userId, formId);
      opened.delete(k);
      opened.set(k, now());
      const limit = now() - ttlMs;
      for (const [k2, at] of opened) if (at <= limit) opened.delete(k2);
      while (opened.size > max) opened.delete(opened.keys().next().value); // най-старите първи
    },
    take(userId, formId) {
      const k = key(userId, formId);
      const at = opened.get(k);
      opened.delete(k);
      if (at === undefined || at <= now() - ttlMs) return undefined;
      return at;
    },
    size: () => opened.size,
  };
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
    unmark(id, n) { sent.delete(key(id, n)); },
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
  // 3.14.1: историята е само по формата → името ѝ веднъж в началото, не на всеки ред.
  // Стар бекенд (смесени форми) → името остава на всеки ред.
  const names = new Set(items.map((a) => a.formName || "—"));
  const oneForm = items.length > 0 && names.size === 1 ? String([...names][0]).slice(0, 80) : null;
  const head = [
    applicantId ? `<@${applicantId}>` : null,
    oneForm ? `**${oneForm}**` : null,
    t("app.history.summary", lang, { total, approved: counts.APPROVED || 0, denied: counts.DENIED || 0, pending: counts.PENDING || 0 }),
  ].filter(Boolean).join("\n");
  const lines = items.map((a) => {
    const what = oneForm ? "" : `**${String(a.formName || "—").slice(0, 80)}** — `;
    let line = `${STATUS_EMOJI[a.status] || "•"} ${what}${ts(a.createdAt)}`;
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
