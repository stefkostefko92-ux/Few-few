// bot/src/__tests__/openerAlwaysSees.test.js
// Решение на собственика, 27.12.2026: „Човека който е отворил тикета винаги трябва да го вижда, дори и тикета да е
// преместен.“ (docs/TICKET_MOVE_PRIORITY_SPEC.md, М35–М40). С истинските класове на discord.js.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { realGuild, sentOverwrites, denies, role, person, apiError, bits, ID, INVITE, VIEW } from "./helpers/realGuild.js";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: vi.fn(), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { moveTicketToCategory } = await import("../utils/ticketCategory.js");
const { moveTicketToPanel } = await import("../utils/ticketLifecycle.js");
const { manageTicket } = await import("../utils/ticketManage.js");
const channelUpdate = (await import("../events/channelUpdate.js")).default;
const ticketCmd = (await import("../commands/ticket.js")).default;
const escalateCmd = (await import("../commands/escalate.js")).default;

const TALK = bits.ViewChannel | bits.SendMessages | bits.ReadMessageHistory;
const PRIVATE = role(ID.guild, 0n, VIEW);
const TEAM = role(ID.support, TALK | bits.ManageMessages);
const VIP = [PRIVATE, role(ID.managers, TALK | bits.ManageMessages)];
const OPENER = TALK | bits.AttachFiles | bits.EmbedLinks; // както при отварянето на тикета
const can = (w, id, perm = VIEW) => w.channel.permissionsFor(w.guild.members.cache.get(id) ?? id)?.has(perm);
const ticket = (over = {}) => ({ id: "t1", number: 1, serverId: ID.guild, status: "OPEN", creatorId: ID.creator, panelId: "p1",
  panel: { id: "p1", supportRoleIds: [ID.support], observerRoleIds: [] }, ...over });
const OPEN_BY = { creatorId: ID.creator };
const move = (w, over = {}) => moveTicketToCategory(w.channel, w.category, { guild: w.guild, teamRoleIds: [ID.support], ticket: OPEN_BY, ...over });

/** /ticket move, пуснат от човек от екипа. */
const runMove = (w) => ticketCmd.execute({
  guildId: ID.guild, guild: w.guild, channel: w.channel, channelId: ID.ticket, client: w.client, locale: "en",
  user: { id: ID.staff, toString: () => `<@${ID.staff}>` }, member: { roles: { cache: new Map([[ID.support, {}]]) }, permissions: { has: () => false } },
  options: { getSubcommand: () => "move", getChannel: () => w.category }, deferReply: vi.fn(), editReply: vi.fn(),
});

beforeEach(() => {
  vi.clearAllMocks();
  get.mockResolvedValue({ data: {} }); post.mockResolvedValue({ data: {} });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("местене в друга категория", () => {
  it.each([
    ["няма личен достъп (синхронизиран на ръка)", [PRIVATE, TEAM], VIP],
    ["скрит в самия тикет", [PRIVATE, TEAM, person(ID.creator, 0n, VIEW | bits.SendMessages)], VIP],
    ["новата категория го забранява поименно", [PRIVATE, TEAM], [...VIP, person(ID.creator, 0n, TALK)]],
  ])("М35: %s → вижда и пише", async (_n, own, category) => {
    const w = realGuild({ ticket: own, category });
    expect((await move(w)).ok).toBe(true);
    expect(w.patch, "пак с една заявка").toHaveBeenCalledTimes(1);
    expect(can(w, ID.creator, OPENER)).toBe(true);
  });

  it("М35: забрана от СТАРАТА категория също не го скрива", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM, person(ID.creator, 0n, VIEW)], category: VIP });
    w.guild.channels.cache.get(ID.from).permissionOverwrites._add(person(ID.creator, 0n, VIEW));
    await move(w);
    expect(can(w, ID.creator, OPENER)).toBe(true);
  });

  it("М35: вижда ли вече, правата му не се пипат (екипът може да му е спрял писането)", async () => {
    const own = person(ID.creator, VIEW | bits.ReadMessageHistory, bits.SendMessages);
    const w = realGuild({ ticket: [PRIVATE, TEAM, own], category: VIP });
    await move(w);
    expect(sentOverwrites(w.patch).get(ID.creator)).toEqual({ type: 1, allow: VIEW | bits.ReadMessageHistory, deny: bits.SendMessages });
  });

  it("М35: само отворилият — друг скрит на ръка човек остава скрит", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM, person(ID.named, 0n, VIEW)], category: VIP });
    await move(w);
    expect(denies(sentOverwrites(w.patch).get(ID.named), VIEW)).toBe(true);
  });

  it("М35: категорията му дава достъп поименно → не се казва, че е пропуснат", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM], category: [...VIP, person(ID.creator, TALK)] });
    expect((await move(w)).warnings).not.toContain("people");
  });

  it("М36: напуснал сървъра → местенето минава без него; временна грешка → все пак го връща", async () => {
    for (const [code, expected] of [[10007, false], [500, true]]) {
      const w = realGuild({ ticket: [PRIVATE, TEAM], category: VIP });
      w.guild.members.cache.delete(ID.creator);
      w.client.rest.get = vi.fn(async () => { throw apiError(code); });
      expect((await move(w)).ok).toBe(true);
      expect(sentOverwrites(w.patch).has(ID.creator), String(code)).toBe(expected);
    }
  });

  it("командата и таблото подават кой е отворил тикета", async () => {
    get.mockImplementation(async (url) => (url.includes("by-channel") ? { data: ticket() } : { data: { ok: true } }));
    post.mockResolvedValue({ data: { teamRoleIds: [ID.managers] } });
    const w = realGuild({ ticket: [PRIVATE, TEAM], category: VIP });
    await runMove(w);
    expect(can(w, ID.creator, OPENER)).toBe(true);

    const d = realGuild({ ticket: [PRIVATE, TEAM], category: VIP });
    await manageTicket({ guild: d.guild, channel: d.channel, action: "category", categoryId: ID.to, teamRoleIds: [ID.support], creatorId: ID.creator });
    expect(can(d, ID.creator, OPENER)).toBe(true);
  });
});

