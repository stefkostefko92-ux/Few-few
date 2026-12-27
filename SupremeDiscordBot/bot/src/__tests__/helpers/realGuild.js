// bot/src/__tests__/helpers/realGuild.js
// Сървър от ИСТИНСКИТЕ класове на discord.js; подменена е само мрежата (`client.rest`).
// Така тестът вижда точното тяло на заявката и правата, които Discord би изчислил — подменен канал
// с `permissionOverwrites: { create: vi.fn() }` не може да покаже, че ботът сам се е заключил.
import { vi } from "vitest";
import { Client, PermissionFlagsBits as F } from "discord.js";

export const ID = {
  guild: "333333333333333333", bot: "900000000000000000", botRole: "900000000000000001", owner: "100000000000000000",
  creator: "222222222222222222", added: "222222222222222223", named: "222222222222222224", staff: "222222222222222225",
  support: "555555555555555551", observer: "555555555555555552", managers: "555555555555555553", member: "555555555555555554",
  ticket: "700000000000000001", from: "700000000000000010", to: "700000000000000020", text: "700000000000000030",
};
/** Правата от нашата официална покана (utils/permissionCheck.js) — без Administrator. */
export const INVITE = 2252195219238096n;
export const VIEW = F.ViewChannel;
const TALK = F.ViewChannel | F.SendMessages | F.ReadMessageHistory;
const ow = (id, type, allow = 0n, deny = 0n) => ({ id, type, allow: String(allow), deny: String(deny) });
export const role = (id, allow, deny) => ow(id, 0, allow, deny);
export const person = (id, allow, deny) => ow(id, 1, allow, deny);
export const apiError = (code) => Object.assign(new Error(`Discord ${code}`), { code });
export const bits = F;

/**
 * @param {object} o
 * @param {bigint} [o.botPerms] права на ролята на бота
 * @param {bigint} [o.everyone] права на @everyone на ниво сървър
 * @param {object[]} [o.category] права на категорията, в която се мести
 * @param {object[]} [o.ticket] права на канала на тикета
 * @param {Record<string, bigint>} [o.rolePerms] права на ролите на ниво сървър
 */
export function realGuild({ botPerms = INVITE, everyone = TALK, category = [role(ID.guild, 0n, VIEW)], ticket, rolePerms = {} } = {}) {
  const client = new Client({ intents: [] });
  client.user = { id: ID.bot, toString: () => `<@${ID.bot}>`, displayAvatarURL: () => null, username: "Supreme" };
  const mkRole = (id, name, permissions, position, managed = false) => (
    { id, name, permissions: String(permissions), position, managed, color: 0, hoist: false, mentionable: false });
  const channels = [
    { id: ID.from, type: 4, name: "Support", position: 0, permission_overwrites: [] },
    { id: ID.to, type: 4, name: "VIP", position: 1, permission_overwrites: category },
    { id: ID.text, type: 0, name: "general", position: 2, permission_overwrites: [] },
    { id: ID.ticket, type: 0, name: "ticket-1", position: 0, parent_id: ID.from, permission_overwrites: ticket ?? [
      role(ID.guild, 0n, VIEW),
      person(ID.creator, TALK),
      person(ID.added, TALK),
      role(ID.support, TALK | F.ManageMessages),
      role(ID.observer, F.ViewChannel | F.ReadMessageHistory, F.SendMessages),
    ] },
  ];
  const guild = client.guilds._add({
    id: ID.guild, name: "G", owner_id: ID.owner, features: [], emojis: [], stickers: [], channels,
    roles: [
      mkRole(ID.guild, "@everyone", everyone, 0),
      mkRole(ID.botRole, "Supreme", botPerms, 9, true),
      ...[["support", ID.support], ["observer", ID.observer], ["managers", ID.managers], ["member", ID.member]]
        .map(([name, id], i) => mkRole(id, name, rolePerms[id] ?? 0n, i + 1)),
    ],
    // Без joined_at членът е „частичен“ и кодът го пита наново от Discord, вместо да го прочете.
    members: [[ID.bot, "bot", [ID.botRole]], [ID.creator, "bob", []], [ID.added, "eva", []], [ID.named, "ivo", []], [ID.staff, "ana", [ID.support]]]
      .map(([id, username, roles]) => ({ user: { id, username, discriminator: "0" }, roles, joined_at: "2026-01-01T00:00:00.000Z" })),
  });
  const channel = guild.channels.cache.get(ID.ticket);
  channel.send = vi.fn(async () => ({}));
  /** Каквото Discord прави при успех: каналът приема новите стойности. */
  client.rest.patch = vi.fn(async (_route, { body }) => ({
    id: ID.ticket, type: 0, guild_id: ID.guild, name: "ticket-1", position: 0,
    parent_id: body.parent_id ?? channel.parentId,
    // setParent не праща права, но Discord винаги ги връща; без тях discord.js изчиства кеша си.
    permission_overwrites: body.permission_overwrites
      ?? channel.permissionOverwrites.cache.map((o) => ({ id: o.id, type: o.type, allow: String(o.allow.bitfield), deny: String(o.deny.bitfield) })),
  }));
  // permissionOverwrites.edit/create/delete: Discord връща новото състояние през gateway — тук веднага.
  client.rest.put = vi.fn(async (_route, { body }) => {
    channel.permissionOverwrites._add({ id: body.id, type: body.type, allow: String(BigInt(body.allow?.bitfield ?? body.allow ?? 0)), deny: String(BigInt(body.deny?.bitfield ?? body.deny ?? 0)) });
  });
  client.rest.delete = vi.fn(async (route) => { channel.permissionOverwrites.cache.delete(String(route).split("/").pop()); });
  return { client, guild, channel, category: guild.channels.cache.get(ID.to), patch: client.rest.patch };
}

/** Правата от една заявка (по подразбиране последната): id → { type, allow, deny } като BigInt. */
export function sentOverwrites(patch, call = -1) {
  const { body } = patch.mock.calls.at(call)[1];
  return new Map(body.permission_overwrites.map((o) => [o.id, { type: o.type, allow: BigInt(o.allow), deny: BigInt(o.deny) }]));
}
export const allows = (o, bit) => !!o && (o.allow & bit) === bit;
export const denies = (o, bit) => !!o && (o.deny & bit) === bit;
