// bot/src/utils/ticketCategory.js
// /ticket move и „Премести в категория“ от таблото (docs/TICKET_MOVE_PRIORITY_SPEC.md, §1).
//
// „Sync Now“ на Discord (lock_permissions) замества ВСИЧКИ права с тези на категорията — човекът,
// отворил тикета, губи достъп. Затова правата се сглобяват тук и отиват с една заявка заедно с новата
// категория: или минава всичко, или нищо.
import { ChannelType, OverwriteType, PermissionFlagsBits as F } from "discord.js";
import { asOwnGrant, botAccessOverwrite, inServer, openerAccess, openerOf } from "./ticketAccess.js";

const MAX_IN_CATEGORY = 50; // docs.discord.com/developers/resources/channel — „up to 50 channels“

const read = (ow) => ({ type: ow.type, allow: ow.allow.bitfield, deny: ow.deny.bitfield });
const has = (bits, bit) => (bits & bit) === bit;
/** `over` печели бит по бит пред `base`. */
const merge = (base, over) => ({
  type: over.type,
  allow: (base.allow & ~over.deny) | over.allow,
  deny: (base.deny & ~over.allow) | over.deny,
});
/**
 * Забрана за човек, взета от категорията. „Вижда“ без „пише“: двойката „вижда + пише“ е белегът на
 * затварянето и „Отвори отново“ би му дало достъп (ticketLifecycle.js).
 */
const personDeny = (deny) => (has(deny, F.ViewChannel) ? deny & ~F.SendMessages : deny);
/**
 * Забрана за човек, дошла от категорията, която тикетът напуска — отива си с нея. Всичко друго остава:
 * отворилият, добавените и човек, скрит на ръка в самия тикет.
 */
export function deniedByCategory(ow, category) {
  const old = category?.permissionOverwrites?.cache?.get(ow.id);
  return ow.type === OverwriteType.Member && !!old && !ow.allow.bitfield && !(ow.deny.bitfield & ~personDeny(old.deny.bitfield));
}
/** Отворилият е скрит на ръка в самия тикет: само „вижда“, и не от категорията му. Местенето го уважава (М41). */
export function hiddenByHand(channel, userId) {
  const ow = userId && channel.permissionOverwrites.cache?.get(userId);
  return !!ow && ow.deny.has(F.ViewChannel) && !ow.deny.has(F.SendMessages) && !deniedByCategory(ow, channel.parent);
}
const canView = (channel, role) => channel.permissionsFor(role)?.has(F.ViewChannel) === true;

/** Правата на тикета в новата категория: id → { type, allow, deny }. */
function combine({ channel, category, guild, teamRoleIds, creatorId, openerId }) {
  const ticket = channel.permissionOverwrites.cache;
  const wanted = category.permissionOverwrites.cache;
  const team = new Set(teamRoleIds);
  const bot = botAccessOverwrite(guild);
  const out = new Map();
  let people = false; // човек, на когото категорията дава достъп поименно

  for (const [id, ow] of wanted) {
    const o = read(ow);
    if (id === guild.id) continue;
    if (o.type === OverwriteType.Role) out.set(id, o);
    // Човек: забраната се пренася, достъпът — не (иначе остава в тикета и след следващото местене).
    else if (o.deny) out.set(id, { type: o.type, allow: 0n, deny: personDeny(o.deny) });
    if (o.type === OverwriteType.Member && has(o.allow, F.ViewChannel) && !ticket.has(id)
      && id !== bot?.id && id !== creatorId && !guild.members.cache.get(id)?.user?.bot) people = true;
  }

  for (const [id, ow] of ticket) {
    const o = read(ow);
    if (o.type === OverwriteType.Member) {
      // Току-що махнат отворил: каналът в паметта още носи достъпа му, а местенето праща целия списък (М45).
      if (id === creatorId && !openerId && has(o.allow, F.ViewChannel)) continue;
      if (!deniedByCategory(ow, channel.parent)) out.set(id, o);
      continue;
    }
    if (id === guild.id || !team.has(id)) continue;
    const role = guild.roles.cache.get(id);
    const fromCategory = out.get(id);
    // Сегашният екип остава само ако категорията реално му дава достъп; битовете ѝ печелят.
    if (!role || (fromCategory && has(fromCategory.allow, F.ViewChannel)) || !canView(category, role)) continue;
    const kept = fromCategory ? merge(o, fromCategory) : o;
    out.set(id, { ...kept, allow: kept.allow | F.ViewChannel, deny: kept.deny & ~F.ViewChannel });
  }

  // Тикетът не става публичен, каквато и да е категорията; другите ѝ забрани остават.
  const everyone = wanted.get(guild.id);
  const base = everyone ? read(everyone) : { type: OverwriteType.Role, allow: 0n, deny: 0n };
  out.set(guild.id, { ...base, allow: base.allow & ~F.ViewChannel, deny: base.deny | F.ViewChannel });

  if (bot) {
    const need = bot.allow.reduce((a, b) => a | b, 0n);
    const own = out.get(bot.id) ?? { type: bot.type, allow: 0n, deny: 0n };
    out.set(bot.id, { ...own, allow: own.allow | need, deny: own.deny & ~need });
  }
  return { out, people };
}

