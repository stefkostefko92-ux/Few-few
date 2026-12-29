// bot/src/__tests__/priorityCategory.test.js
// Приоритетът мести тикета (docs/TICKET_MOVE_PRIORITY_SPEC.md, П11–П18). Заявка на собственика, 29.12.2026:
// „move automatically the ticket in certain category and auto sync the permissions for that ticket keeping the
// person that opened it in until the user is removed manually“. С истинските класове на discord.js.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { realGuild, sentOverwrites, allows, role, apiError, bits, ID, VIEW } from "./helpers/realGuild.js";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn(), patchApi = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: (...a) => patchApi(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { createTicketFromPanel } = await import("../events/interactionCreate.js");
const ticketCmd = (await import("../commands/ticket.js")).default;
const { t } = await import("../i18n/index.js");

const TALK = bits.ViewChannel | bits.SendMessages | bits.ReadMessageHistory;
const VIP = [role(ID.guild, 0n, VIEW), role(ID.managers, TALK | bits.ManageMessages)];
const GONE = "700000000000000099";
const FORM = { supportRoleIds: [ID.support], observerRoleIds: [ID.observer], priorityCategoryUrgentId: ID.to, priorityPingUrgentRoleIds: [ID.member] };
const refused = (status, code) => Object.assign(new Error(String(status)), { response: { status, data: { code } } });

