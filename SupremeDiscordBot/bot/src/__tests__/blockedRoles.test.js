// bot/src/__tests__/blockedRoles.test.js
// Забранени роли във вратата на формата и затворен тикет само за екипа
// (docs/BLOCKED_ROLES_SPEC.md, В1–В6 и З1–З6).
import { describe, it, expect, vi, beforeEach } from "vitest";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn(), patch = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: (...a) => patch(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { checkAccessGate, formGateSettings } = await import("../utils/accessGate.js");
const { t } = await import("../i18n/index.js");
const ic = await import("../events/interactionCreate.js");
const { createTicketFromPanel } = ic;
const handler = ic.default;
const applyCmd = (await import("../commands/apply.js")).default;
const newCmd = (await import("../commands/new.js")).default;
const { finalizeTicketClose, reopenTicketChannel } = await import("../utils/ticketLifecycle.js");

const GUILD = "111111111111111111", USER = "222222222222222222", BOT = "999999999999999999";
const BAN = "333333333333333330", NEED = "333333333333333331", SUPPORT = "333333333333333332", OBS = "333333333333333333";
const OTHER = "444444444444444441", STAFF = "444444444444444442", WATCHER = "444444444444444443", MOD = "444444444444444444", GONE = "444444444444444445";

const FORBIDDEN_EN = t("verify.gateForbidden", "en");
const MISSING_EN = t("verify.gateBlocked", "en");

beforeEach(() => { vi.clearAllMocks(); });

const memberWith = (roleIds = [], perms = []) => ({
  roles: { cache: new Map(roleIds.map((r) => [r, { id: r }])) },
  permissions: { has: (p) => perms.includes(p) },
});
const said = (i) => [...i.reply.mock.calls, ...i.editReply.mock.calls].map((c) => JSON.stringify(c[0])).join(" ");

describe("В1 — правилото на вратата", () => {
  it("преводите съществуват (не връщат ключа)", () => {
    expect(FORBIDDEN_EN).not.toBe("verify.gateForbidden");
    expect(t("verify.gateForbidden", "bg")).not.toBe(FORBIDDEN_EN);
  });
  it("празни списъци → минава", () => {
    expect(checkAccessGate({ member: memberWith([BAN]), settings: {}, lang: "en" })).toEqual({ allowed: true });
    expect(checkAccessGate({ member: memberWith(), settings: null, lang: "en" })).toEqual({ allowed: true });
  });
  it("забранена роля → отказ, дори с всички задължителни", () => {
    const r = checkAccessGate({ member: memberWith([BAN, NEED]), settings: { blockedRoleIds: [BAN], requireVerifiedRoleIds: [NEED] }, lang: "en" });
    expect(r).toMatchObject({ allowed: false, reason: "blocked", message: FORBIDDEN_EN });
  });
  it("липсваща задължителна → отказ „missing“", () => {
    const r = checkAccessGate({ member: memberWith(), settings: { blockedRoleIds: [BAN], requireVerifiedRoleIds: [NEED] }, lang: "en" });
    expect(r).toMatchObject({ allowed: false, reason: "missing", message: MISSING_EN, missing: [NEED] });
  });
  it("с задължителната и без забранена → минава", () => {
    expect(checkAccessGate({ member: memberWith([NEED]), settings: { blockedRoleIds: [BAN], requireVerifiedRoleIds: [NEED] }, lang: "en" }).allowed).toBe(true);
  });
  it("своето съобщение побеждава подразбирането и в двата случая", () => {
    const settings = { blockedRoleIds: [BAN], requireVerifiedRoleIds: [NEED], verificationDeniedMessage: "Не може." };
    expect(checkAccessGate({ member: memberWith([BAN, NEED]), settings, lang: "en" }).message).toBe("Не може.");
    expect(checkAccessGate({ member: memberWith(), settings, lang: "en" }).message).toBe("Не може.");
  });
  it("formGateSettings: формата без ticketSettings (стар бекенд) → празна врата", () => {
    expect(formGateSettings({ id: "f1" })).toEqual({});
    expect(formGateSettings({ id: "f1", ticketSettings: { blockedRoleIds: [BAN] } })).toEqual({ blockedRoleIds: [BAN] });
  });
});

function componentInteraction(customId, roleIds = [], over = {}) {
  return {
    customId, guildId: GUILD, channelId: "c1", locale: "en", id: `i${Math.random()}`,
    user: { id: USER, username: "bob", tag: "bob", createDM: vi.fn(async () => { throw new Error("no dm in test"); }) },
    member: memberWith(roleIds),
    guild: { id: GUILD, roles: { cache: new Map() } },
    client: {},
    isChatInputCommand: () => false, isContextMenuCommand: () => false, isAutocomplete: () => false,
    isButton: () => true, isStringSelectMenu: () => false, isRoleSelectMenu: () => false, isChannelSelectMenu: () => false,
    isModalSubmit: () => false, isMessageComponent: () => true,
    reply: vi.fn(async () => {}), deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}),
    showModal: vi.fn(async () => {}),
    ...over,
  };
}