/**
 * Само правата, които ботът има в сървъра или в новата категория — другите Discord отказва (50013).
 * „Manage Permissions“ в канал приема само от администратор (docs.discord.com/developers/resources/guild,
 * Create Guild Channel), дори ботът да има Manage Roles в сървъра.
 */
function withinBotRights(overwrites, guild, category) {
  const me = guild.members.me;
  if (!me) return overwrites;
  let held = me.permissions.bitfield | (category.permissionsFor(me)?.bitfield ?? 0n);
  if (!me.permissions.has(F.Administrator)) held &= ~F.ManageRoles;
  return overwrites.map((o) => ({ ...o, allow: o.allow & held, deny: o.deny & held }));
}

/**
 * Мести тикета и подравнява правата му с категорията. Хвърля при отказ на Discord (нищо не е променено).
 * @param {import("discord.js").TextChannel} channel
 * @param {import("discord.js").CategoryChannel|null} category
 * @param {{ guild: import("discord.js").Guild, teamRoleIds?: string[], ticket?: {creatorId: string, creatorRemoved?: boolean}|null, reason?: string }} opts
 *   teamRoleIds — сегашният екип и наблюдателите на тикета
 *   ticket — отворилият вижда тикета и в новата категория, дори да е загубил личния си достъп; махнат — не (М41)
 * @returns {Promise<{ok:true, same:boolean, fromCategoryId:string|null, roleIds:string[], modRoleIds:string[], warnings:string[]}
 *   | {ok:false, code:"THREAD"|"BAD_CATEGORY"|"CATEGORY_FULL"}>}
 *   roleIds — ролите с достъп; modRoleIds — тези от тях с „Управление на съобщения“;
 *   warnings — people | private | partial | nobody
 */
export async function moveTicketToCategory(channel, category, { guild, teamRoleIds = [], ticket = null, reason = "Ticket moved to another category" }) {
  if (channel?.isThread?.()) return { ok: false, code: "THREAD" };
  const target = category?.id ? guild.channels.cache.get(category.id) : null;
  if (target?.type !== ChannelType.GuildCategory) return { ok: false, code: "BAD_CATEGORY" };
  const fromCategoryId = channel.parentId ?? null;
  const same = fromCategoryId === target.id;
  if (!same && target.children.cache.size >= MAX_IN_CATEGORY) return { ok: false, code: "CATEGORY_FULL" };

  const openerId = openerOf(ticket);
  const { out, people } = combine({ channel, category: target, guild, teamRoleIds, creatorId: ticket?.creatorId, openerId });
  const opener = openerId && !hiddenByHand(channel, openerId) && openerAccess(out.get(openerId));
  if (opener && await inServer(guild, openerId)) out.set(openerId, opener);
  const letsIn = !!openerId && has(out.get(openerId)?.allow ?? 0n, F.ViewChannel);
  const warnings = [];
  if (people) warnings.push("people");
  if (canView(target, guild.roles.everyone)) warnings.push("private");

  const permissionOverwrites = [...out].map(([id, o]) => ({ id, ...o }));
  const send = (overwrites) =>
    guild.channels.edit(channel, { parent: target.id, lockPermissions: false, permissionOverwrites: overwrites, reason });
  const edit = (overwrites) => (letsIn ? asOwnGrant(channel.id, openerId, () => send(overwrites)) : send(overwrites));
  let moved;
  try {
    moved = await edit(permissionOverwrites);
  } catch (err) {
    const allowed = withinBotRights(permissionOverwrites, guild, target);
    const dropped = allowed.some((o, i) => o.allow !== permissionOverwrites[i].allow || o.deny !== permissionOverwrites[i].deny);
    if (err?.code !== 50013 || !dropped) throw err;
    moved = await edit(allowed);
    warnings.push("partial");
  }

  const roles = [...out].filter(([id, o]) => o.type === OverwriteType.Role && id !== guild.id)
    // Ролята на бот (нашия или друг) не е екип: тя не отговаря на човека.
    .map(([id]) => guild.roles.cache.get(id)).filter((r) => r && !r.tags?.botId && canView(moved, r));
  if (!roles.length) warnings.push("nobody");
  return {
    ok: true, same, fromCategoryId, warnings,
    roleIds: roles.map((r) => r.id),
    modRoleIds: roles.filter((r) => moved.permissionsFor(r).has(F.ManageMessages)).map((r) => r.id),
  };
}