/** Бекендът: един отворен тикет и какво отговаря той на бота. */
let db, answers;
beforeEach(() => {
  vi.clearAllMocks();
  answers = { check: null, moved: { teamRoleIds: [ID.managers] } };
  db = { id: "t1", number: 7, serverId: ID.guild, status: "OPEN", creatorId: ID.creator, creatorRemoved: false, priority: "NORMAL",
    panelId: "p1", formId: "f1", movedCategoryId: null, assigneeId: null, panel: { id: "p1", ...FORM } };
  get.mockImplementation(async (url) => {
    if (url.includes("/by-channel/")) return { data: { ...db } };
    if (url.endsWith("/move-check") && answers.check) throw answers.check;
    return { data: url.endsWith("/precheck") ? { allowed: true } : {} };
  });
  post.mockImplementation(async (url) => {
    if (url === "/bot/ticket/create") { const { panel: _p, ...row } = db; return { data: row }; }
    if (url.endsWith("/moved")) { if (answers.moved instanceof Error) throw answers.moved; return { data: answers.moved }; }
    return { data: {} };
  });
  patchApi.mockImplementation(async (_u, { priority }) => {
    const changed = db.priority !== priority;
    db.priority = priority;
    return { data: { priority, changed } };
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const moves = (w) => w.patch.mock.calls.filter(([, { body }]) => body.parent_id);
const recorded = () => post.mock.calls.filter(([u]) => u.endsWith("/moved")).map(([, body]) => body);
const sees = (w, id) => w.channel.permissionsFor(w.guild.members.cache.get(id)).has(VIEW);
const texts = (channel) => channel.send.mock.calls.map(([m]) => JSON.stringify(m));
const lastReply = (i) => { const [r] = i.editReply.mock.calls.at(-1); return typeof r === "string" ? r : r.content; };

// ─── Нов тикет ───────────────────────────────────────────────────────────────

async function open(w, { panel = {}, priority = "URGENT", thread = false, assigneeId = null } = {}) {
  db = { ...db, priority, assigneeId, status: assigneeId ? "CLAIMED" : "OPEN" };
  const text = w.guild.channels.cache.get(ID.text);
  text.send = vi.fn(async () => ({}));
  w.guild.channels.create = vi.fn(async () => w.channel);
  const nishka = { id: "888888888888888881", name: "нишка", client: w.client, isThread: () => true, members: { add: vi.fn(async () => {}) },
    setName: vi.fn(async () => {}), send: vi.fn(async () => ({})), delete: vi.fn(async () => {}) };
  const member = w.guild.members.cache.get(ID.creator);
  const i = { client: w.client, guild: w.guild, guildId: ID.guild, user: member.user, member, locale: "en-US", editReply: vi.fn(async () => {}),
    channel: { threads: { create: vi.fn(async () => nishka) } } };
  const r = await createTicketFromPanel(i, { id: "p1", formId: "f1", name: "Помощ", categoryOpenId: ID.from, logChannelId: ID.text, pingMode: "SUPPORT",
    ...(thread && { buttonStyle: "THREAD" }), ...FORM, ...panel }, null);
  return { r, i, log: text, nishka };
}

describe("П11 — нов тикет с приоритет, който има категория", () => {
  it("мести се преди първото съобщение; ролите са от категорията, отворилият вижда и пише", async () => {
    const w = realGuild({ category: VIP });
    const { r } = await open(w);
    expect(r.ok).toBe(true);
    expect(moves(w)).toHaveLength(1);
    expect(w.channel.parentId).toBe(ID.to);
    const sent = sentOverwrites(w.patch);
    expect(allows(sent.get(ID.managers), TALK)).toBe(true);
    expect(sent.has(ID.support)).toBe(false);
    expect(w.channel.permissionsFor(w.guild.members.cache.get(ID.creator)).has(TALK)).toBe(true);
    const movedAt = w.patch.mock.invocationCallOrder[w.patch.mock.calls.findIndex(([, { body }]) => body.parent_id)];
    expect(movedAt).toBeLessThan(w.channel.send.mock.invocationCallOrder[0]);
  });
  it("приветствието тагва новия екип и ролята на приоритета, не ролите, които вече не виждат канала", async () => {
    const w = realGuild({ category: VIP });
    await open(w);
    expect(w.channel.send.mock.calls[0][0].allowedMentions).toEqual({ roles: [ID.managers, ID.member] });
  });
  it("в канала няма обява „преместен“ — никой не го е виждал другаде", async () => {
    const w = realGuild({ category: VIP });
    await open(w);
    expect(texts(w.channel).join()).not.toContain(t("tkt.movedTitle", "en"));
  });
  it("П17: записът казва, че причината е приоритетът, без човек; и какъв беше тикетът", async () => {
    const w = realGuild({ category: VIP });
    await open(w);
    expect(recorded()).toEqual([expect.objectContaining({
      serverId: ID.guild, categoryId: ID.to, fromCategoryId: ID.from, roleIds: [ID.managers], modRoleIds: [ID.managers],
      actorId: null, cause: "priority", before: { panelId: "p1", formId: "f1", movedCategoryId: null },
    })]);
  });
  it("П16: приоритет без категория → тикетът остава в категорията на формата", async () => {
    const w = realGuild({ category: VIP });
    await open(w, { priority: "HIGH" });
    expect(moves(w)).toHaveLength(0);
    expect(recorded()).toEqual([]);
    expect(w.channel.send.mock.calls[0][0].allowedMentions).toEqual({ roles: [ID.support] });
  });
  it("П16: нишка → не се мести и няма бележка", async () => {
    const w = realGuild({ category: VIP });
    const { r, log, nishka } = await open(w, { thread: true });
    expect(r.ok).toBe(true);
    expect(moves(w)).toHaveLength(0);
    expect(texts(log).concat(texts(nishka)).join()).not.toContain(t("tkt.prioNotMoved", "en"));
  });
});

describe("П12 — местенето при отваряне не мине", () => {
  const cases = [
    ["изтрита категория", {}, { priorityCategoryUrgentId: GONE }, () => t("tkt.moveBadCategory", "en")],
    ["Discord отказва", { deny: true }, {}, () => t("tkt.moveMissingPerms", "en", { category: "VIP" })],
    ["пълна категория", { full: true }, {}, () => t("tkt.err.maxChannels", "en")],
    ["бекендът отказва преди Discord", { check: refused(403, "PREMIUM_REQUIRED") }, {}, () => null],
  ];
  it.each(cases)("%s → тикетът се отваря нормално, причината е в лог канала", async (_n, { deny, check, full }, panel, reason) => {
    const w = realGuild({ category: VIP });
    if (full) for (let n = 0; n < 50; n++) w.guild.channels.cache.set(`f${n}`, { id: `f${n}`, parentId: ID.to });
    if (check) answers.check = check;
    if (deny) {
      const ok = w.patch.getMockImplementation();
      w.patch.mockImplementation(async (r, o) => { if (o.body.parent_id) throw apiError(50001); return ok(r, o); });
    }
    const { r, log } = await open(w, { panel });
    expect(r.ok).toBe(true);
    expect(w.channel.parentId).toBe(ID.from);
    expect(w.channel.send.mock.calls[0][0].allowedMentions).toEqual({ roles: [ID.support, ID.member] });
    const note = log.send.mock.calls.map(([m]) => m.embeds?.[0]?.description ?? "").join("\n");
    expect(note).toContain(t("tkt.prioNotMoved", "en"));
    if (reason()) expect(note).toContain(reason());
    expect(texts(w.channel).join()).not.toContain(t("tkt.prioNotMoved", "en"));
  });
  it("без лог канал → причината е в самия тикет, без таг", async () => {
    const w = realGuild({ category: VIP });
    await open(w, { panel: { priorityCategoryUrgentId: GONE, logChannelId: null } });
    const note = w.channel.send.mock.calls.map(([m]) => m).find((m) => JSON.stringify(m).includes(t("tkt.prioNotMoved", "en")));
    expect(note.allowedMentions).toEqual({ parse: [] });
  });
  it("ролите виждат тикета, но не могат да го управляват → бележката ги изброява", async () => {
    const w = realGuild({ category: [VIP[0], role(ID.managers, TALK)] });
    answers.moved = { teamRoleIds: [] };
    const { log } = await open(w);
    const note = log.send.mock.calls.map(([m]) => m.embeds?.[0]?.description ?? "").join("\n");
    expect(note).toContain(t("tkt.moveViewers", "en", { roles: `<@&${ID.managers}>` }));
    expect(note).toContain(t("tkt.moveNoTeam", "en"));
  });
  it("преместен, но незаписан → това също се казва", async () => {
    const w = realGuild({ category: VIP });
    answers.moved = refused(500);
    const { r, log } = await open(w);
    expect(r.ok).toBe(true);
    expect(w.channel.parentId).toBe(ID.to);
    expect(texts(log).join()).toContain("wasn't saved");
  });
});

describe("П18 — автоматично разпределен човек", () => {
  it("освобождаването не мине → тикетът пак се отваря, без обява „освободен“", async () => {
    const w = realGuild({ category: VIP });
    const ok = post.getMockImplementation();
    post.mockImplementation(async (url, body) => { if (url.endsWith("/unclaim")) throw refused(500); return ok(url, body); });
    const { r } = await open(w, { assigneeId: ID.staff });
    expect(r.ok).toBe(true);
    expect(texts(w.channel).join()).not.toContain(t("tkt.unclaimedTitle", "en"));
  });
  const released = () => post.mock.calls.some(([u]) => u === "/bot/ticket/t1/unclaim");
  it("не вижда новата категория → тикетът се освобождава", async () => {
    const w = realGuild({ category: VIP });
    await open(w, { assigneeId: ID.staff });
    expect(sees(w, ID.staff)).toBe(false);
    expect(released()).toBe(true);
  });
  it("вижда я → остава негов; без местене — също", async () => {
    const w = realGuild({ category: [...VIP, role(ID.support, TALK)] });
    await open(w, { assigneeId: ID.staff });
    expect(released()).toBe(false);
    const still = realGuild({ category: VIP });
    await open(still, { assigneeId: ID.staff, priority: "LOW" });
    expect(released()).toBe(false);
  });
  it.each([
    ["Discord не отговаря → не е „няма достъп“, остава негов", apiError(0), false],
    ["напуснал е сървъра → освобождава се", apiError(10007), true],
  ])("%s", async (_n, error, expected) => {
    const w = realGuild({ category: VIP });
    w.guild.members.cache.delete(ID.staff);
    w.guild.members.fetch = vi.fn(async (id) => { if (id === ID.staff) throw error; return w.guild.members.cache.get(id); });
    await open(w, { assigneeId: ID.staff });
    expect(released()).toBe(expected);
  });
});

// ─── /ticket priority ────────────────────────────────────────────────────────

async function setPriority(w, level, channel = w.channel) {
  const member = w.guild.members.cache.get(ID.staff);
  const i = { client: w.client, guild: w.guild, guildId: ID.guild, channel, channelId: ID.ticket, member, user: member.user, locale: "en-US",
    options: { getSubcommand: () => "priority", getString: () => level }, deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}) };
  await ticketCmd.execute(i);
  return i;
}

describe("П13 — /ticket priority", () => {
  it("реална смяна → мести с правата от категорията и чак тогава тагва", async () => {
    const w = realGuild({ category: VIP });
    const i = await setPriority(w, "URGENT");
    expect(w.channel.parentId).toBe(ID.to);
    expect(sees(w, ID.creator)).toBe(true);
    expect(sees(w, ID.added)).toBe(true);
    expect(sees(w, ID.staff)).toBe(false);
    expect(recorded()).toEqual([expect.objectContaining({ actorId: ID.staff, cause: "priority" })]);
    const ping = w.channel.send.mock.calls.findIndex(([m]) => m.allowedMentions?.roles);
    expect(w.channel.send.mock.calls[ping][0].allowedMentions).toEqual({ roles: [ID.member] });
    expect(w.patch.mock.invocationCallOrder[0]).toBeLessThan(w.channel.send.mock.invocationCallOrder[ping]);
    expect(texts(w.channel).join()).toContain(t("tkt.movedTitle", "en"));
    expect(lastReply(i)).toContain(t("ticket.priorityUpdated", "en", { priority: "URGENT" }));
    expect(lastReply(i)).toContain(t("tkt.moveOk", "en", { category: "VIP" }));
    expect(lastReply(i)).toContain(`<@&${ID.managers}>`);
  });
  it("същият приоритет → не мести", async () => {
    const w = realGuild({ category: VIP });
    db.priority = "URGENT";
    await setPriority(w, "URGENT");
    expect(moves(w)).toHaveLength(0);
  });
  it("П16: приоритет без категория → остава, където е, без думи за местене", async () => {
    const w = realGuild({ category: VIP });
    const i = await setPriority(w, "LOW");
    expect(moves(w)).toHaveLength(0);
    expect(lastReply(i)).toBe(t("ticket.priorityUpdated", "en", { priority: "LOW" }));
  });
  it("П16: нишка → приоритетът се сменя, местене няма", async () => {
    const w = realGuild({ category: VIP });
    const thread = { id: ID.ticket, isThread: () => true, send: vi.fn(async () => ({})), client: w.client };
    const i = await setPriority(w, "URGENT", thread);
    expect(moves(w)).toHaveLength(0);
    expect(lastReply(i)).toBe(t("ticket.priorityUpdated", "en", { priority: "URGENT" }));
  });
  it("Discord отказва → приоритетът е сменен и обявен, а отговорът казва защо тикетът е на старото място", async () => {
    const w = realGuild({ category: VIP });
    w.patch.mockRejectedValue(apiError(50001));
    const i = await setPriority(w, "URGENT");
    expect(db.priority).toBe("URGENT");
    expect(w.channel.parentId).toBe(ID.from);
    expect(w.channel.send.mock.calls.some(([m]) => m.allowedMentions?.roles)).toBe(true);
    for (const line of [t("ticket.priorityUpdated", "en", { priority: "URGENT" }), t("tkt.prioNotMoved", "en"), t("tkt.moveMissingPerms", "en", { category: "VIP" })]) {
      expect(lastReply(i)).toContain(line);
    }
  });
  it("затворен, докато се мести → отговорът го казва, без обява и таг в затворения тикет", async () => {
    const w = realGuild({ category: VIP });
    answers.moved = refused(409, "TICKET_NOT_OPEN");
    const i = await setPriority(w, "URGENT");
    expect(w.channel.send.mock.calls.some(([m]) => m.allowedMentions?.roles)).toBe(false);
    expect(lastReply(i)).toContain(t("tkt.moveClosed", "en"));
  });
  it("П15: махнат от екипа отворил не се връща; немахнат без личен достъп си го получава", async () => {
    const w = realGuild({ category: VIP });
    db.creatorRemoved = true;
    w.channel.permissionOverwrites.cache.delete(ID.creator);
    await setPriority(w, "URGENT");
    expect(w.channel.parentId).toBe(ID.to);
    expect(sees(w, ID.creator)).toBe(false);

    const x = realGuild({ category: VIP });
    db = { ...db, creatorRemoved: false, priority: "NORMAL" };
    x.channel.permissionOverwrites.cache.delete(ID.creator);
    await setPriority(x, "URGENT");
    expect(sees(x, ID.creator)).toBe(true);
  });
});
