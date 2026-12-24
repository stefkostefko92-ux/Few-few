// bot/src/__tests__/auditFixes2.test.js
// Регресии от одита на бота (декември 2026): Б1 (изтрита роля в тикет), В1/М1 (friendlyError),
// В4 (лимити на poll/giveaway), В8 (shutdown), М12 (само в сървър), В2 (setup sync), В6 (custombot avatar).
import { describe, it, expect, vi, beforeEach } from "vitest";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn(), patch = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: (...a) => patch(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { createTicketFromPanel } = await import("../events/interactionCreate.js");
const { friendlyError } = await import("../utils/friendlyError.js");
const { flushWithTimeout } = await import("../utils/shutdownFlush.js");
const setupCmd = (await import("../commands/setup.js")).default;
const pollCmd = (await import("../commands/poll.js")).default;
const giveawayCmd = (await import("../commands/giveaway.js")).default;

beforeEach(() => { vi.clearAllMocks(); get.mockResolvedValue({ data: { allowed: true } }); });

describe("Б1 — изтрита роля не чупи отварянето на тикет", () => {
  it("supportRoleIds/observerRoleIds извън кеша се изключват от permissionOverwrites", async () => {
    const create = vi.fn().mockRejectedValue({ code: 50013, message: "stop" });
    const roles = new Map([["rs1", {}], ["ro1", {}]]);
    const guild = { id: "g1", channels: { create, cache: new Map() }, roles: { cache: roles } };
    const interaction = { guild, guildId: "g1", user: { id: "u1", username: "bob" }, locale: "en", editReply: vi.fn(async () => {}), member: { roles: { cache: new Map() } } };
    const panel = { id: "p1", supportRoleIds: ["rs1", "gone1"], observerRoleIds: ["ro1", "gone2"] };
    const r = await createTicketFromPanel(interaction, panel, null, {});
    expect(r.ok).toBe(false);
    expect(create).toHaveBeenCalledTimes(1);
    const ids = create.mock.calls[0][0].permissionOverwrites.map((o) => o.id);
    expect(ids).toContain("rs1");
    expect(ids).toContain("ro1");
    expect(ids).not.toContain("gone1");
    expect(ids).not.toContain("gone2");
  });
});

describe("В1 — числов Discord код не е мрежова грешка", () => {
  const ia = { id: "i1", locale: "en" };
  it("DiscordAPIError 50013 → ясно съобщение, не „Service temporarily unavailable“", () => {
    const out = friendlyError({ code: 50013, message: "Missing Permissions" }, ia);
    expect(out.embeds).toBeUndefined();
    expect(out.content).toContain("Missing Permissions");
  });
  it("низов мрежов код и 5xx остават мрежова грешка", () => {
    expect(friendlyError({ code: "ECONNREFUSED" }, ia).embeds).toBeDefined();
    expect(friendlyError({ code: "EAI_AGAIN" }, ia).embeds).toBeDefined();
    expect(friendlyError({ response: { status: 503 } }, ia).embeds).toBeDefined();
  });
});

// Фалшиво взаимодействие: strings/ints/bools по име на опция.
let uid = 0;
function fakeIa({ strings = {}, ints = {}, bools = {}, sub } = {}) {
  return {
    guildId: "g1", channelId: "c1", id: "i1", user: { id: `u${++uid}` },
    member: { permissions: { has: () => true } },
    options: {
      getString: (n) => strings[n] ?? null, getInteger: (n) => ints[n] ?? null,
      getBoolean: (n) => bools[n] ?? null, getSubcommand: () => sub,
    },
    reply: vi.fn(async () => ({})), deferReply: vi.fn(async () => ({})),
    editReply: vi.fn(async () => ({ id: "m1" })),
  };
}
const optMax = (data, ...path) => {
  let node = data.toJSON();
  for (const p of path) node = node.options.find((o) => o.name === p);
  return node.max_length;
};

describe("В4 — лимити на poll/giveaway преди api.post (без осиротял ред)", () => {
  it("таванът на опциите в схемата оставя място за емоджито в заглавието (≤256)", () => {
    expect("📊 ".length + optMax(pollCmd.data, "question")).toBeLessThanOrEqual(256);
    expect("🎉 ".length + optMax(giveawayCmd.data, "start", "prize")).toBeLessThanOrEqual(256);
  });
  it("poll: въпрос над тавана → отказ, post не се вика", async () => {
    const ia = fakeIa({ strings: { question: "q".repeat(254), options: "a,b" } });
    await pollCmd.execute(ia);
    expect(post).not.toHaveBeenCalled();
    expect(ia.reply.mock.calls[0][0].content).toMatch(/❌/);
  });
  it("poll: опция над 100 знака → отказ, post не се вика", async () => {
    const ia = fakeIa({ strings: { question: "ok", options: `a,${"x".repeat(101)}` } });
    await pollCmd.execute(ia);
    expect(post).not.toHaveBeenCalled();
    expect(ia.reply.mock.calls[0][0].content).toMatch(/100/);
  });
  it("poll: валидна анкета с 9 опции по 100 знака → стига до api.post", async () => {
    post.mockResolvedValue({ data: { id: "p1", question: "q".repeat(253), options: Array(9).fill("x".repeat(100)), multiChoice: false } });
    patch.mockResolvedValue({});
    const ia = fakeIa({ strings: { question: "q".repeat(253), options: Array(9).fill("x".repeat(100)).join(",") } });
    await pollCmd.execute(ia);
    expect(post).toHaveBeenCalledTimes(1);
    expect(ia.editReply.mock.calls[0][0].embeds[0].data.title.length).toBeLessThanOrEqual(256);
    expect(ia.editReply.mock.calls[0][0].embeds[0].data.description.length).toBeLessThanOrEqual(4096);
  });
  it("giveaway: награда над тавана → отказ, post не се вика", async () => {
    const ia = fakeIa({ sub: "start", strings: { prize: "p".repeat(254) }, ints: { duration_minutes: 5 } });
    await giveawayCmd.execute(ia);
    expect(post).not.toHaveBeenCalled();
    expect(ia.reply.mock.calls[0][0].content).toMatch(/❌/);
  });
  it("giveaway: описание над 4096 (много роли) → отказ, post не се вика", async () => {
    const roles = Array.from({ length: 300 }, (_, i) => String(100000000000000000n + BigInt(i))).join(",");
    const ia = fakeIa({ sub: "start", strings: { prize: "p", required_roles: roles, description: "d".repeat(2000) }, ints: { duration_minutes: 5 } });
    await giveawayCmd.execute(ia);
    expect(post).not.toHaveBeenCalled();
    expect(ia.reply).toHaveBeenCalled();
  });
});

describe("В8 — XP flush при спиране", () => {
  it("изчаква flush-а преди да върне (done)", async () => {
    const order = [];
    const flush = vi.fn(async () => { await new Promise((r) => setTimeout(r, 10)); order.push("flushed"); });
    const r = await flushWithTimeout(flush, { c: 1 }, 1000);
    order.push("after");
    expect(r).toBe("done");
    expect(flush).toHaveBeenCalledWith({ c: 1 });
    expect(order).toEqual(["flushed", "after"]);
  });
  it("зависнал flush → таймаут, не блокира спирането", async () => {
    const r = await flushWithTimeout(() => new Promise(() => {}), {}, 30);
    expect(r).toBe("timeout");
  });
  it("хвърлящ flush → error, не хвърля навън", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await flushWithTimeout(async () => { throw new Error("x"); }, {}, 100)).toBe("error");
    warn.mockRestore();
  });
});