const questions = [{ id: "q1", label: "Q", type: "SHORT_TEXT", order: 0 }];
const panelWithForm = (id, ticketSettings, form = {}) => ({
  id, serverId: GUILD, name: "Поддръжка", requireVerifiedRoleIds: [], supportRoleIds: [],
  buttons: [{ id: "b1", formId: "f1", form: { id: "f1", name: "Report", isApplication: false, questions, ticketSettings, ...form } }],
});

describe("В2 — бутон на панел с форма", () => {
  it("член със забранена роля → нито модал, нито DM; отговор с отказа", async () => {
    get.mockImplementation(async (url) => (String(url).includes("/bot/panel/") ? { data: panelWithForm("pb1", { blockedRoleIds: [BAN] }) } : { data: { blacklisted: false } }));
    const i = componentInteraction("panel_button:pb1:b1", [BAN]);
    await handler.execute(i);
    expect(i.showModal).not.toHaveBeenCalled();
    expect(i.user.createDM).not.toHaveBeenCalled();
    expect(said(i)).toContain(FORBIDDEN_EN.slice(2, 30));
  });
  it("без забранената роля → модалът се показва", async () => {
    get.mockImplementation(async (url) => (String(url).includes("/bot/panel/") ? { data: panelWithForm("pb2", { blockedRoleIds: [BAN] }) } : { data: { blacklisted: false } }));
    const i = componentInteraction("panel_button:pb2:b1", [NEED]);
    await handler.execute(i);
    expect(i.showModal).toHaveBeenCalledTimes(1);
  });
});

describe("В3 — изпратен модал", () => {
  it("член със забранена роля → няма тикет", async () => {
    get.mockImplementation(async (url) => (String(url).includes("/bot/panel/") ? { data: panelWithForm("pm1", { blockedRoleIds: [BAN] }) } : { data: { blacklisted: false } }));
    const i = componentInteraction("form_modal:pm1:b1:f1", [BAN], {
      isButton: () => false, isMessageComponent: () => false, isModalSubmit: () => true,
      fields: { getTextInputValue: () => "отговор" },
    });
    await handler.execute(i);
    expect(post.mock.calls.find(([u]) => u === "/bot/ticket/create")).toBeUndefined();
    expect(said(i)).toContain(FORBIDDEN_EN.slice(2, 30));
  });
});

const serverWith = (form) => ({ id: GUILD, isPremium: false, panels: [], forms: [form] });

describe("В4 — бутон от /form spawn и /apply", () => {
  const appForm = (ticketSettings, qs = questions) => ({ id: "f9", name: "Staff application", isApplication: true, questions: qs, ticketSettings });

  it("form_direct: забранена роля → отказ преди DM сесията", async () => {
    get.mockImplementation(async (url) => (String(url).includes(`/bot/server/${GUILD}`) ? { data: serverWith(appForm({ blockedRoleIds: [BAN] })) } : { data: { blacklisted: false } }));
    const i = componentInteraction("form_direct:f9", [BAN]);
    await handler.execute(i);
    expect(said(i)).toContain(FORBIDDEN_EN.slice(2, 30));
    expect(said(i)).not.toContain(t("form.dmCheck", "en").slice(2, 20));
    expect(i.user.createDM).not.toHaveBeenCalled();
  });
  it("form_direct: липсваща задължителна роля → отказ (досега изобщо не се проверяваше)", async () => {
    get.mockImplementation(async (url) => (String(url).includes(`/bot/server/${GUILD}`) ? { data: serverWith(appForm({ requireVerifiedRoleIds: [NEED] })) } : { data: { blacklisted: false } }));
    const i = componentInteraction("form_direct:f9", []);
    await handler.execute(i);
    expect(said(i)).toContain(MISSING_EN.slice(2, 30));
  });
  it("form_direct: позволен член → към формата", async () => {
    get.mockImplementation(async (url) => (String(url).includes(`/bot/server/${GUILD}`) ? { data: serverWith(appForm({ blockedRoleIds: [BAN] }, [])) } : { data: { blacklisted: false } }));
    const i = componentInteraction("form_direct:f9", [NEED]);
    await handler.execute(i);
    expect(said(i)).toContain(t("form.dmCheck", "en").slice(2, 20));
  });

  const applyInteraction = (roleIds) => ({
    guildId: GUILD, locale: "en", user: { id: USER, username: "bob", createDM: vi.fn(async () => { throw new Error("no dm"); }) },
    member: memberWith(roleIds),
    options: { getString: () => "f9" },
    deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}), reply: vi.fn(async () => {}),
  });
  it("/apply: забранена роля → отказ преди DM сесията", async () => {
    get.mockResolvedValue({ data: serverWith(appForm({ blockedRoleIds: [BAN] })) });
    const i = applyInteraction([BAN]);
    await applyCmd.execute(i);
    expect(said(i)).toContain(FORBIDDEN_EN.slice(2, 30));
    expect(i.user.createDM).not.toHaveBeenCalled();
  });
  it("/apply: липсваща задължителна роля → отказ", async () => {
    get.mockResolvedValue({ data: serverWith(appForm({ requireVerifiedRoleIds: [NEED], verificationDeniedMessage: "Първо #verify" })) });
    const i = applyInteraction([]);
    await applyCmd.execute(i);
    expect(said(i)).toContain("Първо #verify");
  });
});

