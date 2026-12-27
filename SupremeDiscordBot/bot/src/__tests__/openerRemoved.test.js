// bot/src/__tests__/openerRemoved.test.js
// Решение на собственика, 27.12.2026: „Ако отворилият бъде махнат, не трябва да се връща в тикета при местене.“
// (docs/TICKET_MOVE_PRIORITY_SPEC.md, М41–М46). С истинските класове на discord.js.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { realGuild, sentOverwrites, role, person, apiError, bits, ID, VIEW } from "./helpers/realGuild.js";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: vi.fn(), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { reopenTicketChannel, finalizeTicketClose } = await import("../utils/ticketLifecycle.js");
const { manageTicket } = await import("../utils/ticketManage.js");
const channelUpdate = (await import("../events/channelUpdate.js")).default;
const ticketCmd = (await import("../commands/ticket.js")).default;
const escalateCmd = (await import("../commands/escalate.js")).default;

const TALK = bits.ViewChannel | bits.SendMessages | bits.ReadMessageHistory;
const PAIR = VIEW | bits.SendMessages; // белегът на затварянето
const PRIVATE = role(ID.guild, 0n, VIEW);
const TEAM = role(ID.support, TALK | bits.ManageMessages);
const VIP = [PRIVATE, role(ID.managers, TALK | bits.ManageMessages)];
const FROM = { supportRoleIds: [ID.support], observerRoleIds: [] };
const TO = { id: "p2", name: "VIP", supportRoleIds: [ID.managers], observerRoleIds: [] };
const can = (w, id) => w.channel.permissionsFor(w.guild.members.cache.get(id))?.has(VIEW) === true;

