// bot/src/__tests__/ticketMoveReview.test.js
// Находките от ревюто на 3.24.0 (docs/TICKET_MOVE_PRIORITY_SPEC.md, М16–М19, М28–М32): какво става с тикета
// СЛЕД местенето — затваряне, отваряне, второ местене, връщане в панела — с истинските класове на discord.js.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { realGuild, sentOverwrites, allows, denies, role, person, apiError, bits, ID, VIEW, INVITE } from "./helpers/realGuild.js";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn(), patchApi = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: (...a) => patchApi(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { moveTicketToCategory } = await import("../utils/ticketCategory.js");
const { manageTicket } = await import("../utils/ticketManage.js");
const { finalizeTicketClose, moveTicketToPanel, reopenTicketChannel } = await import("../utils/ticketLifecycle.js");
const { setMainClient } = await import("../services/guildScope.js");
const ticketCmd = (await import("../commands/ticket.js")).default;
const escalateCmd = (await import("../commands/escalate.js")).default;
const { t } = await import("../i18n/index.js");

const TALK = bits.ViewChannel | bits.SendMessages | bits.ReadMessageHistory;
const PRIVATE = role(ID.guild, 0n, VIEW);
const MANAGERS = role(ID.managers, TALK | bits.ManageMessages);
const MAIN_BOT = "900000000000000009";
const move = (w, to = w.category, teamRoleIds = [ID.support, ID.observer]) => moveTicketToCategory(w.channel, to, { guild: w.guild, teamRoleIds });
const sees = (w, id) => w.channel.permissionsFor(w.guild.members.cache.get(id)).has(VIEW);
const ticket = { id: "t1", number: 1, serverId: ID.guild, creatorId: ID.creator };
const panel = { supportRoleIds: [ID.managers], observerRoleIds: [] };
const close = (w, client = w.client) => finalizeTicketClose(client, { guild: w.guild, channel: w.channel, ticket, panel, lang: "en" });

beforeEach(() => { vi.clearAllMocks(); get.mockResolvedValue({ data: {} }); post.mockResolvedValue({ data: {} }); });
afterEach(() => setMainClient(null));

describe("М16 — местене, затваряне, „Отвори отново“", () => {
  it.each([
    ["само прикачване", bits.AttachFiles],
    ["само писане", bits.SendMessages],
    ["вижда и пише", VIEW | bits.SendMessages],
    ["само вижда", VIEW],
  ])("забрана за човек в категорията (%s) не му отваря тикета", async (_n, deny) => {
    const w = realGuild({ category: [PRIVATE, MANAGERS, person(ID.named, 0n, deny)] });
    await move(w);
    expect(sees(w, ID.named)).toBe(false);
    await close(w);
    expect(sees(w, ID.named)).toBe(false);
    await reopenTicketChannel(w.channel, panel, { ...ticket, movedCategoryId: ID.to });
    expect(sees(w, ID.named)).toBe(false);
  });

  it("отворилият и добавеният: затворен — не виждат, отворен — виждат и пишат", async () => {
    const w = realGuild({ category: [PRIVATE, MANAGERS] });
    await move(w);
    await close(w);
    for (const id of [ID.creator, ID.added]) expect(sees(w, id), id).toBe(false);
    await reopenTicketChannel(w.channel, panel, { ...ticket, movedCategoryId: ID.to });
    for (const id of [ID.creator, ID.added]) expect(w.channel.permissionsFor(w.guild.members.cache.get(id)).has(TALK), id).toBe(true);
  });
});

describe("М17 — забраните за хора идват от категорията и си отиват с нея", () => {
  it("второ местене → забраната от предишната категория отпада", async () => {
    const w = realGuild({ category: [PRIVATE, MANAGERS, person(ID.named, 0n, VIEW | bits.SendMessages)] });
    await move(w);
    expect(denies(sentOverwrites(w.patch).get(ID.named), VIEW)).toBe(true);
    await move(w, w.guild.channels.cache.get(ID.from));
    expect(sentOverwrites(w.patch).has(ID.named)).toBe(false);
  });
  it("/escalate от преместен тикет → забраната на категорията отпада, скритият на ръка остава", async () => {
    const w = realGuild({ category: [PRIVATE, MANAGERS, person(ID.named, 0n, VIEW)] });
    await move(w);
    w.channel.permissionOverwrites._add(person(ID.staff, 0n, VIEW));
    await moveTicketToPanel(w.channel, w.guild, { supportRoleIds: [ID.managers], categorySynced: true }, { supportRoleIds: [ID.support], categoryOpenId: ID.from });
    expect(w.channel.parentId).toBe(ID.from);
    expect(w.channel.permissionOverwrites.cache.has(ID.named)).toBe(false);
    expect(w.channel.permissionOverwrites.cache.get(ID.staff).deny.has(VIEW)).toBe(true);
  });
  it("човек, скрит на ръка в самия тикет, остава скрит", async () => {
    const w = realGuild({ category: [PRIVATE, MANAGERS] });
    w.channel.permissionOverwrites._add(person(ID.named, 0n, VIEW));
    await move(w);
    expect(denies(sentOverwrites(w.patch).get(ID.named), VIEW)).toBe(true);
  });
});