describe("В5 — /new към панел само с една форма", () => {
  it("вратата е на формата, не на панела", async () => {
    const panel = panelWithForm("pn1", { blockedRoleIds: [BAN] });
    get.mockImplementation(async (url) => {
      if (String(url).includes("/panels")) return { data: [{ id: "pn1", name: "Поддръжка" }] };
      if (String(url).includes("/bot/panel/")) return { data: panel };
      return { data: {} };
    });
    const i = {
      options: { getString: () => null, getUser: () => null },
      deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}), reply: vi.fn(async () => {}),
      locale: "en", guildId: GUILD, user: { id: `u${Math.random()}`, createDM: vi.fn(async () => { throw new Error("no dm"); }) },
      member: memberWith([BAN]), guild: { id: GUILD },
    };
    await newCmd.execute(i);
    expect(said(i)).toContain(FORBIDDEN_EN.slice(2, 30));
    expect(i.user.createDM).not.toHaveBeenCalled();
  });
});

describe("В6 — createTicketFromPanel (последната проверка)", () => {
  it("член със забранена роля → отказ, без канал и без запис", async () => {
    const create = vi.fn();
    const guild = { id: GUILD, name: "G", memberCount: 5, channels: { create, cache: new Map() }, roles: { cache: new Map() } };
    get.mockResolvedValue({ data: { allowed: true } });
    const interaction = { guild, guildId: GUILD, user: { id: USER, username: "bob", tag: "bob" }, locale: "en", editReply: vi.fn(async () => {}), member: memberWith([BAN]) };
    const r = await createTicketFromPanel(interaction, { id: "p1", name: "P", supportRoleIds: [], blockedRoleIds: [BAN], formId: "f1" }, null);
    expect(r?.ok).toBe(false);
    expect(create).not.toHaveBeenCalled();
    expect(post.mock.calls.find(([u]) => u === "/bot/ticket/create")).toBeUndefined();
    expect(JSON.stringify(interaction.editReply.mock.calls)).toContain(FORBIDDEN_EN.slice(2, 30));
  });
});

// ─── Затваряне ──────────────────────────────────────────────────────────────

function closeGuild(members) {
  const cache = new Map(Object.entries(members));
  return {
    id: GUILD, name: "G", memberCount: 9,
    channels: { cache: new Map(), fetch: vi.fn(async () => null) },
    members: { cache, fetch: vi.fn(async (id) => { if (cache.has(id)) return cache.get(id); throw Object.assign(new Error("Unknown Member"), { code: 10007 }); }), me: null },
  };
}
const closeClient = { user: { id: BOT }, users: { fetch: vi.fn(async () => null) } };
const staffPanel = { name: "Поддръжка", counterPadding: 4, supportRoleIds: [SUPPORT], observerRoleIds: [OBS] };

function overwritesChannel(entries, order) {
  // Личният запис е като след /ticket add: човекът вижда канала (Discord винаги връща и двете полета).
  const cache = new Map(entries.map(([id, type]) => [id, { id, type, allow: { has: () => type === 1 }, deny: { has: () => false } }]));
  return {
    id: "ch1", guildId: GUILD, name: "ticket-0001", isThread: () => false, parent: { id: "open" },
    setParent: vi.fn(async () => {}),
    permissionOverwrites: {
      cache,
      edit: vi.fn(async (id, opts) => { order?.push(`edit:${id}`); return opts; }),
      create: vi.fn(), delete: vi.fn(),
    },
    messages: { fetch: vi.fn(async () => new Map()) },
    send: vi.fn(async () => { order?.push("send"); return {}; }),
  };
}