/** Бекендът: един тикет с истинското му състояние — записът на бота се вижда при следващия прочит. */
let db;
let clock = Date.now(); // всеки тест е в собствена минута: ботът помни 10 секунди какъв достъп е върнал сам
const calls = () => post.mock.calls.filter(([url]) => url.endsWith("/opener"));
beforeEach(() => {
  vi.clearAllMocks();
  vi.setSystemTime(clock += 60_000);
  db = { id: "t1", number: 1, serverId: ID.guild, status: "OPEN", creatorId: ID.creator, creatorRemoved: false, panelId: "p1",
    panel: { id: "p1", ...FROM } };
  get.mockImplementation(async (url) => {
    if (url.includes("by-channel")) {
      if (db.status !== "OPEN") throw Object.assign(new Error("404"), { response: { status: 404 } });
      return { data: { ...db } };
    }
    return { data: url.includes("/panel/") ? TO : { ok: true } };
  });
  post.mockImplementation(async (url, body) => {
    if (url.endsWith("/opener")) db.creatorRemoved = body.removed;
    return { data: { ok: true, teamRoleIds: [ID.managers] } };
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const slash = (w, over = {}, channel = w.channel) => ({
  guildId: ID.guild, guild: w.guild, channel, channelId: ID.ticket, client: w.client, locale: "en",
  user: { id: ID.staff, toString: () => `<@${ID.staff}>` }, member: { roles: { cache: new Map([[ID.support, {}]]) }, permissions: { has: () => false } },
  deferReply: vi.fn(), editReply: vi.fn(), ...over,
});
const person_ = (w, sub, id) => ({ options: { getSubcommand: () => sub, getUser: () => w.guild.members.cache.get(id)?.user ?? { id } } });
const remove = async (w, id = ID.creator, ch) => { const i = slash(w, person_(w, "remove", id), ch); await ticketCmd.execute(i); return i; };
const add = async (w, id = ID.creator, ch) => { const i = slash(w, person_(w, "add", id), ch); await ticketCmd.execute(i); return i; };
const move = (w) => ticketCmd.execute(slash(w, { options: { getSubcommand: () => "move", getChannel: () => w.category } }));
const escalate = (w, ch) => escalateCmd.execute(slash(w, { options: { getString: (n) => (n === "panel" ? "p2" : null) } }, ch));
/** Истинското събитие: discord.js сам прави „преди“ и „след“ от данните на Discord. */
const byHand = async (w, { parent = ID.from, overwrites }) => {
  const { old, updated } = w.client.actions.ChannelUpdate.handle({
    id: ID.ticket, type: 0, guild_id: ID.guild, name: "ticket-1", position: 0, parent_id: parent, permission_overwrites: overwrites });
  await channelUpdate.execute(old, updated);
};
const nowOf = (w) => w.channel.permissionOverwrites.cache.map((o) => ({ id: o.id, type: o.type, allow: String(o.allow.bitfield), deny: String(o.deny.bitfield) }));
/** Дадено ли му е нещо дори за миг: после ботът би го махнал, но човекът вече е видял тикета. */
const everLetIn = (w) => w.client.rest.put.mock.calls.some(([, { body }]) => body.id === ID.creator);
const thread = () => {
  const inside = new Set([ID.creator, ID.staff]);
  return { id: ID.ticket, inside, isThread: () => true, send: vi.fn(async () => ({})), setArchived: vi.fn(async () => {}), setLocked: vi.fn(async () => {}),
    messages: { fetch: vi.fn(async () => new Map()) },
    members: { add: vi.fn(async (id) => { inside.add(id); }), remove: vi.fn(async (id) => { inside.delete(id); }) } };
};

describe("М41: махнат отворил не се връща при местене", () => {
  it("/ticket remove → тикетът го помни, преди Discord да го махне", async () => {
    const w = realGuild();
    await remove(w);
    expect(calls()).toEqual([["/bot/ticket/t1/opener", { serverId: ID.guild, removed: true }]]);
    expect(can(w, ID.creator)).toBe(false);
    const deleted = w.client.rest.delete.mock.invocationCallOrder[0];
    expect(post.mock.invocationCallOrder[post.mock.calls.findIndex(([u]) => u.endsWith("/opener"))]).toBeLessThan(deleted);
  });

  it.each([["/ticket move", move], ["/escalate", escalate]])("после %s → пак е вън; добавеният остава", async (_n, go) => {
    const w = realGuild({ category: VIP });
    await remove(w);
    await go(w);
    expect([can(w, ID.creator), everLetIn(w)]).toEqual([false, false]);
    expect(can(w, ID.added)).toBe(true);
    expect(can(w, ID.staff) || w.channel.permissionsFor(w.guild.roles.cache.get(ID.managers)).has(VIEW)).toBe(true);
  });

  it("таблото казва, че е махнат → двете местения не го връщат", async () => {
    for (const go of [
      { action: "category", categoryId: ID.to, teamRoleIds: [ID.support] },
      { action: "move", currentPanel: FROM, targetPanel: TO },
    ]) {
      const w = realGuild({ ticket: [PRIVATE, TEAM], category: VIP });
      await manageTicket({ guild: w.guild, channel: w.channel, creatorId: ID.creator, creatorRemoved: true, ...go });
      expect(can(w, ID.creator), go.action).toBe(false);
    }
  });

  it("местене на ръка със синхронизиране и „Sync Now“ → не го връщат", async () => {
    const w = realGuild({ category: VIP });
    await remove(w);
    await byHand(w, { parent: ID.to, overwrites: VIP });
    expect([can(w, ID.creator), everLetIn(w)]).toEqual([false, false]);
    await move(w);
    expect(can(w, ID.creator), "и следващият /ticket move").toBe(false);
  });

  it("каналът съвпада с категорията, а личен запис има само отворилият → /ticket remove не изглежда като „Sync Now“", async () => {
    const w = realGuild({ ticket: [...VIP, person(ID.creator, TALK)] });
    for (const o of VIP) w.guild.channels.cache.get(ID.from).permissionOverwrites._add(o);
    db.panel = { id: "p1", supportRoleIds: [ID.support, ID.managers], observerRoleIds: [] };
    // Истинският ред: записът, после Discord, после събитието.
    await post("/bot/ticket/t1/opener", { removed: true });
    await byHand(w, { overwrites: VIP });
    expect(w.channel.permissionsLocked).toBe(true);
    expect([can(w, ID.creator), everLetIn(w)]).toEqual([false, false]);
  });

  it("нишка: /ticket remove, после /escalate → не е член", async () => {
    const w = realGuild(), th = thread();
    await remove(w, ID.creator, th);
    expect(db.creatorRemoved).toBe(true);
    await escalate(w, th);
    expect(th.inside.has(ID.creator)).toBe(false);
  });

  it.each([
    ["скрит", (own) => [...own, person(ID.creator, 0n, VIEW)]],
    ["скрит и заглушен", (own) => [...own, person(ID.creator, 0n, PAIR)]],
    ["махнат от правата", (own) => own],
  ])("администратор го маха на ръка в Discord (%s) → помни се и местенето не го връща", async (_n, after) => {
    const w = realGuild({ category: VIP });
    await byHand(w, { overwrites: after([PRIVATE, TEAM, person(ID.added, TALK)]) });
    expect(db.creatorRemoved).toBe(true);
    await move(w);
    expect(can(w, ID.creator)).toBe(false);
    expect(can(w, ID.added)).toBe(true);
  });

  // Местенето в категория праща ЦЕЛИЯ списък с права от паметта на бота. Току-що махнатият още може да е в нея.
  it.each([["друга категория", ID.to], ["същата категория", ID.from]])("махнат, а ботът още не е получил събитието → %s", async (_n, target) => {
    const w = realGuild({ category: VIP });
    db.creatorRemoved = true; // записът вече е в базата, личният достъп — още в паметта на бота
    await ticketCmd.execute(slash(w, { options: { getSubcommand: () => "move", getChannel: () => w.guild.channels.cache.get(target) } }));
    expect(sentOverwrites(w.patch).has(ID.creator)).toBe(false);
    expect(sentOverwrites(w.patch).get(ID.added).allow & VIEW).toBe(VIEW);
    expect([can(w, ID.creator), db.creatorRemoved]).toEqual([false, true]);
  });
  it("махнат, но заглушен служител → местенето не му връща писането", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM, person(ID.creator, 0n, bits.SendMessages)] });
    db.creatorRemoved = true;
    await ticketCmd.execute(slash(w, { options: { getSubcommand: () => "move", getChannel: () => w.guild.channels.cache.get(ID.from) } }));
    expect(sentOverwrites(w.patch).get(ID.creator)?.deny).toBe(bits.SendMessages);
  });
  it("нишка: махнат служител с роля от новия екип → /escalate добавя екипа, но не и него", async () => {
    const w = realGuild(), th = thread();
    for (const id of [ID.creator, ID.named]) w.guild.members.cache.get(id)._roles.push(ID.managers);
    await remove(w, ID.creator, th);
    await escalate(w, th);
    expect([th.inside.has(ID.creator), th.inside.has(ID.named)]).toEqual([false, true]);
  });
  it("нишка: махнат или излязъл на ръка → местенето не го връща; който е вътре, остава", async () => {
    const out = thread(), stays = thread();
    out.inside.delete(ID.creator); // Discord не казва дали е махнат, или сам е излязъл
    await escalate(realGuild(), out);
    await escalate(realGuild(), stays);
    expect([out.inside.has(ID.creator), stays.inside.has(ID.creator)]).toEqual([false, true]);
  });

  it("скрит на ръка, докато ботът не е бил свързан (само „вижда“) → местенето пак го уважава", async () => {
    const a = realGuild({ ticket: [PRIVATE, TEAM, person(ID.creator, 0n, VIEW)], category: VIP });
    await move(a);
    expect(can(a, ID.creator)).toBe(false);
    const b = realGuild({ ticket: [PRIVATE, TEAM, person(ID.creator, 0n, VIEW)] });
    await escalate(b);
    expect(can(b, ID.creator)).toBe(false);
  });
});

