// bot/src/utils/ticketAccess.js
// Личните права в канала на тикета (docs/TICKET_MOVE_PRIORITY_SPEC.md): на бота (§3) и на отворилия (М35–М46).
//
// Личното право на бота в каналите, които той създава или мести:
// Каналът забранява „вижда канала“ на @everyone; без този запис бот без Administrator не вижда
// собствения си тикет (docs.discord.com/developers/topics/permissions — забраната в канала се
// прилага след правата на ниво сървър и само Administrator я прескача).
import { OverwriteType, PermissionFlagsBits as F, PermissionsBitField } from "discord.js";
import { markOpenerRemoved } from "./api.js";

// Без Manage Roles: при създаване на канал Discord го приема само от администратор.
const NEEDED = [
  F.ViewChannel, F.SendMessages, F.ReadMessageHistory, F.EmbedLinks, F.AttachFiles,
  F.ManageChannels, F.ManageMessages, F.PinMessages,
];

/**
 * Записът на бота — само права, които той има на ниво сървър: за липсващо Discord отказва целия канал.
 * @returns {{ id: string, type: number, allow: bigint[] } | null} null, ако ботът не е в кеша
 */
export function botAccessOverwrite(guild) {
  const me = guild?.members?.me;
  if (!me?.id || !me.permissions?.has) return null;
  return { id: me.id, type: OverwriteType.Member, allow: NEEDED.filter((bit) => me.permissions.has(bit)) };
}

/** Правата, с които отворилият влиза в тикета си. */
export const OPENER_ACCESS = ["ViewChannel", "SendMessages", "ReadMessageHistory", "AttachFiles", "EmbedLinks"];
const OPENER_BITS = PermissionsBitField.resolve(OPENER_ACCESS);
const NOT_A_MEMBER = new Set([10007, 10013]); // Unknown Member · Unknown User

/** На кого се пази достъпът при местене и „Отвори отново“. null — екипът го е махнал и само екипът го връща (М41). */
export const openerOf = (ticket) => (ticket?.creatorRemoved ? null : ticket?.creatorId ?? null);

const ALREADY_OUT = new Set([10007, 10009]); // Unknown Member (нишка) · Unknown Overwrite (канал)
/** Отворилият вече е бил без личен достъп: махането е изпълнено, остава решението (М44). Другите откази се хвърлят. */
export const outAlready = (err) => { if (!ALREADY_OUT.has(err?.code)) throw err; };

/**
 * /ticket add|remove. За отворилия първо се записва решението и после се пипа Discord: иначе махнат човек би се
 * върнал при следващото местене. Откаже ли Discord, записът се връща, но само ако тази команда го е сменила: иначе
 * би изтрил решение, взето междувременно. Хвърля при отказ и на двете места (М44).
 */
export async function setMember(ticket, userId, removed, act) {
  if (userId !== ticket.creatorId) return act();
  await markOpenerRemoved(ticket, removed);
  try {
    return await (removed ? act().catch(outAlready) : act());
  } catch (err) {
    if ((ticket.creatorRemoved === true) !== removed) await markOpenerRemoved(ticket, !removed).catch(() => {});
    throw err;
  }
}

/**
 * Отворилият ВИНАГИ вижда тикета си, и след местене (решение на собственика, 27.12.2026), освен ако екипът го е махнал.
 * @param {{ allow: bigint, deny: bigint } | null | undefined} own сегашният му личен запис
 * @returns {{ type: number, allow: bigint, deny: bigint } | null} записът, който му връща достъпа; null — вижда го
 */
export function openerAccess(own) {
  if (own && (own.allow & F.ViewChannel)) return null;
  return { type: OverwriteType.Member, allow: (own?.allow ?? 0n) | OPENER_BITS, deny: (own?.deny ?? 0n) & ~OPENER_BITS };
}

/** Още ли е в сървъра. Временна грешка не е „напуснал“: по-добре излишен запис, отколкото скрит тикет. */
export async function inServer(guild, userId) {
  if (guild.members.cache.has(userId)) return true;
  return guild.members.fetch(userId).then(() => true, (err) => !NOT_A_MEMBER.has(err?.code));
}

// Достъп, който ботът сам е върнал при местене. Discord му праща събитие и за собствената промяна, а тя не е решение на
// човек (М45). По време, а не до първото събитие: с White-label бот едно и също идва и през двата.
const OWN_GRANT_MS = 10_000;
const ownGrants = new Map();
const grantKey = (channelId, userId) => `${channelId}:${userId}`;
export const isOwnGrant = (channelId, userId) => (ownGrants.get(grantKey(channelId, userId)) ?? 0) > Date.now();
/** Изпълнява местене, което връща достъпа на човека, и отбелязва събитието му като наше. */
export async function asOwnGrant(channelId, userId, act) {
  const key = grantKey(channelId, userId);
  ownGrants.set(key, Infinity); // заявката може да чака ред в Discord
  try {
    return await act();
  } finally {
    ownGrants.set(key, Date.now() + OWN_GRANT_MS);
    setTimeout(() => { if (!isOwnGrant(channelId, userId)) ownGrants.delete(key); }, OWN_GRANT_MS + 1).unref?.();
  }
}

/**
 * Дава на отворилия стандартните права наново (заменя личния му запис). Хвърля при отказ на Discord.
 * Само права, които ботът има в сървъра или в категорията: за липсващо Discord отказва целия запис (50013).
 */
export function letOpenerIn(channel, openerId, reason) {
  const me = channel.guild.members.me;
  const held = OPENER_ACCESS.filter((p) => !me || me.permissions.has(p) || channel.parent?.permissionsFor(me)?.has(p));
  return asOwnGrant(channel.id, openerId, () => channel.permissionOverwrites.create(
    openerId, Object.fromEntries(held.map((p) => [p, true])), { type: OverwriteType.Member, reason }));
}
