// bot/src/__tests__/ticketCategoryMove.test.js
// /ticket move (docs/TICKET_MOVE_PRIORITY_SPEC.md, М1–М15, М24, М25, Б3). Заявка на собственика, 26.12.2026:
// „Команда да може да се мести тикет от категория в категория + sync permission спрямо категорията“.
// Решение: ролите — от новата категория; хората в тикета остават; старият екип — само ако категорията му дава достъп.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { realGuild, sentOverwrites, allows, denies, role, person, apiError, bits, ID, VIEW } from "./helpers/realGuild.js";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn(), patchApi = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: (...a) => patchApi(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { moveTicketToCategory } = await import("../utils/ticketCategory.js");
const { manageTicket } = await import("../utils/ticketManage.js");
const { moveTicketToPanel, reopenTicketChannel } = await import("../utils/ticketLifecycle.js");
const ticketCmd = (await import("../commands/ticket.js")).default;
const { t } = await import("../i18n/index.js");

const TALK = bits.ViewChannel | bits.SendMessages | bits.ReadMessageHistory;
const PRIVATE = role(ID.guild, 0n, VIEW);
const team = [ID.support, ID.observer];
const move = (w, over = {}) => moveTicketToCategory(w.channel, w.category, { guild: w.guild, teamRoleIds: team, ...over });

beforeEach(() => vi.clearAllMocks());