describe("М18 — два наши бота в сървъра (White-label)", () => {
  const withMain = () => {
    const w = realGuild({ category: [PRIVATE, MANAGERS] });
    setMainClient({ user: { id: MAIN_BOT } });
    w.guild.members._add({ user: { id: MAIN_BOT, username: "main", discriminator: "0", bot: true }, roles: [], joined_at: "2026-01-01T00:00:00.000Z" });
    w.channel.permissionOverwrites._add(person(MAIN_BOT, TALK));
    return w;
  };
  it("затварянето през единия не скрива тикета от другия", async () => {
    const w = withMain();
    await close(w);
    expect(sees(w, MAIN_BOT)).toBe(true);
  });
  it("скрит, докато не е бил свързан → „Отвори отново“ му връща достъпа", async () => {
    const w = withMain();
    setMainClient(null);
    await close(w);
    expect(sees(w, MAIN_BOT)).toBe(false);
    setMainClient({ user: { id: MAIN_BOT } });
    await reopenTicketChannel(w.channel, panel, ticket);
    expect(sees(w, MAIN_BOT)).toBe(true);
  });
  it("другият бот също не се маха: командата и таблото", async () => {
    const w = withMain();
    get.mockImplementation(async (u) => ({ data: u.includes("/by-channel/") ? { ...ticket, panel: { supportRoleIds: [ID.support] } } : {} }));
    const i = slash(w, { getSubcommand: () => "remove", getUser: () => ({ id: MAIN_BOT }) });
    await ticketCmd.execute(i);
    expect(lastReply(i)).toBe(t("tkt.cantRemoveBot", "en"));
    expect(await manageTicket({ guild: w.guild, channel: w.channel, action: "remove", userId: MAIN_BOT })).toMatchObject({ ok: false });
    expect(sees(w, MAIN_BOT)).toBe(true);
  });
});

describe("М19 — „Manage Permissions“ в категорията", () => {
  const F = bits.ManageRoles;
  const refuseManageRoles = (w) => {
    const ok = w.patch.getMockImplementation();
    w.patch.mockImplementation(async (r, o) => {
      if (o.body.permission_overwrites.some((x) => (BigInt(x.allow) | BigInt(x.deny)) & F)) throw apiError(50013);
      return ok(r, o);
    });
  };
  it("Discord го отказва на бот без Administrator → тикетът се мести без него и това се казва", async () => {
    const w = realGuild({ category: [PRIVATE, role(ID.managers, TALK | F)] });
    refuseManageRoles(w);
    const r = await move(w);
    expect(r).toMatchObject({ ok: true, roleIds: [ID.managers] });
    expect(r.warnings).toContain("partial");
    expect(allows(sentOverwrites(w.patch).get(ID.managers), TALK)).toBe(true);
  });
  it("бот с Administrator → няма какво да се махне, отказът излиза", async () => {
    const w = realGuild({ botPerms: INVITE | bits.Administrator, category: [PRIVATE, role(ID.managers, TALK | F)] });
    w.patch.mockRejectedValue(apiError(50013));
    await expect(move(w)).rejects.toMatchObject({ code: 50013 });
    expect(w.patch).toHaveBeenCalledTimes(1);
  });
});

function slash(w, options) {
  const member = w.guild.members.cache.get(ID.staff);
  return {
    client: w.client, guild: w.guild, guildId: ID.guild, channel: w.channel, channelId: ID.ticket, member, user: member.user,
    locale: "en-US", options, deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}),
  };
}
const lastReply = (i) => { const [r] = i.editReply.mock.calls.at(-1); return typeof r === "string" ? r : r.content; };
const HOME = { supportRoleIds: [ID.support], observerRoleIds: [ID.observer] };
const MOVED = {
  ...ticket, panelId: "p1", formId: "f1", movedCategoryId: ID.to,
  panel: { id: "p1", name: "Помощ", categoryOpenId: ID.from, supportRoleIds: [ID.support], observerRoleIds: [], categorySynced: true, homeTeam: HOME },
};
const backend = (tk, extra = {}) => get.mockImplementation(async (u) => ({ data: u.includes("/by-channel/") ? tk : extra[u] ?? {} }));
const moveOptions = (w) => ({ getSubcommand: () => "move", getChannel: () => w.category });

