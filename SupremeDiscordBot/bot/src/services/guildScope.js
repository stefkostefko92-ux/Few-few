// bot/src/services/guildScope.js
// 3.19.0 (Д12, docs/AUDIT_319_SPEC.md) — КОЙ от нашите ботове работи за даден сървър.
//
// В един процес вървят главният бот и по един бранд бот на White-label сървър. Сървърът може
// да държи само единия, само другия или и двата. Вътрешните маршрути търсеха единствено през
// главния → в сървър само с бранд бот таблото казваше „ботът го няма“, а решения по кандидатури,
// напомняния, анкети и затваряния не стигаха до Discord.
//
// Три правила, на едно място:
//   1. Първо бранд ботът, после главният — и само такъв, който наистина е в сървъра.
//   2. Канал и съобщение се търсят В РАМКИТЕ на сървъра. `client.channels.fetch(id)` търси през
//      ВСИЧКИ сървъри на споделения бот, тоест чужд channelId би станал публикуване при чужд клиент.
//   3. Съобщение се редактира само от бота, който го е пратил (Discord: 50005).
import { PermissionFlagsBits } from "discord.js";
import { brandPending, customClients, getClientForGuild } from "./clientManager.js";

const UNKNOWN_CHANNEL = 10003;
const UNKNOWN_MESSAGE = 10008;
const NOT_IN_GUILD = new Set([10004, 50001]); // Unknown Guild / Missing Access: Discord потвърди, че ботът не е вътре
/** Съобщението е на бот, който вече не е наш (сменен токен): само нова публикация помага. */
export const NOT_AUTHOR = "NOT_AUTHOR";
/** Бранд ботът на сървъра още се свързва: „няма го“ не е отговор, „опитай пак“ е (Д18.20). */
export const BOT_CONNECTING = "BOT_CONNECTING";
export const connectingError = () => Object.assign(
  new Error("The server's own bot is still connecting to Discord. Try again in a minute."), { code: BOT_CONNECTING });
export { brandPending };

let mainClient = null;
/** Вика се веднъж от index.js: командите подават бранд клиента си, а главният трябва да се намира пак. */
export function setMainClient(client) { mainClient = client; }

const unique = (list) => list.filter((c, i, a) => c && a.indexOf(c) === i);

/** Кандидатите по ред: бранд бот (ако е свързан) → главният → подаденият от извикващия. */
export function clientsFor(serverId, fallback = null) {
  return unique([getClientForGuild(serverId, mainClient || fallback), mainClient, fallback]);
}

/** ID-тата на нашите ботове за сървъра: всеки от тях има лично право в тикет, който е създал. */
export const ourBotIds = (serverId, fallback = null) => new Set(clientsFor(serverId, fallback).map((c) => c.user?.id).filter(Boolean));

/**
 * Сървърът през всеки наш бот, който е в него. REST се пита само ако кешът на никого не го знае —
 * иначе махнат бранд бот би струвал по една отказана заявка на всяко действие.
 * `strict`: срив на Discord и бранд бот, който още се свързва, се хвърлят, вместо да изглеждат като „няма го“.
 */
export async function guildsFor(serverId, fallback = null, { strict = false } = {}) {
  if (!serverId) return [];
  const clients = clientsFor(serverId, fallback).filter((c) => c.guilds);
  const cached = clients.map((c) => c.guilds.cache?.get?.(serverId)).filter(Boolean);
  if (cached.length) return cached;
  for (const c of clients) {
    const guild = await Promise.resolve(c.guilds.fetch?.(serverId)).catch((err) => {
      if (strict && !NOT_IN_GUILD.has(err?.code)) throw err;
      return null;
    });
    if (guild) return [guild];
  }
  if (strict && brandPending(serverId)) throw connectingError();
  return [];
}

/** Сървърът през първия ни бот в него; `need` — право, с което предпочитаме бота (напр. ManageChannels). */
export async function guildFor(serverId, fallback = null, { need = null } = {}) {
  const guilds = await guildsFor(serverId, fallback);
  if (!need) return guilds[0] || null;
  return guilds.find((g) => g.members?.me?.permissions?.has?.(need)) || guilds[0] || null;
}

/** Сървърът през наш бот, който има правото — подаденият, ако може. Само от кеша; никой ли не може → подаденият. */
export function guildWith(guild, permission) {
  const can = (g) => g?.members?.me?.permissions?.has?.(permission);
  return can(guild) ? guild : clientsFor(guild.id).map((c) => c.guilds?.cache?.get?.(guild.id)).find(can) || guild;
}