describe("правата след местенето", () => {
  it("М2/М3: една заявка с категорията и правата; роля от категорията получава точно нейните", async () => {
    const w = realGuild({ category: [PRIVATE, role(ID.managers, TALK | bits.ManageMessages, bits.AttachFiles)] });
    const r = await move(w);
    expect(r.ok).toBe(true);
    expect(w.patch).toHaveBeenCalledTimes(1);
    const { body } = w.patch.mock.calls[0][1];
    expect(body.parent_id).toBe(ID.to);
    expect(body.lock_permissions).toBeFalsy(); // „Sync Now“ маха хората от тикета
    expect(sentOverwrites(w.patch).get(ID.managers)).toEqual({ type: 0, allow: TALK | bits.ManageMessages, deny: bits.AttachFiles });
  });

  it("М4: отворилият и добавеният остават с правата си, дори категорията да ги изброява иначе", async () => {
    const w = realGuild({ category: [PRIVATE, role(ID.managers, TALK), person(ID.creator, 0n, VIEW)] });
    await move(w);
    const out = sentOverwrites(w.patch);
    expect(out.get(ID.creator)).toEqual({ type: 1, allow: TALK, deny: 0n });
    expect(out.get(ID.added)).toEqual({ type: 1, allow: TALK, deny: 0n });
  });

  it("М4: достъп, даден поименно в категорията, не се пренася (и се казва); забрана — да", async () => {
    const w = realGuild({ category: [PRIVATE, role(ID.managers, TALK), person(ID.named, TALK), person(ID.staff, 0n, VIEW)] });
    const r = await move(w);
    const out = sentOverwrites(w.patch);
    expect(out.has(ID.named)).toBe(false);
    expect(denies(out.get(ID.staff), VIEW)).toBe(true);
    expect(r.warnings).toContain("people");
  });

  it("М5: частна категория без стария екип → старият екип и наблюдателите отпадат", async () => {
    const w = realGuild({ category: [PRIVATE, role(ID.managers, TALK)] });
    const r = await move(w);
    const out = sentOverwrites(w.patch);
    expect(out.has(ID.support)).toBe(false);
    expect(out.has(ID.observer)).toBe(false);
    expect(r.roleIds).toEqual([ID.managers]);
  });

  it("М5: отворена категория → старият екип остава с правата си; роля извън екипа — не", async () => {
    const w = realGuild({ category: [] });
    w.channel.permissionOverwrites._add(role(ID.member, TALK));
    const r = await move(w);
    const out = sentOverwrites(w.patch);
    expect(out.get(ID.support)).toEqual({ type: 0, allow: TALK | bits.ManageMessages, deny: 0n });
    expect(denies(out.get(ID.observer), bits.SendMessages)).toBe(true);
    expect(out.has(ID.member)).toBe(false);
    expect(r.warnings).toContain("private");
  });

  it("М5: категорията изброява екипа без „вижда канала“, но му дава достъп → вижда, а забраната ѝ важи", async () => {
    const w = realGuild({ category: [role(ID.support, 0n, bits.AttachFiles)] });
    await move(w);
    const o = sentOverwrites(w.patch).get(ID.support);
    expect(allows(o, VIEW)).toBe(true);
    expect(denies(o, bits.AttachFiles)).toBe(true);
    expect(allows(o, bits.AttachFiles)).toBe(false);
  });

  it.each([
    ["без права", []],
    ["публична", [role(ID.guild, VIEW, 0n)]],
    ["публична само за четене", [role(ID.guild, 0n, bits.SendMessages)]],
    ["частна", [role(ID.guild, 0n, VIEW | bits.SendMessages)]],
  ])("М6: категория %s → тикетът е затворен за @everyone, другите забрани остават", async (_name, category) => {
    const w = realGuild({ category });
    await move(w);
    const o = sentOverwrites(w.patch).get(ID.guild);
    expect(denies(o, VIEW)).toBe(true);
    expect(allows(o, VIEW)).toBe(false);
    expect(denies(o, bits.SendMessages)).toBe((BigInt(category[0]?.deny ?? 0) & bits.SendMessages) !== 0n);
  });

  it("М7: с правата от поканата ботът вижда, пише и управлява канала и след местенето", async () => {
    const w = realGuild({ category: [role(ID.guild, 0n, VIEW | bits.SendMessages | bits.ManageChannels), role(ID.managers, TALK)] });
    await move(w);
    const p = w.channel.permissionsFor(w.guild.members.me);
    expect(w.channel.parentId).toBe(ID.to);
    for (const name of ["ViewChannel", "SendMessages", "EmbedLinks", "ReadMessageHistory", "ManageChannels"]) expect(p.has(bits[name]), name).toBe(true);
  });

  it("М8: 50013 заради право, което ботът няма → втори опит без него и бележка", async () => {
    const w = realGuild({ category: [PRIVATE, role(ID.managers, TALK | bits.MentionEveryone)] });
    w.patch.mockRejectedValueOnce(apiError(50013));
    const r = await move(w);
    expect(w.patch).toHaveBeenCalledTimes(2);
    expect(allows(sentOverwrites(w.patch, 0).get(ID.managers), bits.MentionEveryone)).toBe(true);
    expect(sentOverwrites(w.patch, 1).get(ID.managers).allow).toBe(TALK);
    expect(r.warnings).toContain("partial");
  });

  it("М8: 50013 без такова право → грешката излиза, без втори опит", async () => {
    const w = realGuild({ category: [PRIVATE, role(ID.managers, TALK)] });
    w.patch.mockRejectedValue(apiError(50013));
    await expect(move(w)).rejects.toMatchObject({ code: 50013 });
    expect(w.patch).toHaveBeenCalledTimes(1);
  });

  it("М9: нишка, обикновен канал и категория от друг сървър → отказ без заявка", async () => {
    const w = realGuild();
    const foreign = { id: "700000000000000088", type: 4, guildId: "444444444444444444", name: "X" };
    const opts = { guild: w.guild, teamRoleIds: team };
    expect(await moveTicketToCategory({ isThread: () => true }, w.category, opts)).toEqual({ ok: false, code: "THREAD" });
    for (const bad of [w.guild.channels.cache.get(ID.text), foreign, null]) {
      expect(await moveTicketToCategory(w.channel, bad, opts)).toEqual({ ok: false, code: "BAD_CATEGORY" });
    }
    expect(w.patch).not.toHaveBeenCalled();
  });

  it("М12: кой има достъп и кой има „Управление на съобщения“ — от категорията или от ролята", async () => {
    const w = realGuild({
      category: [PRIVATE, role(ID.managers, TALK), role(ID.member, TALK), role(ID.support, TALK | bits.ManageMessages)],
      rolePerms: { [ID.managers]: bits.ManageMessages },
    });
    const r = await move(w);
    expect([...r.roleIds].sort()).toEqual([ID.managers, ID.member, ID.support].sort());
    expect([...r.modRoleIds].sort()).toEqual([ID.managers, ID.support].sort());
  });

  it("М12: частна категория без нито една роля → „nobody“", async () => {
    const r = await move(realGuild({ category: [PRIVATE] }));
    expect(r.roleIds).toEqual([]);
    expect(r.warnings).toContain("nobody");
  });

  it("М3: роля от категорията без „вижда канала“ → правата ѝ се пренасят, но тя не влиза в списъците", async () => {
    const w = realGuild({ category: [PRIVATE, role(ID.managers, TALK), role(ID.member, 0n, bits.SendMessages)] });
    const r = await move(w);
    expect(sentOverwrites(w.patch).get(ID.member)).toEqual({ type: 0, allow: 0n, deny: bits.SendMessages });
    expect(r.roleIds).toEqual([ID.managers]);
  });

  it("само ролята на бота има достъп до категорията → „nobody“: бот не е екип", async () => {
    const w = realGuild({ category: [PRIVATE, role(ID.botRole, TALK), person(ID.bot, TALK)] });
    w.guild.roles.cache.get(ID.botRole).tags = { botId: ID.bot };
    const r = await move(w);
    expect(r.roleIds).toEqual([]);
    expect(r.warnings).toEqual(["nobody"]); // и не „people“: поименно е изброен самият бот
  });

  it("пълна категория (50 канала) → отказ без заявка; синхронизиране в нея — да", async () => {
    const w = realGuild({ category: [PRIVATE, role(ID.managers, TALK)] });
    for (let n = 0; n < 50; n += 1) {
      w.client.channels._add({ id: `7100000000000000${n + 10}`, type: 0, guild_id: ID.guild, name: `t-${n}`, position: n, parent_id: ID.to, permission_overwrites: [] }, w.guild);
    }
    expect(await move(w)).toEqual({ ok: false, code: "CATEGORY_FULL" });
    expect(w.patch).not.toHaveBeenCalled();
    w.channel.parentId = ID.to;
    expect(await move(w)).toMatchObject({ ok: true, same: true });
  });

  it("същата категория → правата се синхронизират наново", async () => {
    const w = realGuild({ category: [PRIVATE, role(ID.managers, TALK)] });
    await move(w);
    expect(await move(w)).toMatchObject({ ok: true, same: true });
    expect(w.patch).toHaveBeenCalledTimes(2);
  });
});