const membersFixture = () => ({
  [USER]: memberWith([]),
  [OTHER]: memberWith([]),
  [STAFF]: memberWith([SUPPORT]),
  [WATCHER]: memberWith([OBS]),
  [MOD]: memberWith([], ["ManageGuild"]),
});

describe("З1–З3, З5 — затваряне на канал", () => {
  const ticket = { id: "t1", number: 1, creatorId: USER, channelId: "ch1" };

  it("създателят без роля губи достъпа ПРЕДИ съобщението „Ticket Closed“; с тип „потребител“", async () => {
    const order = [];
    const ch = overwritesChannel([[GUILD, 0], [USER, 1], [SUPPORT, 0]], order);
    await finalizeTicketClose(closeClient, { guild: closeGuild(membersFixture()), channel: ch, ticket, panel: staffPanel, closedById: STAFF, lang: "en" });
    const call = ch.permissionOverwrites.edit.mock.calls.find(([id]) => id === USER);
    expect(call[1]).toMatchObject({ ViewChannel: false, SendMessages: false });
    expect(call[2]).toMatchObject({ type: 1 });
    expect(order.indexOf(`edit:${USER}`)).toBeLessThan(order.indexOf("send"));
    expect(ch.permissionOverwrites.edit.mock.calls.map(([id]) => id)).not.toContain(SUPPORT);
    expect(ch.permissionOverwrites.edit.mock.calls.map(([id]) => id)).not.toContain(GUILD);
  });

  it("З2: добавен без роля и излязъл от сървъра → скрити; поддръжка, наблюдател, „Управление на сървъра“ и ботът → не", async () => {
    const ch = overwritesChannel([[GUILD, 0], [USER, 1], [OTHER, 1], [STAFF, 1], [WATCHER, 1], [MOD, 1], [GONE, 1], [BOT, 1]]);
    await finalizeTicketClose(closeClient, { guild: closeGuild(membersFixture()), channel: ch, ticket, panel: staffPanel, lang: "en" });
    const hidden = ch.permissionOverwrites.edit.mock.calls.filter(([, o]) => o.ViewChannel === false).map(([id]) => id).sort();
    expect(hidden).toEqual([USER, OTHER, GONE].sort());
    const touched = ch.permissionOverwrites.edit.mock.calls.map(([id]) => id);
    for (const id of [STAFF, WATCHER, MOD, BOT]) expect(touched).not.toContain(id);
  });

  it("З3: създател от екипа → само не пише", async () => {
    const ch = overwritesChannel([[USER, 1]]);
    const members = { ...membersFixture(), [USER]: memberWith([SUPPORT]) };
    await finalizeTicketClose(closeClient, { guild: closeGuild(members), channel: ch, ticket, panel: staffPanel, lang: "en" });
    const call = ch.permissionOverwrites.edit.mock.calls.find(([id]) => id === USER);
    expect(call[1]).toEqual({ SendMessages: false });
  });

  it("З5: без кеш на записите → само създателят, без грешка", async () => {
    const ch = overwritesChannel([]);
    delete ch.permissionOverwrites.cache;
    const r = await finalizeTicketClose(closeClient, { guild: closeGuild(membersFixture()), channel: ch, ticket, panel: staffPanel, lang: "en" });
    expect(ch.permissionOverwrites.edit.mock.calls.map(([id]) => id)).toEqual([USER]);
    expect(r.warnings).not.toContain("permissions");
  });

  it("провал на скриването → предупреждение, съобщението пак излиза", async () => {
    const ch = overwritesChannel([[USER, 1]]);
    ch.permissionOverwrites.edit.mockRejectedValue(Object.assign(new Error("Missing Permissions"), { code: 50013 }));
    const r = await finalizeTicketClose(closeClient, { guild: closeGuild(membersFixture()), channel: ch, ticket, panel: staffPanel, lang: "en" });
    expect(r.warnings).toContain("permissions");
    expect(ch.send).toHaveBeenCalled();
  });
});

