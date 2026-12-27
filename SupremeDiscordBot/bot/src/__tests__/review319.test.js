// bot/src/__tests__/review319.test.js
// 3.19.0, Д18.11–Д18.14 и Д18.16–Д18.18 (docs/AUDIT_319_SPEC.md) — находките от ревюто в бота.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { AuditLogEvent, Collection, PermissionFlagsBits } from "discord.js";

const apiGet = vi.fn(), apiPost = vi.fn(), blocked = vi.fn();
vi.mock("../utils/api.js", async (orig) => ({
  ...(await orig()),
  default: { get: (...a) => apiGet(...a), post: (...a) => apiPost(...a), patch: vi.fn(async () => ({ data: {} })), put: vi.fn(async () => ({ data: {} })), delete: vi.fn(async () => ({ data: {} })) },
  isBlacklisted: (...a) => blocked(...a),
  getServer: async () => ({ language: "en" }),
}));

const { plainMessages } = await import("../utils/ticketWelcome.js");
const { validateDmBody } = await import("../utils/dmPurposes.js");
const { logServerEvent, eventLogConfigCache, deadLogChannels } = await import("../utils/serverEventLog.js");
const game = await import("../utils/game.js");
const bait = await import("../utils/bait.js");
const privacy = (await import("../commands/privacy.js")).default;
const interactionCreate = (await import("../events/interactionCreate.js")).default;
const guildMemberAdd = (await import("../events/guildMemberAdd.js")).default;
const guildMemberRemove = (await import("../events/guildMemberRemove.js")).default;
const messageDelete = (await import("../events/messageDelete.js")).default;
const { firstSeenBy } = await import("../utils/messageDedupe.js");
const { customClients } = await import("../services/clientManager.js");
const { setMainClient } = await import("../services/guildScope.js");
const { expireTempRole } = await import("../utils/tempRoles.js");

const SID = "111111111111111111", USER = "222222222222222222", ROLE = "333333333333333333", LOG = "444444444444444444";
let seq = 0;
const freshUser = () => `2222222222${String(++seq).padStart(8, "0")}`;