describe("М42: „Отвори отново“ не го връща", () => {
  it("канал: махнатият остава вън, другите скрити при затварянето се връщат", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM, person(ID.creator, 0n, PAIR), person(ID.added, 0n, PAIR)] });
    await reopenTicketChannel(w.channel, FROM, { ...db, status: "CLOSED", creatorRemoved: true });
    expect([can(w, ID.creator), can(w, ID.added)]).toEqual([false, true]);
  });
  it("канал без личен запис за него → пак не го връща", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM] });
    await reopenTicketChannel(w.channel, FROM, { ...db, status: "CLOSED", creatorRemoved: true });
    expect(can(w, ID.creator)).toBe(false);
  });
  it("нишка", async () => {
    const th = thread(); th.inside.delete(ID.creator);
    await reopenTicketChannel(th, FROM, { ...db, status: "CLOSED", creatorRemoved: true });
    expect(th.inside.has(ID.creator)).toBe(false);
  });
  /** Затваряне и отваряне отново с истинските функции; връща личния запис на отворилия след всяка стъпка. */
  const closeAndReopen = async (w, ticket) => {
    const own = () => { const o = w.channel.permissionOverwrites.cache.get(ID.creator); return o ? [String(o.allow.bitfield), String(o.deny.bitfield)] : null; };
    const panel = { ...FROM, dmOnClose: false };
    await finalizeTicketClose(w.client, { guild: w.guild, channel: w.channel, ticket: { ...ticket, status: "CLOSED" }, panel, lang: "en" });
    const closed = own();
    await reopenTicketChannel(w.channel, panel, { ...ticket, status: "CLOSED" });
    return [closed, own()];
  };
  it("махнат служител → затварянето не му слага лична забрана и след отварянето пак пише през ролята си", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM] });
    w.guild.members.cache.get(ID.creator)._roles.push(ID.support);
    expect(await closeAndReopen(w, { ...db, creatorRemoved: true })).toEqual([null, null]);
    expect(w.channel.permissionsFor(w.guild.members.cache.get(ID.creator)).has(TALK)).toBe(true);
  });
  it("махнат служител с личен достъп от друго място → затварянето не го заглушава", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM, person(ID.creator, TALK)] });
    w.guild.members.cache.get(ID.creator)._roles.push(ID.support);
    expect(await closeAndReopen(w, { ...db, creatorRemoved: true })).toEqual([[String(TALK), "0"], [String(TALK), "0"]]);
  });
  it("махнат човек извън екипа → не остава лична забрана", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM] });
    expect(await closeAndReopen(w, { ...db, creatorRemoved: true })).toEqual([null, null]);
    expect(can(w, ID.creator)).toBe(false);
  });
  it("не е махан → затварянето го скрива, отварянето го връща", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM, person(ID.creator, TALK)] });
    const [closed] = await closeAndReopen(w, db);
    expect(BigInt(closed[1]) & PAIR).toBe(PAIR);
    expect(can(w, ID.creator)).toBe(true);
  });
  it("не е махан → връща се, както досега", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM, person(ID.creator, 0n, PAIR)] });
    await reopenTicketChannel(w.channel, FROM, { ...db, status: "CLOSED" });
    expect(can(w, ID.creator)).toBe(true);
    const th = thread(); th.inside.delete(ID.creator);
    await reopenTicketChannel(th, FROM, { ...db, status: "CLOSED" });
    expect(th.inside.has(ID.creator)).toBe(true);
  });
});