describe("З4 — затваряне на нишка", () => {
  it("членовете извън екипа се махат преди съобщението и заключването; ботът остава", async () => {
    const order = [];
    const ids = [USER, OTHER, STAFF, BOT];
    const th = {
      id: "th1", guildId: GUILD, isThread: () => true,
      members: {
        add: vi.fn(),
        fetch: vi.fn(async () => new Map(ids.map((id) => [id, { id }]))),
        remove: vi.fn(async (id) => { order.push(`remove:${id}`); return id; }),
      },
      messages: { fetch: vi.fn(async () => new Map()) },
      send: vi.fn(async () => { order.push("send"); return {}; }),
      setLocked: vi.fn(async () => { order.push("lock"); }),
      setArchived: vi.fn(async () => {}),
    };
    await finalizeTicketClose(closeClient, { guild: closeGuild(membersFixture()), channel: th, ticket: { id: "t1", number: 1, creatorId: USER }, panel: staffPanel, lang: "en" });
    expect(th.members.remove.mock.calls.map(([id]) => id).sort()).toEqual([USER, OTHER].sort());
    expect(order.indexOf(`remove:${USER}`)).toBeLessThan(order.indexOf("send"));
    expect(order.indexOf("send")).toBeLessThan(order.indexOf("lock"));
  });
});

describe("З6 — отваряне наново", () => {
  it("канал: създателят и скритите потребители виждат и пишат пак; ролите и ботът не се пипат", async () => {
    const ch = overwritesChannel([]);
    const deny = (id) => ({ id, type: 1, deny: { has: (f) => f === 1024n || f === 2048n } }); // затварянето: „вижда“ + „пише“
    ch.permissionOverwrites.cache = new Map([
      [USER, deny(USER)],
      [OTHER, deny(OTHER)],
      [STAFF, { id: STAFF, type: 1, deny: { has: () => false } }],
      [BOT, deny(BOT)],
      [SUPPORT, { id: SUPPORT, type: 0, deny: { has: () => false } }],
    ]);
    ch.client = { user: { id: BOT } };
    await reopenTicketChannel(ch, staffPanel, { id: "t1", creatorId: USER });
    const restored = ch.permissionOverwrites.edit.mock.calls.filter(([, o]) => o.ViewChannel === true).map(([id]) => id).sort();
    expect(restored).toEqual([USER, OTHER].sort());
    for (const [, o, opts] of ch.permissionOverwrites.edit.mock.calls) {
      expect(o).toMatchObject({ SendMessages: true });
      expect(opts).toMatchObject({ type: 1 });
    }
  });
  it("нишка: създателят се добавя отново", async () => {
    const th = { isThread: () => true, setArchived: vi.fn(async () => {}), setLocked: vi.fn(async () => {}), members: { add: vi.fn(async () => {}) }, messages: { fetch: vi.fn(async () => new Map()) } };
    await reopenTicketChannel(th, staffPanel, { id: "t1", creatorId: USER });
    expect(th.members.add).toHaveBeenCalledWith(USER);
  });
});

// ─── Дневникът на тикета: името на канала, не връзка (3.12.0) ───────────────
// Собственикът (снимка „🔒 Ticket CLOSE · #0005 / Channel: # unknown“): „you have to put
// the ticket channel name instead of tagging the channel … For example Ticket
// other-testerinodriverino24 delete - #XXXX“.
const { logTicketEvent } = await import("../utils/ticketLog.js");
describe("Дневник — името на канала вместо <#id>", () => {
  const logGuild = (sent) => ({ channels: { cache: new Map([["log1", { send: vi.fn(async (m) => { sent.push(m); }) }]]), fetch: vi.fn() } });
  const deleted = { id: "555555555555555555", name: "other-testerinodriverino24", toString: () => "<#555555555555555555>" };

  it("заглавието е „Ticket <име> <действие> - #номер“ и в текста няма връзка към канала", async () => {
    const sent = [];
    await logTicketEvent(logGuild(sent), "log1", "DELETE", { ticketNumber: 24, padding: 4, channel: deleted, actor: { id: STAFF } });
    const e = sent[0].embeds[0];
    expect(e.title).toBe("🗑️ Ticket other-testerinodriverino24 delete - #0024");
    expect(JSON.stringify(e)).not.toContain("<#");
  });
  it("всички действия ползват името (OPEN, CLAIM, CLOSE, REOPEN)", async () => {
    for (const ev of ["OPEN", "CLAIM", "CLOSE", "REOPEN"]) {
      const sent = [];
      await logTicketEvent(logGuild(sent), "log1", ev, { ticketNumber: 5, channel: deleted, user: { id: USER } });
      expect(sent[0].embeds[0].title).toContain(`Ticket other-testerinodriverino24 ${ev.toLowerCase()} - #0005`);
      expect(JSON.stringify(sent[0])).not.toContain("<#");
    }
  });
  it("без канал (вече изтрит преди затварянето) → само номерът, без „unknown“", async () => {
    const sent = [];
    await logTicketEvent(logGuild(sent), "log1", "CLOSE", { ticketNumber: 5, channel: null, user: { id: USER } });
    expect(sent[0].embeds[0].title).toBe("🔒 Ticket close - #0005");
  });
});

