// bot/src/__tests__/ticketPriorityRoles.test.js
// Приоритет и роля (docs/TICKET_MOVE_PRIORITY_SPEC.md, П3–П6). Заявка на собственика, 26.12.2026:
// „Ticket prio с определена роля“ → „Ролята дава приоритет, Приоритетът тагва роля“.
import { describe, it, expect, vi, beforeEach } from "vitest";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn(), patch = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: (...a) => patch(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));
const { ticketPingPayload, priorityPingPayload } = await import("../utils/ticketPing.js");
const { createTicketFromPanel } = await import("../events/interactionCreate.js");
const { manageTicket } = await import("../utils/ticketManage.js");
const ticketCmd = (await import("../commands/ticket.js")).default;

const GUILD = "111111111111111111", USER = "222222222222222222", OTHER = "222222222222222223";
const SUPPORT = "333333333333333331", SENIOR = "333333333333333332", VIP = "333333333333333333", GONE = "333333333333333339";
const roles = new Map([[GUILD, {}], [SUPPORT, {}], [SENIOR, {}], [VIP, {}]]);
const hasRole = (id) => roles.has(id);

beforeEach(() => vi.clearAllMocks());

describe("П4/П5 — кого тагва приоритетът", () => {
  const panel = {
    supportRoleIds: [SUPPORT], pingMode: "SUPPORT",
    priorityPingUrgentRoleIds: [SENIOR, SUPPORT, GONE, GUILD, "abc"], priorityPingHighRoleIds: [VIP],
  };
  const opts = { guildId: GUILD, hasRole };

  it("при отваряне: ролите на приоритета до останалите, без повторение и без parse", () => {
    const p = ticketPingPayload(panel, { ...opts, priority: "URGENT" });
    expect(p.content).toBe(`<@&${SUPPORT}> <@&${SENIOR}>`);
    expect(p.allowedMentions).toEqual({ roles: [SUPPORT, SENIOR] });
  });
  it("„без таг“ при отваряне не спира изрично избрания таг за приоритета", () => {
    expect(ticketPingPayload({ ...panel, pingMode: "NONE" }, { ...opts, priority: "HIGH" }).allowedMentions).toEqual({ roles: [VIP] });
  });
  it("друг приоритет или без приоритет → както досега", () => {
    for (const priority of ["LOW", "NORMAL", undefined, "SUPER"]) {
      expect(ticketPingPayload(panel, { ...opts, priority }).allowedMentions).toEqual({ roles: [SUPPORT] });
    }
  });
  it("при смяна: само ролите на новия приоритет; изтрита, невалидна и @everyone — никога", () => {
    expect(priorityPingPayload(panel, "URGENT", opts).allowedMentions).toEqual({ roles: [SENIOR, SUPPORT] });
    for (const [p, prio] of [[panel, "LOW"], [null, "URGENT"]]) {
      expect(priorityPingPayload(p, prio, opts)).toEqual({ content: undefined, allowedMentions: { parse: [] } });
    }
  });
  it("нишка: само ролите, които и без това са вътре", () => {
    expect(priorityPingPayload(panel, "URGENT", { ...opts, restrictTo: [SUPPORT] }).allowedMentions).toEqual({ roles: [SUPPORT] });
  });
});

const channel = () => ({
  id: "999999999999999991", name: "ticket", client: {}, isThread: () => false, toString: () => "<#999999999999999991>",
  setName: vi.fn(async () => {}), delete: vi.fn(async () => {}), send: vi.fn(async () => ({ pin: vi.fn(async () => {}) })),
});
const member = (ids) => ({ roles: { cache: new Map(ids.map((r) => [r, {}])) }, permissions: { has: () => false } });