describe("М43: връща го само човек", () => {
  it("/ticket add → пак е вътре и местенето отново го пази", async () => {
    const w = realGuild({ category: VIP });
    await remove(w);
    await add(w);
    expect(db.creatorRemoved).toBe(false);
    expect(can(w, ID.creator)).toBe(true);
    await byHand(w, { parent: ID.to, overwrites: VIP });
    expect(can(w, ID.creator)).toBe(true);
  });
  it("даден на ръка личен достъп → също", async () => {
    const w = realGuild({ category: VIP });
    await remove(w);
    await byHand(w, { overwrites: [...nowOf(w), person(ID.creator, TALK)] });
    expect(db.creatorRemoved).toBe(false);
  });
  it("нишка: /ticket add", async () => {
    db.creatorRemoved = true;
    const w = realGuild(), th = thread(); th.inside.delete(ID.creator);
    await add(w, ID.creator, th);
    expect([db.creatorRemoved, th.inside.has(ID.creator)]).toEqual([false, true]);
  });
  it("новата категория му дава достъп поименно → ботът пак не го пуска", async () => {
    const w = realGuild({ category: [...VIP, person(ID.creator, TALK)] });
    await remove(w);
    await move(w);
    expect(can(w, ID.creator)).toBe(false);
    expect(sentOverwrites(w.patch).get(ID.creator)?.allow ?? 0n).toBe(0n);
  });
});