describe("М12 — сървърните команди не се показват в ЛС", () => {
  const GUILD_ONLY = ["apply", "debug", "escalate", "form", "giveaway", "new", "panel", "poll", "premium",
    "rename", "setup", "stats", "tag", "ticket",
    "contextCreateTicketFromMessage", "contextOpenTicketForUser", "contextReplyWithTag"];
  for (const f of GUILD_ONLY) {
    it(`${f} → dm_permission:false`, async () => {
      const cmd = (await import(`../commands/${f}.js`)).default;
      expect(cmd.data.toJSON().dm_permission).toBe(false);
    });
  }
  it("privacy и help остават достъпни в ЛС", async () => {
    for (const f of ["privacy", "help"]) {
      const cmd = (await import(`../commands/${f}.js`)).default;
      expect(cmd.data.toJSON().dm_permission).not.toBe(false);
    }
  });
});

describe("В2 — /setup sync: групов панел се редактира веднъж, като група", () => {
  const mkPanel = (id, over = {}) => ({ id, name: `P${id}`, title: `T${id}`, description: "d", buttonLabel: "Open", channelId: "c1", messageId: "m1", categoryId: null, ...over });
  it("два панела с общ messageId → ЕДНО msg.edit с двата embed-а; самостоятелният — отделно", async () => {
    const p1 = mkPanel("p1"), p2 = mkPanel("p2"), p3 = mkPanel("p3", { messageId: "m2" });
    const edits = { m1: vi.fn(async () => {}), m2: vi.fn(async () => {}) };
    const channel = { messages: { fetch: vi.fn(async (id) => ({ edit: edits[id] })) } };
    get.mockImplementation(async (url) => {
      if (url === "/bot/server/g1") return { data: { panels: [p1, p2, p3] } };
      if (url === "/bot/panel/p1" || url === "/bot/panel/p2") return { data: { ...(url.endsWith("p1") ? p1 : p2), siblings: [p1, p2] } };
      if (url === "/bot/panel/p3") return { data: p3 };
      throw new Error(`unexpected GET ${url}`);
    });
    const ia = { ...fakeIa(), client: { guilds: { cache: new Map([["g1", { channels: { cache: new Map([["c1", channel]]), fetch: vi.fn() } }]]) } },
      guild: { channels: { cache: new Map([["c1", channel]]) } },
      options: { getSubcommand: () => "sync" } };
    await setupCmd.execute(ia);
    expect(edits.m1).toHaveBeenCalledTimes(1);
    expect(edits.m1.mock.calls[0][0].embeds).toHaveLength(2);
    expect(edits.m2).toHaveBeenCalledTimes(1);
    expect(edits.m2.mock.calls[0][0].embeds).toHaveLength(1);
    expect(ia.editReply.mock.calls[0][0]).toContain("2");
  });
});