beforeEach(() => {
  vi.clearAllMocks();
  for (const m of ["log", "warn", "error"]) vi.spyOn(console, m).mockImplementation(() => {});
  apiGet.mockResolvedValue({ data: {} });
  apiPost.mockResolvedValue({ data: {} });
  blocked.mockResolvedValue(false);
  customClients.clear();
  setMainClient(null);
  eventLogConfigCache.clear();
  deadLogChannels.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("Д18.12 — /privacy delete не зависи от втора заявка за собственото си съобщение", () => {
  it("fetchReply пада (мрежа, 5xx) → бутоните пак работят и данните се трият", async () => {
    const user = { id: freshUser() };
    let ids;
    const reply = { awaitMessageComponent: async ({ filter }) => {
      const click = { user, customId: ids[0], deferUpdate: vi.fn(async () => {}), update: vi.fn(async () => {}) };
      expect(filter(click)).toBe(true);
      return click;
    } };
    const i = {
      id: "i1", guildId: SID, user, options: { getSubcommand: () => "delete" }, deferReply: vi.fn(async () => {}),
      editReply: vi.fn(async (p) => { ids ||= p.components[0].toJSON().components.map((c) => c.custom_id); return reply; }),
      fetchReply: vi.fn(async () => { throw new Error("503"); }),
    };
    apiPost.mockResolvedValue({ data: { counts: {}, scope: "identity" } });
    await privacy.execute(i);
    expect(apiPost).toHaveBeenCalledWith("/bot/dsr/erase", expect.objectContaining({ userId: user.id }));
  });
});

describe("Д18.13 — резервният текст на тикета носи всичко от embed-а", () => {
  it("заглавието, полетата и долният ред не изчезват", () => {
    const text = plainMessages([{ embeds: [
      { title: "Ticket #7", description: "Welcome!", fields: [{ name: "Priority", value: "High" }], footer: { text: "Supreme" } },
      { description: "продължение" },
    ] }]).join("\n");
    for (const part of ["Ticket #7", "Welcome!", "Priority", "High", "Supreme", "продължение"]) expect(text).toContain(part);
    expect(text.indexOf("Ticket #7")).toBeLessThan(text.indexOf("Welcome!"));
    expect(text.indexOf("Welcome!")).toBeLessThan(text.indexOf("High"));
  });
  it("съобщение само със заглавие не става празно; нищо не минава 2000 знака", () => {
    expect(plainMessages([{ embeds: [{ title: "Ticket #7" }] }]).join("")).toContain("Ticket #7");
    const long = plainMessages([{ embeds: [{ title: "T", description: "дума ".repeat(900), fields: [{ name: "n", value: "v".repeat(1000) }] }] }]);
    expect(long.length).toBeGreaterThan(2);
    expect(Math.max(...long.map((m) => m.length))).toBeLessThanOrEqual(2000);
  });
});

describe("Д18.14 — размерите на ЛС броят и автора на embed-а, както Discord", () => {
  const body = (embed) => ({ userId: USER, purpose: "PAYMENT_FAILED", embed });
  it("автор над 256 знака или сбор над 6000 с автора → отказ", () => {
    expect(validateDmBody(body({ author: { name: "a".repeat(257) } }))).toMatch(/author/);
    const fields = [{ name: "n", value: "v".repeat(1000) }, { name: "n", value: "v".repeat(850) }];
    expect(validateDmBody(body({ description: "d".repeat(4096), fields }))).toBeNull();
    expect(validateDmBody(body({ description: "d".repeat(4096), fields, author: { name: "a".repeat(100) } }))).toMatch(/6000/);
  });
});

// ─── Два наши бота в един сървър ─────────────────────────────────────────────

/** Клиент + сървър с един лог канал. `writes` — може ли ботът да пише в канала. */
function botIn(id, { writes = true, perms = () => true, roleTop = 10, memberFetch, guildFetch } = {}) {
  const client = { isReady: () => true, user: { id }, guilds: { cache: new Map(), fetch: guildFetch || vi.fn(async () => null) }, channels: { cache: new Map() } };
  const send = vi.fn(async () => { if (!writes) throw Object.assign(new Error("Missing Permissions"), { code: 50013 }); return { id: "m" }; });
  const channel = { id: LOG, guildId: SID, client, isTextBased: () => true, isThread: () => false, permissionsFor: () => ({ has: () => writes }), send };
  const role = { id: ROLE, name: "VIP", managed: false, permissions: { any: () => false }, comparePositionTo: () => 5 - roleTop };
  const memberRoles = { cache: new Map([[ROLE, role]]), add: vi.fn(async () => {}), remove: vi.fn(async () => {}) };
  const guild = {
    id: SID, name: "Srv", client, memberCount: 3, ownerId: "9",
    channels: { cache: new Collection([[LOG, channel]]), fetch: vi.fn(async () => channel) },
    roles: { cache: new Map([[ROLE, role]]), fetch: vi.fn(async () => role) },
    members: {
      me: { id, permissions: { has: perms }, roles: { highest: { position: roleTop } } },
      fetch: memberFetch || vi.fn(async () => ({ id: USER, roles: memberRoles })),
      ban: vi.fn(async () => {}), unban: vi.fn(async () => {}),
    },
  };
  client.guilds.cache.set(SID, guild);
  client.channels.cache.set(LOG, channel);
  client.channels.fetch = vi.fn(async () => channel);
  return { client, guild, channel, send, memberRoles };
}
/** Главният и бранд ботът в един сървър. */
function twoBots(mainOpts, brandOpts) {
  const main = botIn("900000000000000001", mainOpts), brand = botIn("900000000000000002", brandOpts);
  setMainClient(main.client);
  customClients.set(SID, brand.client);
  return { main, brand };
}

describe("Д18.16 — логът на събитията при два бота", () => {
  const config = { enabled: true, categories: ["members"], channelId: LOG };
  const evt = (targetId) => ({ category: "members", action: "member_join", targetId, actorId: targetId });
  beforeEach(() => apiGet.mockResolvedValue({ data: config }));

  it("едно влизане → един ред, макар и двата бота да го чуват", async () => {
    const { main, brand } = twoBots();
    const e = evt(freshUser());
    await Promise.all([logServerEvent(main.client, main.guild, e), logServerEvent(brand.client, brand.guild, e)]);
    expect(main.send.mock.calls.length + brand.send.mock.calls.length).toBe(1);
  });
  it("същото събитие два пъти подред (влезе, излезе, влезе) → два реда, не един", async () => {
    const { main, brand } = twoBots();
    const e = evt(freshUser());
    for (let i = 0; i < 2; i++) { await logServerEvent(main.client, main.guild, e); await logServerEvent(brand.client, brand.guild, e); }
    expect(main.send.mock.calls.length + brand.send.mock.calls.length).toBe(2);
  });
  it("единият бот няма достъп до лог канала → записва другият, без загубено събитие", async () => {
    const { main, brand } = twoBots({ writes: false });
    for (let i = 0; i < 2; i++) {
      const e = evt(freshUser());
      await logServerEvent(main.client, main.guild, e);
      await logServerEvent(brand.client, brand.guild, e);
    }
    expect(brand.send).toHaveBeenCalledTimes(2);
  });
});

describe("Д18.20 — двата бота виждат едно събитие различно", () => {
  const audit = (kind) => ({ entries: new Collection(kind ? [["1", { action: kind, target: { id: USER }, executor: { id: "77", username: "mod" }, createdTimestamp: Date.now(), reason: "spam" }]] : []) });
  const denied = async () => { throw Object.assign(new Error("Missing Permissions"), { code: 50013 }); };
  const texts = (...bots) => bots.flatMap((b) => b.send.mock.calls.map(([m]) => JSON.stringify(m.embeds[0].data ?? m.embeds[0])));
  const config = { enabled: true, categories: ["members", "messages"], channelId: LOG };
  beforeEach(() => { apiGet.mockImplementation(async (url) => ({ data: url.endsWith("/eventlog-config") ? config : url.includes("ticket-channel") ? { ticket: false } : [] })); });

  it("изгонване: един ред „изгонен“, макар единият бот да няма право за одитния дневник; ролите не се пазят", async () => {
    const noAudit = { perms: (p) => p !== PermissionFlagsBits.ViewAuditLog };
    for (const [m, b, sees] of [[{}, noAudit, "main"], [noAudit, {}, "brand"]]) {
      vi.clearAllMocks();
      const bots = twoBots(m, b);
      const id = freshUser();
      for (const [name, bot] of Object.entries(bots)) {
        const log = audit(AuditLogEvent.MemberKick);
        log.entries.first().target.id = id;
        bot.guild.fetchAuditLogs = vi.fn(name === sees ? async () => log : denied);
        bot.guild.bans = { fetch: vi.fn(denied) };
      }
      const gone = (bot) => ({ id, guild: bot.guild, client: bot.client, user: { id, username: "ana" }, partial: false, roles: { cache: new Map([[ROLE, { id: ROLE, managed: false }]]) } });
      await Promise.all([guildMemberRemove.execute(gone(bots.brand)), guildMemberRemove.execute(gone(bots.main))]);
      const rows = texts(bots.main, bots.brand);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatch(/77/); // кой го е изгонил
      expect(apiPost.mock.calls.filter(([u]) => u.includes("member-roles"))).toEqual([]);
    }
  });

  it("изтрито съобщение: един ред, и то с текста, макар ботът без него да чуе пръв", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { main, brand } = twoBots();
      for (const b of [main, brand]) b.guild.fetchAuditLogs = vi.fn(async () => audit());
      const base = (b, over) => ({ id: `m${freshUser()}`, guild: b.guild, client: b.client, channelId: "555555555555555555", attachments: new Map(), ...over });
      const partial = base(brand, { partial: true, author: null, content: null });
      const full = base(main, { id: partial.id, partial: false, author: { id: USER, username: "ana", bot: false }, content: "ТЕКСТЪТ" });
      const all = Promise.all([messageDelete.execute(partial), messageDelete.execute(full)]);
      await vi.advanceTimersByTimeAsync(5000);
      await all;
      const rows = texts(main, brand);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toContain("ТЕКСТЪТ");
    } finally { vi.useRealTimers(); }
  });

  it("единият бот е видял повече събития и е излязъл → другият не губи следващите", () => {
    const key = `k${freshUser()}`, t0 = 1_000_000;
    for (let i = 0; i < 3; i++) firstSeenBy(key, "A", t0 + i);
    expect(firstSeenBy(key, "B", t0 + 3)).toBe(false); // същото събитие
    expect(firstSeenBy(key, "B", t0 + 30_000)).toBe(true); // A мълчи отдавна → ново събитие
    expect(firstSeenBy(key, "B", t0 + 50_000)).toBe(true);
    expect(firstSeenBy(key, "A", t0 + 50_010)).toBe(false); // A се върна и чу същото
  });
});