describe("М44: редът и отказите", () => {
  it("бекендът не записа → никой не се маха и човекът научава", async () => {
    post.mockRejectedValue(new Error("ECONNREFUSED"));
    const w = realGuild();
    const i = await remove(w);
    expect(can(w, ID.creator)).toBe(true);
    expect(w.client.rest.delete).not.toHaveBeenCalled();
    expect(i.editReply).toHaveBeenCalledTimes(1);
    expect(w.channel.send).not.toHaveBeenCalled();
  });
  it("Discord отказва махането → записът се връща и местенето го пази", async () => {
    const w = realGuild({ category: VIP });
    w.client.rest.delete = vi.fn(async () => { throw apiError(50013); });
    await remove(w);
    expect(calls().map(([, b]) => b.removed)).toEqual([true, false]);
    expect(db.creatorRemoved).toBe(false);
  });
  // Махнат преди 3.24.2 или изтрит на ръка: Discord отговаря „няма такъв запис“ (10009), а в нишка — „няма такъв член“.
  it("вече няма личен достъп → решението пак се записва и местенето не го връща", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM], category: VIP });
    w.client.rest.delete = vi.fn(async () => { throw apiError(10009); });
    const i = await remove(w);
    expect(db.creatorRemoved).toBe(true);
    expect(i.editReply.mock.calls.at(-1)[0]).toContain(ID.creator);
    await move(w);
    expect(can(w, ID.creator)).toBe(false);

    db.creatorRemoved = false;
    const th = thread(); th.members.remove = vi.fn(async () => { throw apiError(10007); });
    await remove(realGuild(), ID.creator, th);
    expect(db.creatorRemoved).toBe(true);
  });
  it("същото от таблото; за друг човек без личен достъп отказът остава отказ", async () => {
    const run = (opener) => {
      const w = realGuild({ ticket: [PRIVATE, TEAM] });
      w.client.rest.delete = vi.fn(async () => { throw apiError(10009); });
      return manageTicket({ guild: w.guild, channel: w.channel, action: "remove", userId: opener ? ID.creator : ID.staff, opener });
    };
    await expect(run(true)).resolves.toMatchObject({ ok: true });
    await expect(run(false)).rejects.toMatchObject({ code: 10009 });
    const w = realGuild({ ticket: [PRIVATE, TEAM] });
    w.client.rest.delete = vi.fn(async () => { throw apiError(10009); });
    await remove(w, ID.staff);
    expect(w.channel.send).not.toHaveBeenCalled();
  });
  it("напуснал сървъра отворил без личен достъп → таблото пак го записва", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM] });
    w.guild.members.cache.delete(ID.creator);
    w.client.rest.get = vi.fn(async () => { throw apiError(10007); });
    await expect(manageTicket({ guild: w.guild, channel: w.channel, action: "remove", userId: ID.creator, opener: true })).resolves.toMatchObject({ ok: true });
  });
  it("отказано повторно действие не връща чуждо по-ново решение", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM] });
    // „Добави“ не променя записа (не е махан); докато Discord отказва, друг служител маха отворилия.
    w.client.rest.put = vi.fn(async () => { db.creatorRemoved = true; throw apiError(50013); });
    await add(w);
    expect(db.creatorRemoved).toBe(true);
  });
  it("Discord отказва добавянето на човек, който не е махан → остава немахнат", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM] });
    w.client.rest.put = vi.fn(async () => { throw apiError(50013); });
    await add(w);
    expect(db.creatorRemoved).toBe(false);
  });
  it("Discord отказва добавянето → пак се води махнат", async () => {
    db.creatorRemoved = true;
    const w = realGuild({ ticket: [PRIVATE, TEAM] });
    w.client.rest.put = vi.fn(async () => { throw apiError(50013); });
    await add(w);
    expect(db.creatorRemoved).toBe(true);
  });
  it("на ръка: чужд сървър, затворен тикет или недостъпен бекенд → нищо не се записва и не хвърля", async () => {
    const gone = [PRIVATE, TEAM];
    db.serverId = "999999999999999999";
    await byHand(realGuild(), { overwrites: gone });
    db.serverId = ID.guild; db.status = "CLOSED";
    await byHand(realGuild(), { overwrites: gone });
    db.status = "OPEN"; get.mockRejectedValue(new Error("ECONNREFUSED"));
    await expect(byHand(realGuild(), { overwrites: gone })).resolves.toBeUndefined();
    expect(calls()).toEqual([]);
  });
});

