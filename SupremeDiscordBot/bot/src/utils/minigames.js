// bot/src/utils/minigames.js
// v50 — Server Season, етап 3 от страната на бота: Counting (чете съдържание
// САМО в обявения канал), съобщенията за куест (публикуване + редактиране с
// охлаждане), trivia (публикуване/затваряне), и броенето на гласове за /wyr
// (в паметта — не заслужава таблица). Backend-ът е съдията навсякъде.
import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import api from "./api.js";
import { BRAND, SUCCESS, WARNING, MUTED, INFO } from "./colors.js";
import { t, resolveLangForGuild } from "../i18n/index.js";

export const QUEST_EDIT_COOLDOWN_MS = 60 * 1000;
const questEditAt = new Map(); // questId → last edit ms
const wyrVotes = new Map();    // messageId → { a:Set, b:Set, expiresAt }
export const WYR_TTL_MS = 60 * 60 * 1000;

// ─── Counting ────────────────────────────────────────────────────────────────
// 3.17.0 (Р1, преглед на привилегированите intents): броенето НЕ чете текста на всяко
// съобщение в канала. Брои се с /count number:12 или със споменаване „@Supreme 12“ —
// Discord дава текста на съобщение, което споменава приложението, и без Message Content.
// Голо „12“ в канала вече не се брои: текстът му не се докосва изобщо.

/** Само цяло положително число — огледално на backend/lib/game/counting.js. */
export function parseCount(content) {
  const m = /^\s*(\d{1,9})\s*$/.exec(String(content ?? ""));
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 ? n : null;
}

/** Споменат ли е ТОЗИ клиент (главният или white-label — всеки със собственото си ID)? */
export function mentionsMe(message) {
  const me = message?.client?.user?.id;
  return !!me && !!message?.mentions?.users?.has?.(me);
}

/**
 * Числото след махане на споменаването на бота (`<@ID>` или `<@!ID>`); друго → null.
 * Споменаването трябва да е В ТЕКСТА (ревю на Дискорджията, 16.12.2026): отговор с пинг
 * към съобщение на бота слага бота в `mentions`, но „5“ там е голо число — не се брои.
 */
export function parseMentionCount(content, botId) {
  if (!botId) return null;
  const text = String(content ?? "");
  const mention = new RegExp(`<@!?${botId}>`, "g");
  if (!mention.test(text)) return null;
  return parseCount(text.replace(mention, " "));
}

// Опашка по сървър: messageCreate идва по реда на Discord, но заявките към
// backend-а тръгваха паралелно — „6“ можеше да стигне преди „5“ и да бъде
// обявено за грешка, а бройката — нулирана (одит на Кодаджията 25.09.2026).
// Споменаванията и /count минават през ЕДНА опашка.
const countingQueue = new Map(); // guildId → последната обещана обработка

function enqueueCount(gid, fn) {
  const run = (countingQueue.get(gid) || Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {});
  countingQueue.set(gid, tail);
  tail.then(() => { if (countingQueue.get(gid) === tail) countingQueue.delete(gid); });
  return run;
}

/**
 * Извиква се от messageCreate за всяко съобщение. Текстът се чете САМО ако каналът е
 * обявеният И съобщението споменава този бот. Връща какво е направил (за тестове).
 */
export function onCounting(message, settings) {
  const number = countNumberForMe(message, settings);
  if (number === null) return Promise.resolve(null); // чат в канала е позволен — не се брои и не се трие
  return enqueueCount(message.guildId, () => applyCountMessage(message, number));
}

/**
 * Числото, което ТОЗИ клиент би преброил, иначе null. Същите пазачи като onCounting и в
 * същия ред: обявеният канал → споменат е този клиент → едва тогава текстът се чете.
 * RB1 (финално ревю, 16.12.2026): messageCreate заявява ключа срещу двойно броене само
 * когато това върне число — иначе неспоменатият клиент взимаше ключа на споменатия.
 */
export function countNumberForMe(message, settings) {
  if (!settings?.enabled || !settings.countingChannelId || settings.countingChannelId !== message?.channelId) return null;
  if (!mentionsMe(message)) return null; // без споменаване текстът не се чете
  return parseMentionCount(message.content, message.client.user.id);
}