describe("местене в друг панел", () => {
  const from = { supportRoleIds: [ID.support], observerRoleIds: [] }, to = { id: "p2", name: "VIP", supportRoleIds: [ID.managers], observerRoleIds: [] };
  it.each([
    ["няма личен достъп", [PRIVATE, TEAM], from],
    ["забранен от старата категория", [PRIVATE, TEAM, person(ID.creator, 0n, VIEW)], from],
    ["забранен от категорията на /ticket move", [PRIVATE, TEAM, person(ID.creator, 0n, VIEW)], { ...from, categorySynced: true }],
  ])("М37: %s → вижда и пише", async (_n, own, source) => {
    const w = realGuild({ ticket: own });
    w.guild.channels.cache.get(ID.from).permissionOverwrites._add(person(ID.creator, 0n, VIEW));
    const r = await moveTicketToPanel(w.channel, w.guild, source, to, OPEN_BY);
    expect(can(w, ID.creator, OPENER)).toBe(true);
    expect(r.warnings).toEqual([]);
  });
  it("М37: вижда ли вече, няма излишна заявка", async () => {
    const w = realGuild();
    await moveTicketToPanel(w.channel, w.guild, from, to, OPEN_BY);
    expect(w.client.rest.put.mock.calls.some(([route]) => String(route).endsWith(ID.creator))).toBe(false);
  });
  it("М37: Discord отказва → екипът научава", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM] });
    const put = w.client.rest.put;
    w.client.rest.put = vi.fn(async (route, o) => { if (String(route).endsWith(ID.creator)) throw apiError(50013); return put(route, o); });
    expect((await moveTicketToPanel(w.channel, w.guild, from, to, OPEN_BY)).warnings).toContain("permissions");
  });
  it("М37: право, което ботът няма, не спира останалите (Discord отказва целия запис)", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM], botPerms: INVITE & ~bits.EmbedLinks });
    const put = w.client.rest.put;
    w.client.rest.put = vi.fn(async (route, o) => {
      if (BigInt(o.body.allow?.bitfield ?? o.body.allow) & bits.EmbedLinks) throw apiError(50013);
      return put(route, o);
    });
    expect((await moveTicketToPanel(w.channel, w.guild, from, to, OPEN_BY)).warnings).toEqual([]);
    expect(can(w, ID.creator, TALK | bits.AttachFiles)).toBe(true);
  });
  // 3.24.2: местенето не маха никого от нишка. Няма ли го, екипът го е махнал или сам е излязъл (М41).
  it("М37: тикет в нишка → местенето не пипа отворилия: който е вътре, остава", async () => {
    const w = realGuild();
    const thread = { isThread: () => true, members: { add: vi.fn(async () => {}), remove: vi.fn(async () => {}) } };
    await moveTicketToPanel(thread, w.guild, from, to, OPEN_BY);
    expect(thread.members.add).not.toHaveBeenCalledWith(ID.creator);
    expect(thread.members.remove).not.toHaveBeenCalled();
  });
  it("/escalate и таблото подават кой е отворил тикета", async () => {
    get.mockImplementation(async (url) => ({ data: url.includes("by-channel") ? ticket() : to }));
    const w = realGuild({ ticket: [PRIVATE, TEAM] });
    await escalateCmd.execute({
      guildId: ID.guild, guild: w.guild, channel: w.channel, channelId: ID.ticket, client: w.client, locale: "en",
      user: { id: ID.staff }, member: { roles: { cache: new Map([[ID.support, {}]]) }, permissions: { has: () => false } },
      options: { getString: (n) => (n === "panel" ? "p2" : null) }, deferReply: vi.fn(), editReply: vi.fn(),
    });
    expect(can(w, ID.creator, OPENER)).toBe(true);

    const d = realGuild({ ticket: [PRIVATE, TEAM] });
    await manageTicket({ guild: d.guild, channel: d.channel, action: "move", currentPanel: from, targetPanel: to, creatorId: ID.creator });
    expect(can(d, ID.creator, OPENER)).toBe(true);
  });
});

