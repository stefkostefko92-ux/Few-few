// bot/src/__tests__/botChannelAccess.test.js
// Ботът вижда каналите, които сам създава (docs/TICKET_MOVE_PRIORITY_SPEC.md, §3, Б1–Б2).
//
// ЗАЩО: каналът на тикета забранява „вижда канала“ на @everyone, а ботът не беше в списъка с права.
// На сървър, поканил бота с Administrator, не си личи; с правата от официалната ни покана ботът създаваше
// канал, в който после не можеше да пише. Правата се смятат с истинските класове на discord.js.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { realGuild, INVITE, bits, ID } from "./helpers/realGuild.js";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: vi.fn(), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));
const { createTicketFromPanel } = await import("../events/interactionCreate.js");
const { botAccessOverwrite } = await import("../utils/ticketAccess.js");

beforeEach(() => vi.clearAllMocks());

/** Discord създава канала с подадените права; връща истинския канал. */
async function openTicket(w) {
  let made;
  w.client.rest.post = vi.fn(async (_r, { body }) => ({
    id: "700000000000000099", type: 0, guild_id: ID.guild, name: body.name, position: 5,
    parent_id: body.parent_id ?? null, permission_overwrites: body.permission_overwrites,
  }));
  const create = w.guild.channels.create.bind(w.guild.channels);
  w.guild.channels.create = async (o) => {
    made = await create(o);
    made.send = vi.fn(async () => ({}));
    made.setName = vi.fn(async () => {});
    return made;
  };
  const member = w.guild.members.cache.get(ID.creator);
  member.user.send = vi.fn(async () => {});
  const interaction = { guild: w.guild, guildId: ID.guild, client: w.client, user: member.user, member, locale: "en", editReply: vi.fn(async () => {}) };
  get.mockResolvedValue({ data: { allowed: true } });
  post.mockResolvedValue({ data: { id: "ticket-1", number: 1, priority: "NORMAL" } });
  const r = await createTicketFromPanel(interaction, { id: "p1", name: "P", supportRoleIds: [ID.support] }, null);
  return { r, made };
}

describe("Б1 — новият тикет", () => {
  it("с правата от поканата (без Administrator) ботът вижда и пише в канала", async () => {
    const w = realGuild({ botPerms: INVITE });
    const { r, made } = await openTicket(w);
    expect(r.ok).toBe(true);
    const p = made.permissionsFor(w.guild.members.me);
    for (const name of ["ViewChannel", "SendMessages", "EmbedLinks", "ReadMessageHistory", "ManageChannels"]) expect(p.has(bits[name]), name).toBe(true);
    expect(made.permissionsFor(ID.guild).has(bits.ViewChannel)).toBe(false); // останалите — не
  });
});

describe("Б2 — само права, които ботът има в сървъра", () => {
  it("липсващо право не се иска: Discord отказва цялото създаване заради него", () => {
    const w = realGuild({ botPerms: bits.ViewChannel | bits.SendMessages | bits.ManageChannels | bits.ManageRoles });
    const o = botAccessOverwrite(w.guild);
    expect(o).toMatchObject({ id: ID.bot, type: 1 });
    // ReadMessageHistory идва от @everyone на сървъра; EmbedLinks и ManageMessages ботът няма.
    expect(o.allow.reduce((a, b) => a | b, 0n)).toBe(bits.ViewChannel | bits.SendMessages | bits.ManageChannels | bits.ReadMessageHistory);
  });
  it("Manage Roles никога не се иска в канала — Discord го позволява само на администратор", () => {
    expect(botAccessOverwrite(realGuild({ botPerms: INVITE }).guild).allow).not.toContain(bits.ManageRoles);
  });
  it("ботът е непознат (без кеш) → няма запис, а не счупено създаване", () => {
    expect(botAccessOverwrite({ id: ID.guild })).toBeNull();
  });
});