describe("П3 — ролите на човека стигат до бекенда", () => {
  const run = async (opts, fetched) => {
    const ch = channel();
    const fetch = vi.fn(async () => { if (fetched) return fetched; throw new Error("Unknown Member"); });
    const guild = { id: GUILD, name: "G", memberCount: 5, channels: { create: vi.fn(async () => ch), cache: new Map() }, roles: { cache: roles }, members: { fetch } };
    get.mockResolvedValue({ data: { allowed: true } });
    post.mockResolvedValue({ data: { id: "t1", number: 1, priority: "URGENT" } });
    const interaction = {
      guild, guildId: GUILD, user: { id: USER, username: "bob", tag: "bob" }, locale: "en",
      editReply: vi.fn(async () => {}), member: member([VIP, GUILD]),
    };
    const panel = { id: "p1", formId: "f1", name: "P", supportRoleIds: [SUPPORT], priorityPingUrgentRoleIds: [SENIOR] };
    const r = await createTicketFromPanel(interaction, panel, null, opts);
    return { r, ch, body: post.mock.calls.find(([u]) => u === "/bot/ticket/create")[1] };
  };
  it("собствен тикет → ролите на човека; приветствието тагва и ролята за Urgent", async () => {
    const { body, ch } = await run({});
    expect(body.creatorRoleIds).toEqual([VIP, GUILD]);
    expect(ch.send.mock.calls[0][0].allowedMentions).toEqual({ roles: [SUPPORT, SENIOR] });
  });
  it("„от името на“ → ролите на човека, за когото е, не на персонала", async () => {
    const { body } = await run({ onBehalfOf: { id: OTHER, username: "eva", tag: "eva" } }, member([SENIOR]));
    expect(body.creatorId).toBe(OTHER);
    expect(body.creatorRoleIds).toEqual([SENIOR]);
  });
  it("човекът не може да се зареди → тикетът пак се отваря, без роли", async () => {
    const { r, body } = await run({ onBehalfOf: { id: OTHER, username: "eva", tag: "eva" } });
    expect(r.ok).toBe(true);
    expect(body.creatorRoleIds).toEqual([]);
  });
});

describe("П5 — /ticket priority", () => {
  const run = async (from, to, thread = false) => {
    const ch = { ...channel(), isThread: () => thread };
    get.mockResolvedValue({ data: { id: "t1", serverId: GUILD, priority: from, panel: { supportRoleIds: [SUPPORT], priorityPingUrgentRoleIds: [SENIOR] } } });
    patch.mockResolvedValue({ data: { priority: to } });
    await ticketCmd.execute({
      options: { getSubcommand: () => "priority", getString: () => to }, deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}),
      locale: "en-US", guildId: GUILD, guild: { id: GUILD, roles: { cache: roles } }, channelId: ch.id, channel: ch, client: {},
      user: { id: USER, toString: () => `<@${USER}>` }, member: member([SUPPORT]),
    });
    return ch.send.mock.calls[0][0];
  };
  it("реална смяна → тагва ролята; същият приоритет → обява без таг", async () => {
    expect(await run("NORMAL", "URGENT")).toMatchObject({ content: `<@&${SENIOR}>`, allowedMentions: { roles: [SENIOR] } });
    vi.clearAllMocks();
    const again = await run("URGENT", "URGENT");
    expect(again.allowedMentions).toEqual({ parse: [] });
    expect(again.content ?? "").toBe("");
  });
  it("нишка → роля извън поддръжката не се тагва", async () => {
    expect((await run("NORMAL", "URGENT", true)).allowedMentions).toEqual({ parse: [] });
  });
});

describe("П6 — смяна от таблото", () => {
  it("ролите, подадени от бекенда, се тагват след същите проверки", async () => {
    const ch = channel();
    const guild = { id: GUILD, roles: { cache: roles } };
    await manageTicket({ guild, channel: ch, action: "priority", priority: "URGENT", pingRoleIds: [SENIOR, GUILD, GONE], supportRoleIds: [SUPPORT] });
    expect(ch.send.mock.calls[0][0]).toMatchObject({ content: `<@&${SENIOR}>`, allowedMentions: { roles: [SENIOR] } });
    await manageTicket({ guild, channel: ch, action: "priority", priority: "URGENT", pingRoleIds: [] });
    expect(ch.send.mock.calls[1][0].allowedMentions).toEqual({ parse: [] });
  });
});