function slash(w, { isStaff = true } = {}) {
  return {
    options: { getSubcommand: () => "move", getChannel: () => w.category },
    deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}),
    locale: "en-US", guildId: ID.guild, guild: w.guild, channelId: ID.ticket, channel: w.channel, client: w.client,
    user: { id: ID.staff, toString: () => `<@${ID.staff}>` },
    member: { roles: { cache: new Map(isStaff ? [[ID.support, {}]] : []) }, permissions: { has: () => false } },
  };
}
const ticket = { id: "t1", serverId: ID.guild, status: "OPEN", creatorId: ID.creator, panel: { supportRoleIds: [ID.support], observerRoleIds: [ID.observer] } };
function backend({ check = async () => ({ data: { ok: true } }), saved = async () => ({ data: { teamRoleIds: [ID.managers] } }) } = {}) {
  get.mockImplementation(async (url) => (url.includes("by-channel") ? { data: ticket } : url.includes("move-check") ? check() : { data: {} }));
  post.mockImplementation(async (url) => (url.endsWith("/moved") ? saved() : { data: {} }));
}
const lastReply = (i) => { const a = i.editReply.mock.calls.at(-1)[0]; return typeof a === "string" ? a : a.content; };
const CAT = [PRIVATE, role(ID.managers, TALK), role(ID.member, TALK)];