describe("М28 — /ticket move: какво се записва и какво чете човекът", () => {
  it("към записа върви и какъв беше тикетът ПРЕДИ местенето", async () => {
    const w = realGuild({ category: [PRIVATE, MANAGERS] });
    backend({ ...ticket, panelId: "p1", formId: null, movedCategoryId: null, panel: { supportRoleIds: [ID.support] } });
    await ticketCmd.execute(slash(w, moveOptions(w)));
    expect(post.mock.calls.find(([u]) => u.endsWith("/moved"))[1].before).toEqual({ panelId: "p1", formId: null, movedCategoryId: null });
  });
  it("затворен, докато се мести → „отвори го и го премести пак“, не „премести пак“", async () => {
    const w = realGuild({ category: [PRIVATE, MANAGERS] });
    backend({ ...ticket, panelId: "p1", panel: { supportRoleIds: [ID.support] } });
    post.mockRejectedValue(Object.assign(new Error("409"), { response: { status: 409, data: { code: "TICKET_NOT_OPEN" } } }));
    const i = slash(w, moveOptions(w));
    await ticketCmd.execute(i);
    expect(lastReply(i)).toContain(t("tkt.moveClosed", "en"));
    expect(lastReply(i)).not.toContain(t("tkt.moveNotSaved", "en"));
  });
  it("250 роли с достъп → отговорът се побира в едно съобщение", async () => {
    const w = realGuild({ category: [PRIVATE, MANAGERS] });
    backend({ ...ticket, panelId: "p1", panel: { supportRoleIds: [ID.support] } });
    post.mockResolvedValue({ data: { teamRoleIds: Array.from({ length: 250 }, (_, n) => String(600000000000000000n + BigInt(n))) } });
    const i = slash(w, moveOptions(w));
    await ticketCmd.execute(i);
    expect(lastReply(i).length).toBeLessThanOrEqual(2000);
    expect(lastReply(i)).toContain("+230");
  });
  it("наблюдател на формата, който категорията допуска, остава и след второ местене", async () => {
    const w = realGuild({ category: [] });
    backend(MOVED);
    await ticketCmd.execute(slash(w, moveOptions(w)));
    expect(allows(sentOverwrites(w.patch).get(ID.observer), VIEW)).toBe(true);
  });
});

describe("М29 — преместен тикет се връща в собствения си панел", () => {
  const options = { getString: (k) => (k === "panel" ? "p1" : null) };
  const own = { "/bot/panel/p1": { id: "p1", name: "Помощ", supportRoleIds: [ID.member], categoryOpenId: ID.text } };
  it("/escalate към него → екипът, наблюдателите и категорията на ФОРМАТА; ролите от категорията отпадат", async () => {
    const w = realGuild({ category: [PRIVATE, MANAGERS] });
    await move(w);
    backend(MOVED, own);
    const i = slash(w, options);
    await escalateCmd.execute(i);
    expect(post).toHaveBeenCalledWith("/bot/ticket/t1/escalate", expect.objectContaining({ newPanelId: "p1" }));
    const now = (id) => w.channel.permissionOverwrites.cache.get(id);
    expect(w.channel.parentId).toBe(ID.from);
    expect(now(ID.managers)).toBeUndefined();
    expect(now(ID.member)).toBeUndefined();
    expect(now(ID.support).allow.has(TALK | bits.ManageMessages)).toBe(true);
    expect([now(ID.observer).allow.has(VIEW), now(ID.observer).deny.has(bits.SendMessages)]).toEqual([true, true]);
    expect(lastReply(i)).toContain(t("tkt.escalatedOk", "en", { panel: "Помощ" }));
  });
  it("непреместен тикет → както досега: „вече е в този панел“", async () => {
    const w = realGuild();
    backend({ ...MOVED, movedCategoryId: null, panel: { ...MOVED.panel, categorySynced: undefined, homeTeam: undefined } }, own);
    const i = slash(w, options);
    await escalateCmd.execute(i);
    expect(lastReply(i)).toBe(t("tkt.escalateSamePanel", "en"));
    expect(post).not.toHaveBeenCalled();
  });
  it("тикет без местене → наблюдателите на другия панел не се пипат (както досега)", async () => {
    const w = realGuild();
    await moveTicketToPanel(w.channel, w.guild, { supportRoleIds: [ID.support] }, { supportRoleIds: [ID.member], observerRoleIds: [ID.managers] });
    expect(w.channel.permissionOverwrites.cache.has(ID.managers)).toBe(false);
  });
});