// ─── Ревю на 3.12 (Кодаджията, Дискорджията) — регресии ─────────────────────
const { submitFormAnswers, rejectionText } = await import("../utils/formSession.js");

describe("В1б — без член вратата не пуска", () => {
  it("зададена врата и липсващ член → отказ; без врата → минава", () => {
    expect(checkAccessGate({ member: null, settings: { blockedRoleIds: [BAN] }, lang: "en" }).allowed).toBe(false);
    expect(checkAccessGate({ member: undefined, settings: { requireVerifiedRoleIds: [NEED] }, lang: "en" }).allowed).toBe(false);
    expect(checkAccessGate({ member: null, settings: {}, lang: "en" }).allowed).toBe(true);
  });
});

describe("В7 — контекстното меню „Create ticket from message“", () => {
  const ctxInteraction = (roleIds) => ({
    id: `ctx${Math.random()}`, guildId: GUILD, channelId: "c1", locale: "en",
    user: { id: `u${Math.random()}`, username: "bob", tag: "bob", createDM: vi.fn(async () => { throw new Error("no dm"); }) },
    member: memberWith(roleIds),
    guild: { id: GUILD, name: "G", memberCount: 5, roles: { cache: new Map() }, channels: { create: vi.fn(), cache: new Map() } },
    client: {},
    targetMessage: { author: { tag: "eve" }, content: "помощ" },
    deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}), reply: vi.fn(async () => {}),
  });
  const mockPanels = (summaries, panelsById) => get.mockImplementation(async (url) => {
    const u = String(url);
    if (u.endsWith("/panels")) return { data: summaries };
    const m = u.match(/\/bot\/panel\/([^/?]+)/);
    if (m) {
      if (panelsById[m[1]]) return { data: panelsById[m[1]] };
      throw Object.assign(new Error("Not found"), { response: { status: 404, data: { error: "Panel not found" } } });
    }
    return { data: { blacklisted: false, allowed: true } };
  });
  const ticketCreated = () => post.mock.calls.find(([u]) => u === "/bot/ticket/create");

  it("един панел само с форма + забранена роля → отказ, без тикет и без DM", async () => {
    mockPanels([{ id: "pc1", name: "Поддръжка" }], { pc1: panelWithForm("pc1", { blockedRoleIds: [BAN] }) });
    const i = ctxInteraction([BAN]);
    await ic.handleCreateTicketFromMessageContextMenu(i);
    expect(said(i)).toContain(FORBIDDEN_EN.slice(2, 30));
    expect(ticketCreated()).toBeUndefined();
    expect(i.guild.channels.create).not.toHaveBeenCalled();
    expect(i.user.createDM).not.toHaveBeenCalled();
  });
  it("позволен член → формата (DM сесия), не тикет без отговорите", async () => {
    mockPanels([{ id: "pc2", name: "Поддръжка" }], { pc2: panelWithForm("pc2", { blockedRoleIds: [BAN] }) });
    const i = ctxInteraction([NEED]);
    await ic.handleCreateTicketFromMessageContextMenu(i);
    expect(said(i)).toContain(t("form.dmCheck", "en").slice(2, 20));
    expect(ticketCreated()).toBeUndefined();
    expect(i.guild.channels.create).not.toHaveBeenCalled();
  });
  it("панел с две различни форми → към бутона на панела", async () => {
    const p = panelWithForm("pc3", {});
    p.buttons.push({ id: "b2", formId: "f2", form: { id: "f2", name: "Other", isApplication: false, questions, ticketSettings: {} } });
    mockPanels([{ id: "pc3", name: "Поддръжка" }], { pc3: p });
    const i = ctxInteraction([]);
    await ic.handleCreateTicketFromMessageContextMenu(i);
    expect(said(i)).toContain(t("tkt.useButtonForForm", "en").slice(2, 30));
    expect(ticketCreated()).toBeUndefined();
  });
  it("грешка при зареждане на панела → отказ, не тикет по обобщението без бутоните", async () => {
    mockPanels([{ id: "pc4", name: "Поддръжка" }], {});
    const i = ctxInteraction([]);
    await ic.handleCreateTicketFromMessageContextMenu(i);
    expect(ticketCreated()).toBeUndefined();
    expect(i.guild.channels.create).not.toHaveBeenCalled();
  });
  it("избор на панел (сървър с няколко панела) → същата врата", async () => {
    mockPanels([{ id: "pc5", name: "A" }, { id: "pc6", name: "B" }], { pc5: panelWithForm("pc5", { blockedRoleIds: [BAN] }) });
    const first = ctxInteraction([BAN]);
    await ic.handleCreateTicketFromMessageContextMenu(first);
    const pick = componentInteraction(`ctxticket_panel:${first.id}`, [BAN], {
      isButton: () => false, isStringSelectMenu: () => true, values: ["pc5"],
      deferUpdate: vi.fn(async () => {}), update: vi.fn(async () => {}),
      guild: first.guild,
    });
    await handler.execute(pick);
    expect(said(pick)).toContain(FORBIDDEN_EN.slice(2, 30));
    expect(ticketCreated()).toBeUndefined();
    expect(first.guild.channels.create).not.toHaveBeenCalled();
  });
});

