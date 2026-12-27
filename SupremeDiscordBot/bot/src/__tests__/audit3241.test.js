// bot/src/__tests__/audit3241.test.js
// 3.24.1 — находките от проверката на 3.24.0 (Discord частта), с истинските класове на discord.js.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { realGuild, role, person, apiError, bits, ID, VIEW } from "./helpers/realGuild.js";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn(), patchApi = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: (...a) => patchApi(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { finalizeTicketClose, moveTicketToPanel, reopenTicketChannel } = await import("../utils/ticketLifecycle.js");
const { setMainClient } = await import("../services/guildScope.js");
const escalateCmd = (await import("../commands/escalate.js")).default;
const ticketCmd = (await import("../commands/ticket.js")).default;
const { t } = await import("../i18n/index.js");

const TALK = bits.ViewChannel | bits.SendMessages | bits.ReadMessageHistory;
const READ = bits.ViewChannel | bits.ReadMessageHistory;
const PRIVATE = role(ID.guild, 0n, VIEW);
const can = (w, id, perm) => w.channel.permissionsFor(w.guild.members.cache.get(id)).has(perm);
const overwrite = (w, id) => w.channel.permissionOverwrites.cache.get(id);
const ticket = { id: "t1", number: 1, serverId: ID.guild, creatorId: ID.creator };
const panel = { supportRoleIds: [ID.support], observerRoleIds: [] };
const close = (w) => finalizeTicketClose(w.client, { guild: w.guild, channel: w.channel, ticket, panel, lang: "en" });

beforeEach(() => { vi.clearAllMocks(); get.mockResolvedValue({ data: {} }); post.mockResolvedValue({ data: {} }); });
afterEach(() => setMainClient(null));

describe("скрит на ръка човек остава скрит след „Отвори отново“", () => {
  const TICKET = [PRIVATE, person(ID.creator, TALK), person(ID.added, TALK), role(ID.support, TALK | bits.ManageMessages)];
  it.each([["вижда и пише", VIEW | bits.SendMessages], ["всичко", TALK], ["само вижда", VIEW]])("забрана „%s“ преди затварянето", async (_n, deny) => {
    const w = realGuild({ ticket: [...TICKET, person(ID.named, 0n, deny)] });
    for (let i = 0; i < 2; i++) { // и при второ затваряне и отваряне
      await close(w);
      expect([ID.named, ID.creator, ID.added].map((id) => can(w, id, VIEW))).toEqual([false, false, false]);
      await reopenTicketChannel(w.channel, panel, ticket);
      expect(can(w, ID.named, VIEW), `отваряне ${i + 1}`).toBe(false);
      for (const id of [ID.creator, ID.added]) expect(can(w, id, TALK), id).toBe(true);
    }
  });
});

describe("/escalate сменя и наблюдателите, не само поддръжката", () => {
  const from = { supportRoleIds: [ID.support], observerRoleIds: [ID.observer] };
  it("наблюдателят на стария панел вече не вижда; на новия вижда, без да пише", async () => {
    const w = realGuild();
    const r = await moveTicketToPanel(w.channel, w.guild, from, { supportRoleIds: [ID.member], observerRoleIds: [ID.managers] });
    expect(overwrite(w, ID.support)).toBeUndefined();
    expect(overwrite(w, ID.observer)).toBeUndefined();
    expect(overwrite(w, ID.member).allow.has(TALK | bits.ManageMessages)).toBe(true);
    expect([overwrite(w, ID.managers).allow.has(READ), overwrite(w, ID.managers).deny.has(bits.SendMessages)]).toEqual([true, true]);
    expect(r.warnings).toEqual([]);
    for (const id of [ID.creator, ID.added]) expect(can(w, id, TALK), id).toBe(true);
  });
  it("наблюдател там, екип тук → получава пълните права; екип там, наблюдател тук → само чете", async () => {
    const w = realGuild();
    await moveTicketToPanel(w.channel, w.guild, from, { supportRoleIds: [ID.observer], observerRoleIds: [ID.support] });
    expect(overwrite(w, ID.observer).allow.has(TALK | bits.ManageMessages)).toBe(true);
    expect(overwrite(w, ID.support).allow.has(bits.SendMessages)).toBe(false);
    expect(overwrite(w, ID.support).deny.has(bits.SendMessages)).toBe(true);
  });
  it("същият наблюдател в двата панела остава", async () => {
    const w = realGuild();
    await moveTicketToPanel(w.channel, w.guild, from, { supportRoleIds: [ID.member], observerRoleIds: [ID.observer] });
    expect(overwrite(w, ID.observer).allow.has(READ)).toBe(true);
  });
  it("правото вече го няма в канала (махнато на ръка) → не е проблем, който се докладва", async () => {
    const w = realGuild();
    w.client.rest.delete.mockRejectedValue(apiError(10009));
    expect((await moveTicketToPanel(w.channel, w.guild, from, { supportRoleIds: [ID.member] })).warnings).toEqual([]);
    w.client.rest.delete.mockRejectedValue(apiError(50013));
    expect((await moveTicketToPanel(w.channel, w.guild, from, { supportRoleIds: [ID.managers] })).warnings).toContain("permissions");
  });
  it("тикет за кандидатура (без панел) → нищо не се маха", async () => {
    const w = realGuild();
    await moveTicketToPanel(w.channel, w.guild, null, { supportRoleIds: [ID.member] });
    for (const id of [ID.support, ID.observer]) expect(overwrite(w, id), id).toBeDefined();
  });
});