describe("каналът е преместен на ръка в Discord", () => {
  const lookups = () => get.mock.calls.filter(([u]) => u.includes("by-channel")).length;
  const answer = (t) => get.mockImplementation(async (url) => {
    if (!url.includes("by-channel")) return { data: {} };
    if (!t) throw Object.assign(new Error("404"), { response: { status: 404 } });
    return { data: t };
  });
  /** Истинското събитие: discord.js сам прави „преди“ и „след“ от данните на Discord. */
  const byHand = async (w, { parent = ID.to, overwrites = VIP, name = "ticket-1" } = {}) => {
    const { old, updated } = w.client.actions.ChannelUpdate.handle({
      id: ID.ticket, type: 0, guild_id: ID.guild, name, position: 0, parent_id: parent, permission_overwrites: overwrites });
    await channelUpdate.execute(old, updated);
  };

  it("М38: със „Sync permissions“ → отворилият си връща достъпа", async () => {
    answer(ticket());
    const w = realGuild({ category: VIP });
    await byHand(w);
    expect(can(w, ID.creator, OPENER)).toBe(true);
    expect(can(w, ID.added), "другите — както е решил администраторът").toBe(false);
  });
  it("М38: „Sync Now“ без смяна на категорията — също", async () => {
    answer(ticket());
    const w = realGuild();
    const parent = w.guild.channels.cache.get(ID.from).permissionOverwrites;
    for (const o of VIP) parent._add(o);
    await byHand(w, { parent: ID.from });
    expect(can(w, ID.creator, OPENER)).toBe(true);
  });
  it("М38: затворен тикет, обикновен канал или чужд сървър → нищо не се дава", async () => {
    for (const t of [null, ticket({ serverId: "999999999999999999" })]) {
      answer(t);
      const w = realGuild({ category: VIP });
      await byHand(w);
      expect(lookups()).toBe(1);
      expect(w.client.rest.put).not.toHaveBeenCalled();
      get.mockClear();
    }
  });
  it("М39: никой не е загубил достъп → бекендът не се пита", async () => {
    answer(ticket());
    const w = realGuild({ category: VIP });
    const keep = w.channel.permissionOverwrites.cache.map((o) => ({ id: o.id, type: o.type, allow: String(o.allow.bitfield), deny: String(o.deny.bitfield) }));
    await byHand(w, { overwrites: keep }); // преместен, но с правата си
    await byHand(w, { overwrites: keep, name: "друго-име" });
    expect(lookups()).toBe(0);
  });
  // 3.24.2: решението вече се и помни (М41, openerRemoved.test.js), затова бекендът се пита.
  it("М39: администратор скрива отворилия на ръка, без да мести → решението е негово", async () => {
    answer(ticket());
    const w = realGuild();
    await byHand(w, { parent: ID.from, overwrites: [PRIVATE, TEAM, person(ID.creator, 0n, VIEW)] });
    expect(lookups()).toBe(1);
    expect(w.client.rest.put).not.toHaveBeenCalled();
    expect(can(w, ID.creator)).toBe(false);
  });
  it("М39: Discord или бекендът отказват → събитието не хвърля", async () => {
    answer(ticket());
    const w = realGuild({ category: VIP });
    w.client.rest.put = vi.fn(async () => { throw apiError(50001); });
    await expect(byHand(w)).resolves.toBeUndefined();
    get.mockRejectedValue(new Error("ECONNREFUSED"));
    await expect(byHand(realGuild({ category: VIP }))).resolves.toBeUndefined();
  });
});