describe("В8 — кандидатура: вратата пак при подаване", () => {
  const appSession = (ticketSettings) => ({
    form: { id: "f9", name: "Staff application", isApplication: true, ticketSettings },
    panel: { id: null }, questions, answers: { q1: "a" }, userId: USER, guildId: GUILD, lang: "en",
  });
  const appClient = (member) => {
    const guild = { id: GUILD, members: { cache: new Map(), fetch: vi.fn(async () => member) }, channels: { fetch: vi.fn(async () => null) } };
    return { guild, client: { guilds: { cache: new Map([[GUILD, guild]]) }, users: { fetch: vi.fn(async () => ({ id: USER })) } } };
  };
  it("получил забранена роля по време на DM сесията → не се подава, причината стига до човека", async () => {
    const { client } = appClient(memberWith([BAN]));
    const r = await submitFormAnswers(client, appSession({ blockedRoleIds: [BAN] }));
    expect(r.ok).toBe(false);
    expect(rejectionText(r, "en")).toContain(FORBIDDEN_EN.slice(2, 30));
    expect(post.mock.calls.find(([u]) => u === "/bot/application/submit")).toBeUndefined();
  });
  it("напуснал сървъра (няма член) при зададена врата → не се подава", async () => {
    const { client, guild } = appClient(null);
    guild.members.fetch.mockRejectedValue(Object.assign(new Error("Unknown Member"), { code: 10007 }));
    const r = await submitFormAnswers(client, appSession({ requireVerifiedRoleIds: [NEED] }));
    expect(r.ok).toBe(false);
    expect(post.mock.calls.find(([u]) => u === "/bot/application/submit")).toBeUndefined();
  });
  it("без врата → без излишно взимане на члена; подаването тръгва", async () => {
    const { client, guild } = appClient(memberWith([]));
    post.mockResolvedValue({ data: { id: "a1" } });
    get.mockResolvedValue({ data: {} });
    await submitFormAnswers(client, appSession({}));
    expect(guild.members.fetch).not.toHaveBeenCalled();
    expect(post.mock.calls.find(([u]) => u === "/bot/application/submit")).toBeDefined();
  });
});

describe("З7 — затваряне: дупките от ревюто", () => {
  const ticket = { id: "t1", number: 1, creatorId: USER, channelId: "ch1" };

  it("нишка, вече архивирана → разархивира се ПРЕДИ махането на членовете", async () => {
    const order = [];
    const th = {
      id: "th2", guildId: GUILD, isThread: () => true, archived: true,
      members: {
        add: vi.fn(),
        fetch: vi.fn(async () => new Map([[USER, { id: USER }], [STAFF, { id: STAFF }]])),
        remove: vi.fn(async (id) => { order.push(`remove:${id}`); }),
      },
      messages: { fetch: vi.fn(async () => new Map()) },
      send: vi.fn(async () => { order.push("send"); return {}; }),
      setLocked: vi.fn(async () => { order.push("lock"); }),
      setArchived: vi.fn(async (v) => { order.push(`archived:${v}`); th.archived = v; }),
    };
    await finalizeTicketClose(closeClient, { guild: closeGuild(membersFixture()), channel: th, ticket, panel: staffPanel, lang: "en" });
    expect(order.indexOf("archived:false")).toBeGreaterThan(-1);
    expect(order.indexOf("archived:false")).toBeLessThan(order.indexOf(`remove:${USER}`));
  });

  it("временна грешка за добавен потребител → не се пипа, но екипът получава предупреждение", async () => {
    const ch = overwritesChannel([[USER, 1], [OTHER, 1]]);
    const g = closeGuild({ [USER]: memberWith([]) });
    g.members.fetch = vi.fn(async (id) => { if (id === USER) return memberWith([]); throw Object.assign(new Error("Service Unavailable"), { status: 503 }); });
    const r = await finalizeTicketClose(closeClient, { guild: g, channel: ch, ticket, panel: staffPanel, lang: "en" });
    expect(ch.permissionOverwrites.edit.mock.calls.map(([id]) => id)).not.toContain(OTHER);
    expect(r.warnings).toContain("permissions");
  });

  it("нишка без списък на членовете → поне създателят, с предупреждение", async () => {
    const th = {
      id: "th3", guildId: GUILD, isThread: () => true,
      members: { add: vi.fn(), fetch: vi.fn(async () => { throw new Error("Missing Access"); }), remove: vi.fn(async () => {}) },
      messages: { fetch: vi.fn(async () => new Map()) },
      send: vi.fn(async () => ({})), setLocked: vi.fn(async () => {}), setArchived: vi.fn(async () => {}),
    };
    const r = await finalizeTicketClose(closeClient, { guild: closeGuild(membersFixture()), channel: th, ticket, panel: staffPanel, lang: "en" });
    expect(th.members.remove.mock.calls.map(([id]) => id)).toEqual([USER]);
    expect(r.warnings).toContain("permissions");
  });

  it("частичен член в кеша (без роли) → взима се наново; служителят не се скрива", async () => {
    const ch = overwritesChannel([[USER, 1], [STAFF, 1]]);
    const g = closeGuild(membersFixture());
    g.members.cache.set(STAFF, { partial: true, roles: { cache: new Map() }, permissions: { has: () => false } });
    g.members.fetch = vi.fn(async (id) => (id === STAFF ? memberWith([SUPPORT]) : membersFixture()[id]));
    await finalizeTicketClose(closeClient, { guild: g, channel: ch, ticket, panel: staffPanel, lang: "en" });
    expect(ch.permissionOverwrites.edit.mock.calls.map(([id]) => id)).not.toContain(STAFF);
  });
});