/** Може ли ботът на този сървър да дава и маха ролята: Manage Roles и негова роля над нея. */
export function canManageRole(guild, roleId) {
  const me = guild.members?.me;
  const role = guild.roles?.cache?.get?.(roleId);
  if (!me?.permissions?.has?.(PermissionFlagsBits.ManageRoles)) return false;
  return !role || !me.roles?.highest || role.comparePositionTo(me.roles.highest) < 0;
}

const inGuild = (channel, serverId) => {
  const owner = channel?.guildId || channel?.guild?.id;
  return !owner || String(owner) === String(serverId);
};

/** Грешката изплува нарочно: „няма го“ и „не ми дават да го видя“ са различни отговори. */
async function channelIn(guild, serverId, channelId) {
  const channel = guild.channels.cache?.get?.(channelId) || await guild.channels.fetch(channelId);
  return channel && inGuild(channel, serverId) ? channel : null;
}

/** Може ли ТОЗИ бот да пише в канала. Тикет, отворен от единия бот, е скрит за другия. */
function canWrite(channel, guild) {
  const me = guild.members?.me;
  if (!me || typeof channel?.permissionsFor !== "function") return true; // не знаем → опитваме
  const perms = channel.permissionsFor(me);
  if (!perms) return true;
  const send = channel.isThread?.() ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages;
  return perms.has(PermissionFlagsBits.ViewChannel) && perms.has(send);
}

/** Каналът през бот, който може да пише в него; ако никой не може — през първия, за да каже Discord защо. */
export async function channelFor(serverId, channelId, fallback = null) {
  if (!serverId || !channelId) return null;
  let first = null;
  for (const guild of await guildsFor(serverId, fallback)) {
    const channel = await channelIn(guild, serverId, channelId).catch(() => null);
    if (!channel) continue;
    if (canWrite(channel, guild)) return channel;
    first ||= channel;
  }
  return first;
}

/**
 * Съобщение, пратено от НАШ бот, през бота, който го е пратил.
 * null = Discord потвърди, че каналът или съобщението ги няма (10003/10008) или ботът не е в сървъра.
 * Всяка друга грешка (50001, 429, 5xx) се хвърля — таблото не бива да каже „публикувай пак“ за
 * съобщение, което е живо, а само недостъпно в момента. Докато бранд ботът се свързва, само „няма го“ от
 * Discord е окончателно; всичко друго е „опитай пак“.
 */
export async function ownMessage(serverId, channelId, messageId, fallback = null) {
  let failure = null, gone = false;
  for (const guild of await guildsFor(serverId, fallback)) {
    try {
      const channel = await channelIn(guild, serverId, channelId);
      const msg = channel ? await channel.messages.fetch(messageId) : null;
      if (!msg) continue;
      const me = guild.client?.user?.id;
      if (me && msg.author?.id && msg.author.id !== me) {
        failure ||= Object.assign(
          new Error("This message was posted by another bot (the server's bot token was changed). Publish it again, then delete the old message in Discord."),
          { code: NOT_AUTHOR },
        );
        continue;
      }
      return { channel, msg };
    } catch (err) {
      if (err?.code === UNKNOWN_CHANNEL || err?.code === UNKNOWN_MESSAGE) gone = true;
      else failure = err;
    }
  }
  if (!gone && brandPending(serverId)) throw connectingError();
  if (failure) throw failure;
  return null;
}

/** ЛС до човек от сървъра: от бранд бота, а ако той не може (няма общ сървър) — от главния. */
export async function dmFor(serverId, userId, payload, fallback = null) {
  let failure = null;
  for (const c of clientsFor(serverId, fallback)) {
    try {
      const user = await c.users.fetch(userId);
      await user.send(payload);
      return true;
    } catch (err) { failure = err; }
  }
  if (failure) console.warn(`[dm] ${serverId}: ${failure?.code ?? "?"} ${failure?.message ?? failure}`);
  return false;
}

/** Друг наш бот още ли е в сървъра (без този, който току-що е напуснал)? */
export function anotherBotIn(serverId, leaving) {
  // Картата направо, не getClientForGuild. Бранд бот, който още се свързва, няма пълен кеш → приемаме, че
  // е вътре; не е ли, самият той го отбелязва, щом се свърже (clientManager.js, ClientReady).
  const brand = customClients.get(serverId);
  if ((!brand || brand !== leaving) && brandPending(serverId)) return true;
  return [brand, mainClient].some((c) => c && c !== leaving && c.guilds?.cache?.has?.(serverId));
}