describe("Д18.16 — приветствието при два бота", () => {
  const member = (bot, id) => ({ id, guild: bot.guild, client: bot.client, joinedTimestamp: 1, roles: { cache: new Map(), add: vi.fn() },
    user: { id, username: "ana", tag: "ana", bot: false, displayAvatarURL: () => "https://x/a.png" } });
  beforeEach(() => { apiGet.mockImplementation(async (url) => ({ data: url.endsWith("/event-log") ? { enabled: false }
    : { welcomerEnabled: true, welcomerChannelId: LOG, welcomerMessage: "Hi {user}", language: "en" } })); });

  it("новият член вижда едно приветствие", async () => {
    const { main, brand } = twoBots();
    const id = freshUser();
    await Promise.all([guildMemberAdd.execute(member(main, id)), guildMemberAdd.execute(member(brand, id))]);
    expect(main.send.mock.calls.length + brand.send.mock.calls.length).toBe(1);
  });
  it("първият бот няма права в канала → приветства вторият", async () => {
    const { main, brand } = twoBots({ writes: false });
    const id = freshUser();
    await guildMemberAdd.execute(member(main, id));
    await guildMemberAdd.execute(member(brand, id));
    expect(main.send).not.toHaveBeenCalled();
    expect(brand.send).toHaveBeenCalledTimes(1);
  });
});