describe("З6б — отваряне наново не връща ръчно скрити", () => {
  it("връщат се създателят и скритите от затварянето (без „вижда“ и „пише“); ръчно скритият (само „вижда“) — не", async () => {
    const ch = overwritesChannel([]);
    const both = (id) => ({ id, type: 1, deny: { has: (f) => f === 1024n || f === 2048n } });
    const viewOnly = (id) => ({ id, type: 1, deny: { has: (f) => f === 1024n } });
    ch.permissionOverwrites.cache = new Map([[USER, viewOnly(USER)], [OTHER, both(OTHER)], [GONE, viewOnly(GONE)]]);
    ch.client = { user: { id: BOT } };
    await reopenTicketChannel(ch, staffPanel, { id: "t1", creatorId: USER });
    const restored = ch.permissionOverwrites.edit.mock.calls.filter(([, o]) => o.ViewChannel === true).map(([id]) => id).sort();
    expect(restored).toEqual([USER, OTHER].sort());
  });
});

describe("З6в — ръчно скритият остава скрит след затваряне → отваряне", () => {
  it("затварянето не пипа запис, който вече отказва „вижда“; отварянето не го връща", async () => {
    // Записи като в discord.js: edit СЛИВА с наличния отказ, не го заменя.
    const VIEW = 1024n, SEND = 2048n;
    const mk = (id, deny = 0n) => ({ id, type: 1, deny: { bits: deny, has(f) { return (this.bits & f) === f; } } });
    const cache = new Map([[USER, mk(USER)], [OTHER, mk(OTHER, VIEW)]]);
    const toBits = (o) => (o.ViewChannel === false ? VIEW : 0n) | (o.SendMessages === false ? SEND : 0n);
    const ch = overwritesChannel([]);
    ch.permissionOverwrites.cache = cache;
    ch.permissionOverwrites.edit = vi.fn(async (id, o) => {
      const ow = cache.get(id) || mk(id); cache.set(id, ow);
      ow.deny.bits |= toBits(o);
      if (o.ViewChannel === true) ow.deny.bits &= ~VIEW;
      if (o.SendMessages === true) ow.deny.bits &= ~SEND;
    });
    ch.client = { user: { id: BOT } };
    const ticket = { id: "t1", number: 1, creatorId: USER, channelId: "ch1" };
    await finalizeTicketClose(closeClient, { guild: closeGuild(membersFixture()), channel: ch, ticket, panel: staffPanel, lang: "en" });
    expect(ch.permissionOverwrites.edit.mock.calls.map(([id]) => id)).not.toContain(OTHER);
    ch.permissionOverwrites.edit.mockClear();
    await reopenTicketChannel(ch, staffPanel, ticket);
    const restored = ch.permissionOverwrites.edit.mock.calls.filter(([, o]) => o.ViewChannel === true).map(([id]) => id);
    expect(restored).toEqual([USER]);
    expect(cache.get(OTHER).deny.has(VIEW)).toBe(true);
  });
});