const slash = (w, { sub, options = {} }) => ({
  guild: w.guild, guildId: ID.guild, channel: w.channel, channelId: ID.ticket, locale: "en", client: w.client,
  user: { id: ID.staff, toString: () => `<@${ID.staff}>` },
  member: { roles: { cache: new Map([[ID.support, {}]]) }, permissions: { has: () => true } },
  options: { getSubcommand: () => sub, getString: (k) => options[k] ?? null },
  deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}),
});
const reply = (i) => i.editReply.mock.calls.at(-1)[0];
const refusal = (status, code) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data: { error: "x", code } } });

describe("затворен тикет", () => {
  const closed = { data: { id: "t1", serverId: ID.guild, status: "CLOSED", priority: "NORMAL", panelId: "p1", panel: { id: "p1", name: "A", ...panel } } };
  it("/escalate → казва се, че е затворен; каналът не мърда", async () => {
    const w = realGuild();
    get.mockImplementation(async (u) => (u.includes("by-channel") ? closed : { data: { id: "p2", name: "B", supportRoleIds: [ID.member], categoryOpenId: ID.to } }));
    post.mockRejectedValue(refusal(409, "TICKET_NOT_OPEN"));
    const i = slash(w, { options: { panel: "p2" } });
    await escalateCmd.execute(i);
    expect(reply(i)).toBe(t("tkt.notOpen", "en"));
    expect(w.patch).not.toHaveBeenCalled();
  });
  it("/ticket priority → същият отговор, без обява в канала", async () => {
    const w = realGuild();
    get.mockResolvedValue(closed);
    patchApi.mockRejectedValue(refusal(409, "TICKET_NOT_OPEN"));
    const i = slash(w, { sub: "priority", options: { level: "URGENT" } });
    await ticketCmd.execute(i);
    expect(reply(i)).toBe(t("tkt.notOpen", "en"));
    expect(w.channel.send).not.toHaveBeenCalled();
  });
});

describe("двама сменят приоритета едновременно", () => {
  it("бекендът казва „вече е такъв“ → обявата не тагва ролята втори път", async () => {
    const w = realGuild();
    get.mockResolvedValue({ data: { id: "t1", serverId: ID.guild, status: "OPEN", priority: "NORMAL", panel: { ...panel, priorityPingUrgentRoleIds: [ID.managers] } } });
    const run = async (changed) => {
      patchApi.mockResolvedValue({ data: { priority: "URGENT", ...(changed !== undefined && { changed }) } });
      w.channel.send.mockClear();
      await ticketCmd.execute(slash(w, { sub: "priority", options: { level: "URGENT" } }));
      return w.channel.send.mock.calls[0][0].allowedMentions;
    };
    expect(await run(true)).toEqual({ roles: [ID.managers] });
    expect(await run(false)).toEqual({ parse: [] });
    expect(await run(undefined), "по-стар бекенд").toEqual({ roles: [ID.managers] });
  });
});