describe("Д18.17 — роли в сезона при два бота", () => {
  const args = { serverId: SID, userId: USER, roleId: ROLE };
  it("членът не може да се прочете заради срив → „опитай пак“, не „свършено“", async () => {
    const { client } = botIn("1", { memberFetch: vi.fn(async () => { throw Object.assign(new Error("503"), { status: 503 }); }) });
    setMainClient(client);
    expect((await expireTempRole(client, args)).ok).toBe(false);
  });
  it("човекът е напуснал сървъра → няма какво да се маха", async () => {
    for (const code of [10007, 10013]) {
      const { client } = botIn("1", { memberFetch: vi.fn(async () => { throw Object.assign(new Error("gone"), { code }); }) });
      setMainClient(client);
      expect((await expireTempRole(client, args)).ok).toBe(true);
    }
  });
  // 3.22.1: „ботът е изваден“ вече не значи „ролята е свалена“ — покупката чака (и пада, щом ботът се върне).
  it("сървърът не може да се прочете заради срив → „опитай пак“; ботът е изваден → казва го", async () => {
    for (const [err, code] of [[{ status: 503 }, "UNAVAILABLE"], [{ code: 10004 }, "BOT_NOT_IN_SERVER"], [{ code: 50001 }, "BOT_NOT_IN_SERVER"]]) {
      const { client } = botIn("1", { guildFetch: vi.fn(async () => { throw Object.assign(new Error("x"), err); }) });
      client.guilds.cache.clear();
      setMainClient(client);
      expect(await expireTempRole(client, args)).toEqual({ ok: false, code });
    }
  });
  it("ролята я маха ботът, който може — не първият в списъка", async () => {
    for (const weak of [{ perms: () => false }, { roleTop: 1 }]) {
      const { main, brand } = twoBots({}, weak);
      expect(await expireTempRole(main.client, args)).toEqual({ ok: true });
      expect(main.memberRoles.remove).toHaveBeenCalledTimes(1);
      expect(brand.memberRoles.remove).not.toHaveBeenCalled();
    }
  });
  it("ролята за ниво я дава ботът, който може", async () => {
    for (const weak of [{ perms: () => false }, { roleTop: 1 }]) {
      const { main, brand } = twoBots({}, weak);
      main.memberRoles.cache.clear(); brand.memberRoles.cache.clear();
      await game.applyLevelUp(main.client, SID, { userId: USER, level: 5, roleIds: [ROLE] }, null, false);
      expect(main.memberRoles.add).toHaveBeenCalledTimes(1);
      expect(brand.memberRoles.add).not.toHaveBeenCalled();
    }
  });
  it("паметта за охлаждане не расте вечно", () => {
    const { cooldown, spawnState, prune } = game.__test;
    const now = Date.now();
    cooldown.set("s:old", now - 2 * 3600_000); cooldown.set("s:new", now);
    spawnState.set("old", { events: 1, lastAttemptAt: 0, lastEventAt: now - 25 * 3600_000 });
    spawnState.set("new", { events: 1, lastAttemptAt: 0, lastEventAt: now });
    prune(now);
    expect([...cooldown.keys()].filter((k) => k.startsWith("s:"))).toEqual(["s:new"]);
    expect(spawnState.has("old")).toBe(false);
    expect(spawnState.has("new")).toBe(true);
    cooldown.delete("s:new"); spawnState.delete("new");
  });
});