/**
 * Заявката към бекенда (съдията). Връща `{ ok, number, record, milestone, xp }`,
 * `{ reset, code, reached, expected, high }` при грешно число или `{ ignored, code }`.
 */
async function postCount(serverId, userId, number) {
  try {
    const { data: out } = await api.post("/bot/game/counting", { serverId, userId, number });
    return { ok: true, number: out.number, record: out.record, milestone: out.milestone, xp: out.xp };
  } catch (err) {
    const d = err?.response?.data || {};
    if (d.error === "WRONG_NUMBER" || d.error === "SAME_USER") {
      return { reset: true, code: d.error, reached: d.reached ?? 0, expected: d.expected ?? 1, high: d.high ?? 0 };
    }
    return { ignored: true, code: d.error || "ERROR" }; // RACE / DISABLED — тихо
  }
}

/** /count — същата опашка и същият съдия като споменаването. */
export function countFromCommand(serverId, userId, number) {
  return enqueueCount(serverId, () => postCount(serverId, userId, number));
}

/** Текстовете на резултата — общи за споменаването и /count. */
export function countResultLines(res, userId, lang) {
  const user = `<@${userId}>`;
  if (res.reset) {
    const key = res.code === "WRONG_NUMBER" ? "game.counting.wrong" : "game.counting.sameUser";
    return [t(key, lang, { user, reached: res.reached, expected: res.expected, high: res.high })];
  }
  if (!res.ok) return [];
  const lines = [];
  if (res.milestone) {
    // XP за етап се дава веднъж на член (ключ counting:<число>) — при повторно
    // стигане след рестарт на броенето беше „(+0 XP)“ (одит 26.09.2026).
    const key = res.xp > 0 ? "game.counting.milestone" : "game.counting.milestoneNoXp";
    lines.push(t(key, lang, { number: res.number, user, xp: res.xp }));
  }
  if (res.record && res.number > 1 && res.number % 50 === 0) lines.push(t("game.counting.record", lang, { number: res.number }));
  return lines;
}

async function applyCountMessage(message, number) {
  const lang = await resolveLangForGuild(message.guildId).catch(() => "en");
  const out = await postCount(message.guildId, message.author.id, number);
  if (out.reset) {
    await message.react("❌").catch(() => {});
    const [line] = countResultLines(out, message.author.id, lang);
    await message.channel.send({ content: line, allowedMentions: { users: [message.author.id] } }).catch(() => {});
    return { reset: true, code: out.code };
  }
  if (!out.ok) return out;
  await message.react(out.record ? "🥇" : "✅").catch(() => {});
  for (const line of countResultLines(out, message.author.id, lang)) {
    await message.channel.send({ content: line, allowedMentions: { users: [message.author.id] } }).catch(() => {});
  }
  return { ok: true, number: out.number, record: out.record, milestone: out.milestone };
}

// ─── Куестове ────────────────────────────────────────────────────────────────
export function questEmbed(quest, lang, { rewards = null, chest = null, cancelled = false } = {}) {
  const goal = t(`game.quest.goal.${quest.type}`, lang, { target: quest.target });
  const e = new EmbedBuilder().setTitle(t("game.quest.title", lang, { emoji: quest.emoji || "🎯", goal }));
  if (quest.status === "COMPLETED") {
    const top = chest?.userId ? `<@${chest.userId}>` : "—";
    e.setColor(SUCCESS).setDescription(`${t("game.quest.completed", lang, { n: rewards?.length || 0, top })}${chest ? `\n${t("game.quest.chest", lang, { user: `<@${chest.userId}>`, sparks: chest.sparks, companion: chest.companion ? t("game.quest.chestCompanion", lang, { name: chest.companion.name }) : "" })}` : ""}`);
    if (chest?.companion?.imageUrl) e.setThumbnail(chest.companion.imageUrl);
  } else if (quest.status === "FAILED") {
    e.setColor(MUTED).setDescription(t(cancelled ? "game.quest.cancelled" : "game.quest.failed", lang, { progress: quest.progress, target: quest.target }));
  } else {
    e.setColor(BRAND)
      .setDescription(t("game.quest.body", lang, { bar: quest.bar, progress: quest.progress, target: quest.target, ends: `<t:${Math.floor(new Date(quest.endsAt).getTime() / 1000)}:R>` }))
      .setFooter({ text: t("game.quest.reward", lang, { sparks: quest.rewardSparks }) });
  }
  return e;
}