// Ревю на Дискорджията, 27.12.2026: връщането на достъпа идваше след скриването и отваряше затворения тикет.
describe("М40: затворен, докато каналът се мести → отворилият остава скрит", () => {
  const HIDDEN = [PRIVATE, TEAM, person(ID.creator, 0n, VIEW | bits.SendMessages)];
  const to = { id: "p2", name: "VIP", supportRoleIds: [ID.managers], observerRoleIds: [] };
  const from = { supportRoleIds: [ID.support], observerRoleIds: [] };
  /** Първите `open` справки намират отворен тикет, следващите — затворен (404). */
  const closesAfter = (open) => {
    let n = 0;
    get.mockImplementation(async (url) => {
      if (!url.includes("by-channel")) return { data: { ok: true } };
      if (n++ < open) return { data: ticket() };
      throw Object.assign(new Error("404"), { response: { status: 404 } });
    });
  };
  /** „Отвори отново“ връща точно тази двойка. */
  const hidden = (w) => w.channel.permissionOverwrites.cache.get(ID.creator)?.deny.has(VIEW | bits.SendMessages) === true;

  it("друг панел", async () => {
    closesAfter(0);
    const w = realGuild({ ticket: HIDDEN });
    await moveTicketToPanel(w.channel, w.guild, from, to, OPEN_BY);
    expect([can(w, ID.creator), hidden(w)]).toEqual([false, true]);
  });
  it("друга категория — от таблото и с командата", async () => {
    closesAfter(0);
    const d = realGuild({ ticket: HIDDEN, category: VIP });
    await manageTicket({ guild: d.guild, channel: d.channel, action: "category", categoryId: ID.to, teamRoleIds: [ID.support], creatorId: ID.creator });
    expect([can(d, ID.creator), hidden(d)]).toEqual([false, true]);

    closesAfter(1);
    const w = realGuild({ ticket: HIDDEN, category: VIP });
    await runMove(w);
    expect([can(w, ID.creator), hidden(w)]).toEqual([false, true]);
  });
  it("важи екипът ОТПРЕДИ местенето: роля от новата категория не прави отворилия екип", async () => {
    closesAfter(0);
    const d = realGuild({ ticket: HIDDEN, category: VIP });
    d.guild.members.cache.get(ID.creator)._roles.push(ID.managers);
    await manageTicket({ guild: d.guild, channel: d.channel, action: "category", categoryId: ID.to, teamRoleIds: [ID.support], creatorId: ID.creator });
    expect([can(d, ID.creator), hidden(d)]).toEqual([false, true]);

    closesAfter(1);
    const w = realGuild({ ticket: HIDDEN, category: VIP });
    w.guild.members.cache.get(ID.creator)._roles.push(ID.managers);
    await runMove(w);
    expect([can(w, ID.creator), hidden(w)]).toEqual([false, true]);
  });
  it("синхронизиран на ръка", async () => {
    closesAfter(1);
    const w = realGuild({ category: VIP });
    const { old, updated } = w.client.actions.ChannelUpdate.handle({
      id: ID.ticket, type: 0, guild_id: ID.guild, name: "ticket-1", position: 0, parent_id: ID.to, permission_overwrites: VIP });
    await channelUpdate.execute(old, updated);
    expect([can(w, ID.creator), hidden(w)]).toEqual([false, true]);
  });
  it("тикет в нишка", async () => {
    closesAfter(0);
    const w = realGuild();
    const thread = { id: ID.ticket, isThread: () => true, members: { add: vi.fn(async () => {}), remove: vi.fn(async () => {}) } };
    await moveTicketToPanel(thread, w.guild, { supportRoleIds: [] }, { supportRoleIds: [ID.support] }, OPEN_BY);
    // Затварянето го е махнало от нишката, а местенето не го добавя (3.24.2) → няма какво да се маха после.
    expect(thread.members.add.mock.calls.map(([id]) => id)).toEqual([ID.staff]);
  });
  it("бекендът не отговаря → тикетът се смята за отворен", async () => {
    get.mockRejectedValue(new Error("ECONNREFUSED"));
    const w = realGuild({ ticket: HIDDEN });
    await moveTicketToPanel(w.channel, w.guild, from, to, OPEN_BY);
    expect(can(w, ID.creator, OPENER)).toBe(true);
  });
});