describe("Д18.15 — каналът-стръв при два бота", () => {
  const TRAP = "555555555555555555";
  const ban = PermissionFlagsBits.BanMembers;
  const message = (bot, id, { canBan }) => ({
    guildId: SID, channelId: TRAP, guild: bot.guild, client: bot.client,
    member: { permissions: { any: () => false }, bannable: canBan, moderatable: canBan }, author: { id, tag: "spam", bot: false, createdTimestamp: 1, send: vi.fn(async () => {}) },
    delete: vi.fn(async () => {}), channel: { messages: { fetch: vi.fn(async () => null) } },
  });
  beforeEach(() => {
    bait.__test.cache.clear(); bait.__test.handled.clear(); bait.__test.resetDm();
    apiGet.mockResolvedValue({ data: { enabled: true, channelId: TRAP, action: "ban", logChannelId: LOG, dmUser: false, caughtCount: 0 } });
  });
  it("първият бот няма право да изважда → изважда вторият", async () => {
    const { main, brand } = twoBots({ perms: (p) => p !== ban });
    const id = freshUser();
    expect(await bait.onBaitMessage(message(main, id, { canBan: false }))).toBe(true);
    expect(await bait.onBaitMessage(message(brand, id, { canBan: true }))).toBe(true);
    expect(main.guild.members.ban).not.toHaveBeenCalled();
    expect(brand.guild.members.ban).toHaveBeenCalledTimes(1);
  });
  it("и двата могат → едно действие; и двата не могат → едно предупреждение", async () => {
    const both = twoBots();
    const a = freshUser();
    await bait.onBaitMessage(message(both.main, a, { canBan: true }));
    await bait.onBaitMessage(message(both.brand, a, { canBan: true }));
    expect(both.main.guild.members.ban.mock.calls.length + both.brand.guild.members.ban.mock.calls.length).toBe(1);

    const none = twoBots({ perms: () => false }, { perms: () => false });
    const b = freshUser();
    await bait.onBaitMessage(message(none.main, b, { canBan: false }));
    await bait.onBaitMessage(message(none.brand, b, { canBan: false }));
    expect(none.main.send.mock.calls.length + none.brand.send.mock.calls.length).toBe(1);
  });
});

describe("Д18.18 — блокиран човек пак може да види и изтрие данните си", () => {
  const command = (commandName) => {
    const execute = vi.fn(async () => {});
    const i = { id: "i", user: { id: freshUser() }, commandName, locale: "en-US", guildId: SID, client: { commands: new Map([[commandName, { execute }]]) },
      isChatInputCommand: () => true, isContextMenuCommand: () => false, reply: vi.fn(async () => {}) };
    return { i, execute };
  };
  beforeEach(() => blocked.mockResolvedValue(true));
  it("/privacy минава; другите команди остават спрени", async () => {
    const p = command("privacy");
    await interactionCreate.execute(p.i);
    expect(p.execute).toHaveBeenCalledTimes(1);
    expect(p.i.reply).not.toHaveBeenCalled();
    const o = command("ticket");
    await interactionCreate.execute(o.i);
    expect(o.execute).not.toHaveBeenCalled();
    expect(o.i.reply).toHaveBeenCalledTimes(1);
  });
});