async function questChannel(client, serverId, channelId) {
  if (!channelId) return null;
  const guild = client.guilds.cache.get(serverId) || await client.guilds.fetch(serverId).catch(() => null);
  if (!guild) return null;
  const ch = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
  return ch?.isTextBased?.() ? ch : null;
}

/** Backend → /internal/game-quest: STARTED публикува, PROGRESS редактира (с охлаждане), COMPLETED/FAILED редактира + обявява. */
export async function handleQuestEvent(client, { event, serverId, quest, quests, rewards, chest, cancelled }) {
  const lang = await resolveLangForGuild(serverId).catch(() => "en");
  if (event === "PROGRESS") {
    let edited = 0;
    for (const q of quests || []) {
      const last = questEditAt.get(q.id) || 0;
      if (Date.now() - last < QUEST_EDIT_COOLDOWN_MS) continue;
      questEditAt.set(q.id, Date.now());
      if (await editQuestMessage(client, serverId, q, lang)) edited++;
    }
    return { edited };
  }
  if (!quest) return { ok: false };
  if (event === "STARTED") {
    const ch = await questChannel(client, serverId, quest.channelId);
    if (!ch) return { ok: false, reason: "no-channel" };
    const msg = await ch.send({ embeds: [questEmbed(quest, lang)] }).catch(() => null);
    if (!msg) return { ok: false, reason: "send-failed" };
    await api.patch(`/bot/game/quest/${quest.id}/message`, { messageId: msg.id, channelId: ch.id }).catch(() => {});
    return { ok: true, messageId: msg.id };
  }
  // COMPLETED / FAILED
  questEditAt.delete(quest.id);
  const embed = questEmbed(quest, lang, { rewards, chest, cancelled });
  const edited = await editQuestMessage(client, serverId, quest, lang, embed);
  if (event === "COMPLETED") {
    const ch = await questChannel(client, serverId, quest.channelId);
    if (ch && !edited) await ch.send({ embeds: [embed] }).catch(() => {});
    else if (ch && chest?.userId) await ch.send({ content: t("game.quest.completedPing", lang, { user: `<@${chest.userId}>` }), allowedMentions: { users: [chest.userId] } }).catch(() => {});
  }
  return { ok: true, edited };
}

async function editQuestMessage(client, serverId, quest, lang, embed = null) {
  if (!quest.messageId) return false;
  const ch = await questChannel(client, serverId, quest.channelId);
  if (!ch) return false;
  const msg = await ch.messages.fetch(quest.messageId).catch(() => null);
  if (!msg) return false;
  await msg.edit({ embeds: [embed || questEmbed(quest, lang)] }).catch(() => null);
  return true;
}

// ─── Trivia ──────────────────────────────────────────────────────────────────
const LETTERS = ["🇦", "🇧", "🇨", "🇩"];
export function triviaMessage(round, lang, { sparks = 30 } = {}) {
  const minutes = Math.max(1, Math.round((new Date(round.expiresAt).getTime() - Date.now()) / 60000));
  const embed = new EmbedBuilder().setColor(INFO)
    .setTitle(t(round.source === "KB" ? "game.trivia.kbTitle" : "game.trivia.title", lang))
    .setDescription(t("game.trivia.body", lang, { question: round.question, sparks, minutes }))
    .addFields(round.options.map((o, i) => ({ name: `${LETTERS[i]} ${o}`, value: "​", inline: false })));
  const row = new ActionRowBuilder().addComponents(round.options.map((_, i) =>
    new ButtonBuilder().setCustomId(`game:trivia:${round.id}:${i}`).setStyle(ButtonStyle.Secondary).setLabel(String.fromCharCode(65 + i))));
  return { embeds: [embed], components: [row] };
}