describe("/ticket move", () => {
  it("М1: подкомандата иска категория и приема само категории", () => {
    const sub = ticketCmd.data.toJSON().options.find((o) => o.name === "move");
    expect(sub.options).toHaveLength(1);
    expect(sub.options[0]).toMatchObject({ name: "category", type: 7, required: true, channel_types: [4] });
  });

  it("М1: извън екипа → отказ, без заявка към Discord", async () => {
    const w = realGuild({ category: CAT }); backend();
    const i = slash(w, { isStaff: false });
    await ticketCmd.execute(i);
    expect(i.deferReply).toHaveBeenCalled();
    expect(lastReply(i)).toBe(t("ticket.staffOnly", "en"));
    expect(w.patch).not.toHaveBeenCalled();
  });

  it("М13: без Premium → отказът е преди всяка промяна в Discord", async () => {
    const w = realGuild({ category: CAT });
    backend({ check: async () => { throw { response: { status: 403, data: { code: "PREMIUM_REQUIRED" } } }; } });
    const i = slash(w);
    await ticketCmd.execute(i);
    expect(lastReply(i)).toBe(t("tkt.premiumRequired", "en"));
    expect(w.patch).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it("М11/М12: мести, записва откъде и накъде, обявява без таг и казва кой управлява и кой само вижда", async () => {
    const w = realGuild({ category: CAT }); backend();
    const i = slash(w);
    await ticketCmd.execute(i);
    const [url, body] = post.mock.calls.find(([u]) => u.endsWith("/moved"));
    expect(url).toBe("/bot/ticket/t1/moved");
    expect(body).toMatchObject({ serverId: ID.guild, categoryId: ID.to, fromCategoryId: ID.from, actorId: ID.staff });
    expect([...body.roleIds].sort()).toEqual([ID.managers, ID.member].sort());
    const [msg] = w.channel.send.mock.calls[0];
    for (const part of [`<@${ID.staff}>`, "Support", "VIP"]) expect(JSON.stringify(msg.embeds)).toContain(part);
    expect(msg.allowedMentions).toEqual({ parse: [] });
    expect(msg.content ?? "").toBe("");
    const lines = lastReply(i).split("\n");
    expect(lines).toContain(t("tkt.moveTeam", "en", { roles: `<@&${ID.managers}>` }));
    expect(lines).toContain(t("tkt.moveViewers", "en", { roles: `<@&${ID.member}>` }));
  });

  it("М12: никоя от ролите не управлява → казва го; същата категория → без обява в канала", async () => {
    const w = realGuild({ category: CAT }); backend({ saved: async () => ({ data: { teamRoleIds: [] } }) });
    const i = slash(w);
    await ticketCmd.execute(i);
    expect(lastReply(i).split("\n")).toContain(t("tkt.moveNoTeam", "en"));
    expect(w.channel.send).toHaveBeenCalledTimes(1);
    await ticketCmd.execute(i);
    expect(lastReply(i)).toContain(t("tkt.moveSynced", "en", { category: "VIP" }));
    expect(w.channel.send).toHaveBeenCalledTimes(1);
  });

  it("М10: Discord отказва → нищо не се записва, няма обява, а човекът чете кое право липсва", async () => {
    const w = realGuild({ category: CAT }); backend();
    w.patch.mockRejectedValue(apiError(50013));
    const i = slash(w);
    await ticketCmd.execute(i);
    expect(post).not.toHaveBeenCalled();
    expect(w.channel.send).not.toHaveBeenCalled();
    expect(lastReply(i)).toBe(t("tkt.moveMissingPerms", "en", { category: "VIP" }));
  });

  it("М14: записът пада след местенето → казва се, че каналът е преместен и че второ пускане довършва", async () => {
    const w = realGuild({ category: CAT }); backend({ saved: async () => { throw new Error("socket hang up"); } });
    const i = slash(w);
    await ticketCmd.execute(i);
    expect(w.channel.parentId).toBe(ID.to);
    expect(lastReply(i)).toContain(t("tkt.moveNotSaved", "en"));
  });

  it("М9: нишка → ясен отказ", async () => {
    const w = realGuild({ category: CAT }); backend();
    const i = slash(w);
    i.channel = { id: ID.ticket, isThread: () => true, send: vi.fn(async () => ({})) };
    await ticketCmd.execute(i);
    expect(lastReply(i)).toBe(t("tkt.moveThread", "en"));
    expect(w.patch).not.toHaveBeenCalled();
  });

  it("Б3: /ticket remove за самия бот → отказ, правото му остава", async () => {
    const w = realGuild(); backend();
    const i = slash(w);
    const del = vi.spyOn(w.channel.permissionOverwrites, "delete").mockResolvedValue({});
    i.options = { getSubcommand: () => "remove", getUser: () => w.client.user };
    await ticketCmd.execute(i);
    expect(del).not.toHaveBeenCalled();
    expect(lastReply(i)).toBe(t("tkt.cantRemoveBot", "en"));
  });
});

describe("М15 — от таблото: същият код", () => {
  it("действието „category“ мести и връща какво да се запише", async () => {
    const w = realGuild({ category: CAT });
    const r = await manageTicket({ guild: w.guild, channel: w.channel, action: "category", categoryId: ID.to, teamRoleIds: team });
    expect(r).toMatchObject({ ok: true, fromCategoryId: ID.from, modRoleIds: [] });
    expect([...r.roleIds].sort()).toEqual([ID.managers, ID.member].sort());
    expect(w.channel.parentId).toBe(ID.to);
    expect(w.channel.send.mock.calls[0][0].allowedMentions).toEqual({ parse: [] });
  });
  it("непозната категория → код, без заявка", async () => {
    const w = realGuild();
    w.guild.channels.fetch = vi.fn(async () => null);
    const r = await manageTicket({ guild: w.guild, channel: w.channel, action: "category", categoryId: "700000000000000099", teamRoleIds: [] });
    expect(r).toEqual({ ok: false, code: "BAD_CATEGORY" });
    expect(w.patch).not.toHaveBeenCalled();
  });
  it("Б3: „Махни“ за самия бот → отказ", async () => {
    const w = realGuild();
    const del = vi.spyOn(w.channel.permissionOverwrites, "delete").mockResolvedValue({});
    expect(await manageTicket({ guild: w.guild, channel: w.channel, action: "remove", userId: ID.bot })).toMatchObject({ ok: false });
    expect(del).not.toHaveBeenCalled();
  });
});

describe("М24/М25 — след местенето", () => {
  it("М24: /escalate маха ролите, дошли от категорията, и дава стандартните права на новия екип", async () => {
    const w = realGuild({ category: [PRIVATE, role(ID.managers, TALK), role(ID.member, TALK)] });
    await move(w);
    const del = vi.spyOn(w.channel.permissionOverwrites, "delete").mockResolvedValue({});
    const create = vi.spyOn(w.channel.permissionOverwrites, "create").mockResolvedValue({});
    await moveTicketToPanel(w.channel, w.guild, { supportRoleIds: [ID.managers], categorySynced: true }, { supportRoleIds: [ID.member] });
    expect(del.mock.calls.map(([id]) => id)).toEqual([ID.managers]); // не @everyone, не хората, не новия екип
    expect(create.mock.calls.map(([id]) => id)).toEqual([ID.member]);
  });
  it("М24: тикет без местене → както досега (чужди роли в канала не се пипат)", async () => {
    const w = realGuild();
    const del = vi.spyOn(w.channel.permissionOverwrites, "delete").mockResolvedValue({});
    vi.spyOn(w.channel.permissionOverwrites, "create").mockResolvedValue({});
    await moveTicketToPanel(w.channel, w.guild, { supportRoleIds: [ID.support] }, { supportRoleIds: [ID.member] });
    expect(del.mock.calls.map(([id]) => id)).toEqual([ID.support]);
  });
  it.each([
    ["в която е преместен", ID.to, ID.to],
    ["на формата, ако тази вече я няма", "700000000000000099", ID.from],
    ["на формата, ако не е местен", null, ID.from],
  ])("М25: „Отвори отново“ → категорията %s", async (_n, movedCategoryId, expected) => {
    const w = realGuild();
    const setParent = vi.spyOn(w.channel, "setParent").mockResolvedValue({});
    vi.spyOn(w.channel.permissionOverwrites, "edit").mockResolvedValue({});
    await reopenTicketChannel(w.channel, { categoryOpenId: ID.from }, { id: "t1", creatorId: ID.creator, movedCategoryId });
    expect(setParent.mock.calls[0]?.[0] ?? w.channel.parentId).toBe(expected);
  });
});