describe("М45: махнат, докато каналът се мести", () => {
  /** Тикетът е прочетен преди махането; записът идва, преди местенето да е свършило. */
  const removedDuring = (n) => {
    let reads = 0;
    const answer = get.getMockImplementation();
    get.mockImplementation(async (url) => {
      if (url.includes("by-channel") && reads++ >= n) db.creatorRemoved = true;
      return answer(url);
    });
  };
  it("друга категория", async () => {
    const w = realGuild({ category: VIP });
    removedDuring(1);
    await move(w);
    expect(can(w, ID.creator)).toBe(false);
    expect(can(w, ID.added)).toBe(true);
  });
  it("друг панел", async () => {
    const w = realGuild({ ticket: [PRIVATE, TEAM, person(ID.added, TALK)] });
    removedDuring(1);
    await escalate(w);
    expect(can(w, ID.creator)).toBe(false);
    expect(can(w, ID.added)).toBe(true);
  });
});

describe("М45: собственото връщане на бота не е решение на човек", () => {
  // Ботът връща достъпа, а Discord му праща събитие за същата промяна. Докато се е мести, екипът е махнал отворилия:
  // събитието не бива да изтрие това решение, преди ботът да е проверил.
  const withEvent = (w, method) => {
    const real = w.client.rest[method];
    w.client.rest[method] = vi.fn(async (...a) => {
      const before = nowOf(w);
      const answer = await real(...a);
      const after = method === "patch" ? answer.permission_overwrites : nowOf(w);
      // Връщаме „преди“, за да види discord.js истинската разлика, както при събитие от Gateway.
      w.channel.permissionOverwrites.cache.clear();
      for (const o of before) w.channel.permissionOverwrites._add(o);
      await byHand(w, { overwrites: after });
      return answer;
    });
  };
  const GONE = [PRIVATE, TEAM, person(ID.added, TALK)];
  const removedMeanwhile = (w, method) => {
    withEvent(w, method);
    const real = w.client.rest[method];
    w.client.rest[method] = vi.fn(async (...a) => { db.creatorRemoved = true; return real(...a); });
  };
  it("/escalate", async () => {
    const w = realGuild({ ticket: GONE });
    removedMeanwhile(w, "put");
    await escalate(w);
    expect(db.creatorRemoved).toBe(true);
    expect(can(w, ID.creator)).toBe(false);
  });
  it("/ticket move към същата категория, когато отворилият е имал достъп", async () => {
    const w = realGuild({ ticket: [...GONE, person(ID.creator, TALK)] });
    withEvent(w, "patch");
    const real = w.client.rest.patch;
    // Махането стига до Discord пред местенето, а то носи стария му достъп.
    w.client.rest.patch = vi.fn(async (...a) => { db.creatorRemoved = true; w.channel.permissionOverwrites.cache.delete(ID.creator); return real(...a); });
    await ticketCmd.execute(slash(w, { options: { getSubcommand: () => "move", getChannel: () => w.guild.channels.cache.get(ID.from) } }));
    expect(db.creatorRemoved).toBe(true);
    expect(can(w, ID.creator)).toBe(false);
  });
  it("/ticket move към същата категория", async () => {
    const w = realGuild({ ticket: GONE, category: VIP });
    removedMeanwhile(w, "patch");
    await ticketCmd.execute(slash(w, { options: { getSubcommand: () => "move", getChannel: () => w.guild.channels.cache.get(ID.from) } }));
    expect(db.creatorRemoved).toBe(true);
    expect(can(w, ID.creator)).toBe(false);
  });
  it("достъп, даден на ръка след това, пак се помни", async () => {
    const w = realGuild({ ticket: GONE });
    await escalate(w);
    await remove(w);
    expect(db.creatorRemoved).toBe(true);
    vi.setSystemTime(Date.now() + 11_000);
    await byHand(w, { overwrites: [...nowOf(w), person(ID.creator, TALK)] });
    expect(db.creatorRemoved).toBe(false);
  });
});

describe("М46: другите хора", () => {
  it("махнат или добавен друг човек → за отворилия нищо не се записва", async () => {
    const w = realGuild({ category: VIP });
    await remove(w, ID.added);
    await add(w, ID.named);
    await byHand(w, { overwrites: nowOf(w).filter((o) => o.id !== ID.named) });
    expect(calls()).toEqual([]);
    await move(w);
    expect(can(w, ID.creator)).toBe(true);
  });
});