export async function postTrivia(client, serverId, round) {
  const lang = await resolveLangForGuild(serverId).catch(() => "en");
  const ch = await questChannel(client, serverId, round.channelId);
  if (!ch) return { ok: false, reason: "no-channel" };
  const msg = await ch.send(triviaMessage(round, lang)).catch(() => null);
  if (!msg) return { ok: false, reason: "send-failed" };
  await api.patch(`/bot/game/trivia/${round.id}/message`, { messageId: msg.id }).catch(() => {});
  return { ok: true, messageId: msg.id };
}

/** Затваряне от бота: показва отговора (победител или изтекло) и маха бутоните. */
export async function closeTriviaMessage(client, serverId, round, { winnerId = null, lang = null } = {}) {
  lang = lang || await resolveLangForGuild(serverId).catch(() => "en");
  const ch = await questChannel(client, serverId, round.channelId);
  if (!ch || !round.messageId) return false;
  const msg = await ch.messages.fetch(round.messageId).catch(() => null);
  if (!msg) return false;
  const answer = round.options?.[round.answer] ?? "?";
  const embed = EmbedBuilder.from(msg.embeds[0]).setColor(winnerId ? SUCCESS : MUTED)
    .setFooter({ text: winnerId ? t("game.trivia.winnerFooter", lang, { answer }) : t("game.trivia.noWinnerFooter", lang, { answer }) });
  await msg.edit({ embeds: [embed], components: [] }).catch(() => null);
  if (winnerId) await ch.send({ content: t("game.trivia.winner", lang, { user: `<@${winnerId}>`, answer }), allowedMentions: { users: [winnerId] } }).catch(() => {});
  return true;
}

// ─── Краят на сезона (етап 4) ────────────────────────────────────────────────
export function seasonEndEmbed({ season, top }, lang) {
  const medals = ["🥇", "🥈", "🥉"];
  const list = (top || []).map((r, i) => `${medals[i] || "•"} <@${r.userId}> — ${r.seasonXp} XP`).join("\n") || "—";
  return new EmbedBuilder().setColor(BRAND).setTitle(`🏁 ${season.name}`).setDescription(t("game.season.ended", lang, { season: season.name, top: `\n${list}` }));
}

export async function announceSeasonEnd(client, { serverId, season, top, announceChannelId }) {
  const ch = await questChannel(client, serverId, announceChannelId);
  if (!ch) return false;
  const lang = await resolveLangForGuild(serverId).catch(() => "en");
  const msg = await ch.send({ embeds: [seasonEndEmbed({ season, top }, lang)], allowedMentions: { users: (top || []).map((r) => r.userId) } }).catch(() => null);
  return !!msg;
}

// ─── Would you rather — гласове в паметта ────────────────────────────────────
export function wyrVote(messageId, userId, choice) {
  let v = wyrVotes.get(messageId);
  if (!v) { v = { a: new Set(), b: new Set(), expiresAt: Date.now() + WYR_TTL_MS }; wyrVotes.set(messageId, v); }
  v.a.delete(userId); v.b.delete(userId);
  (choice === "a" ? v.a : v.b).add(userId);
  // Чистене на старите (без таймер — при всеки глас).
  for (const [id, x] of wyrVotes) if (x.expiresAt < Date.now()) wyrVotes.delete(id);
  return { a: v.a.size, b: v.b.size };
}

export function wyrMessage(pair, lang, votes = { a: 0, b: 0 }) {
  const embed = new EmbedBuilder().setColor(WARNING).setTitle(t("game.wyr.title", lang))
    .setDescription(t("game.wyr.body", lang, { a: pair[0], b: pair[1] }))
    .setFooter({ text: t("game.wyr.votes", lang, { a: votes.a, b: votes.b }) });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("game:wyr:a").setStyle(ButtonStyle.Primary).setLabel("🅰️"),
    new ButtonBuilder().setCustomId("game:wyr:b").setStyle(ButtonStyle.Primary).setLabel("🅱️"),
  );
  return { embeds: [embed], components: [row] };
}

/** Само за тестове. */
export const __test = { questEditAt, wyrVotes };
