// bot/src/__tests__/formMenu319.test.js
// 3.19.0, Д3/Д8/Д10.1/Д11 (docs/AUDIT_319_SPEC.md) — формата в лични съобщения с падащо меню.
//
// ДЕФЕКТЪТ: общият обработчик на interactionCreate върви преди колектора на менюто и отговаряше
// „бутонът вече не работи“ на всеки избор. Discord приема само един първи отговор: щом неговият
// стигнеше пръв, `deferUpdate` на формата гърмеше и отговорът на човека се губеше.
//
// Колекторите тук са ИСТИНСКИТЕ на discord.js, върху EventEmitter вместо клиент, и общият
// обработчик е закачен преди тях — както в `src/index.js`.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { EventEmitter } from "node:events";
import { InteractionCollector, MessageCollector, InteractionType, Events } from "discord.js";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn(), patch = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: (...a) => patch(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { runFormSession, openTicketFromForm } = await import("../utils/formSession.js");
const { sessionStore } = await import("../utils/sessionStore.js");
const { t } = await import("../i18n/index.js");
const ic = await import("../events/interactionCreate.js");
const handler = ic.default;

const GUILD = "111111111111111111";
let n = 0;
const flush = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };

/** Клиент + ЛС канал + човек; `sent` е всичко, което човекът вижда в ЛС. */
function world() {
  const client = Object.assign(new EventEmitter(), {
    incrementMaxListeners() {}, decrementMaxListeners() {},
    commands: new Map(),
    channels: { cache: new Map(), resolveId: (c) => c?.id ?? null },
    guilds: { cache: new Map(), resolveId: () => null, fetch: async () => null },
    users: { cache: new Map(), fetch: async () => null },
  });
  client.setMaxListeners(0);
  client.on(Events.InteractionCreate, (i) => { void handler.execute(i); }); // както index.js: преди колекторите
  const userId = `2000000000000000${String(++n).padStart(2, "0")}`;
  const sent = [];
  const dm = {
    id: `dm${n}`, client,
    send: vi.fn(async (p) => { sent.push(p); return { id: `m${sent.length}` }; }),
    createMessageCollector: (o) => new MessageCollector(dm, o),
    createMessageComponentCollector: (o) => new InteractionCollector(client, { ...o, interactionType: InteractionType.MessageComponent, channel: dm }),
  };
  const user = { id: userId, username: "bob", createDM: vi.fn(async () => dm) };
  const start = { client, user, guildId: GUILD, channelId: "c1", locale: "en-US", editReply: vi.fn(async () => {}) };
  let seq = 0;
  const menus = () => sent.filter((p) => p?.components?.length).map((p) => p.components[0].toJSON().components[0].custom_id);
  const pick = (values, { customId = menus().at(-1), deferUpdate = vi.fn(async () => {}) } = {}) => {
    const i = {
      id: `i${n}-${++seq}`, type: InteractionType.MessageComponent, componentType: 3, customId, values, locale: "en-US",
      user, client, channelId: dm.id, guildId: null, message: { id: "mm" },
      isChatInputCommand: () => false, isContextMenuCommand: () => false, isAutocomplete: () => false, isButton: () => false,
      isStringSelectMenu: () => true, isRoleSelectMenu: () => false, isChannelSelectMenu: () => false, isUserSelectMenu: () => false,
      isModalSubmit: () => false, isMessageComponent: () => true,
      deferUpdate, reply: vi.fn(async () => {}), followUp: vi.fn(async () => {}), update: vi.fn(async () => {}),
    };
    client.emit(Events.InteractionCreate, i);
    return i;
  };
  const type = (content) => client.emit(Events.MessageCreate, { id: `msg${++seq}`, channelId: dm.id, author: { id: userId }, content });
  const texts = () => sent.map((p) => (typeof p === "string" ? p : p.embeds?.[0]?.description || p.embeds?.[0]?.title || "")).join("\n");
  return { client, dm, user, userId, start, sent, menus, pick, type, texts };
}

const form = (questions, extra = {}) => ({ id: `f${n}`, name: "Whitelist", isApplication: true, questions, ...extra });
const SELECT = { id: "q1", label: "Role?", type: "SELECT", order: 0, required: true, choices: ["Police", "Medic", "Other"] };
const TEXT = { id: "q2", label: "Why?", type: "SHORT_TEXT", order: 1, required: true };
const submitted = () => post.mock.calls.filter(([u]) => u === "/bot/application/submit").map(([, b]) => b.answers);

beforeEach(() => {
  vi.clearAllMocks();
  get.mockResolvedValue({ data: {} });
  post.mockResolvedValue({ data: { id: "app1", answers: {} } });
  patch.mockResolvedValue({ data: {} });
});

describe("Д3 — меню във форма в лични съобщения", () => {
  it("Д3.1: общият обработчик мълчи, менюто се потвърждава от формата и отговорът се записва", async () => {
    const w = world();
    await runFormSession(w.start, form([SELECT, TEXT]), { id: null });
    const i = w.pick(["Medic"]);
    await flush();
    expect(i.reply, "общият обработчик е отговорил вместо формата").not.toHaveBeenCalled();
    expect(i.deferUpdate).toHaveBeenCalledTimes(1);
    w.type("Because");
    await flush();
    expect(submitted()).toEqual([{ q1: "Medic", q2: "Because" }]);
  });

  it("Д3.2: меню без жив колектор (изтекло, рестарт) → обяснение, не мълчание и не „панелът е махнат“", async () => {
    const w = world();
    const i = w.pick(["Medic"], { customId: `form_select:${w.userId}:gone:q1` });
    await flush();
    expect(i.reply).toHaveBeenCalledTimes(1);
    expect(i.reply.mock.calls[0][0].content).toBe(t("error.menuInactive", "en"));
  });

  it("Д3.2: старото меню на вече отговорен въпрос не отговаря на следващия", async () => {
    const w = world();
    await runFormSession(w.start, form([SELECT, { ...SELECT, id: "q3", label: "Shift?", choices: ["Day", "Night"], order: 1 }]), { id: null });
    w.pick(["Police"]);
    await flush();
    const [first] = w.menus();
    const old = w.pick(["Other"], { customId: first });
    await flush();
    expect(old.reply.mock.calls[0]?.[0]?.content).toBe(t("error.menuInactive", "en"));
    expect(submitted()).toEqual([]);
    w.pick(["Night"]);
    await flush();
    expect(submitted()).toEqual([{ q1: "Police", q3: "Night" }]);
  });

  it("Д3.3: провал на deferUpdate не губи отговора", async () => {
    const w = world();
    await runFormSession(w.start, form([SELECT]), { id: null });
    w.pick(["Police"], { deferUpdate: vi.fn(async () => { throw Object.assign(new Error("Unknown interaction"), { code: 10062 }); }) });
    await flush();
    expect(submitted()).toEqual([{ q1: "Police" }]);
  });

  it("Д3.4: „cancel“ на въпрос с меню прекратява формата и освобождава човека", async () => {
    const w = world();
    await runFormSession(w.start, form([SELECT]), { id: null });
    w.type("Cancel");
    await flush();
    expect(w.sent).toContain(t("form.cancelled", "en"));
    expect(await sessionStore.has(`lock:${w.userId}`)).toBe(false);
    const late = w.pick(["Police"]);
    await flush();
    expect(submitted()).toEqual([]);
    expect(late.reply).toHaveBeenCalledTimes(1);
  });

  it("Д3.4: „skip“ прескача незадължителен въпрос с меню, а на задължителен предупреждава и чака", async () => {
    const w = world();
    await runFormSession(w.start, form([{ ...SELECT, required: false }]), { id: null });
    w.type("skip");
    await flush();
    expect(submitted()).toEqual([{ q1: "" }]);

    const r = world();
    await runFormSession(r.start, form([SELECT]), { id: null });
    r.type("skip");
    await flush();
    expect(r.sent).toContain(t("form.requiredWarning", "en"));
    r.pick(["Other"]);
    await flush();
    expect(submitted().at(-1)).toEqual({ q1: "Other" });
  });

  it("Д3.4: написана точно опция се приема (без значение малки/главни), в записа е истинската опция", async () => {
    const w = world();
    await runFormSession(w.start, form([SELECT]), { id: null });
    w.type(" medic ");
    await flush();
    expect(submitted()).toEqual([{ q1: "Medic" }]);
  });

  it("Д3.4: опция „Skip“ е избор, не прескачане", async () => {
    const w = world();
    await runFormSession(w.start, form([{ ...SELECT, choices: ["Play", "Skip"] }]), { id: null });
    w.type("skip");
    await flush();
    expect(submitted()).toEqual([{ q1: "Skip" }]);
  });

  it("Д3.4: друг текст → подсказка за менюто; формата чака и менюто пак работи", async () => {
    const w = world();
    await runFormSession(w.start, form([SELECT]), { id: null });
    w.type("doctor");
    await flush();
    expect(w.sent.at(-1)).toBe(t("form.useMenu", "en"));
    expect(submitted()).toEqual([]);
    w.pick(["Medic"]);
    await flush();
    expect(submitted()).toEqual([{ q1: "Medic" }]);
  });

  it("Д3.5: меню и текст едновременно → един отговор, едно подаване, следващият въпрос веднъж", async () => {
    const w = world();
    await runFormSession(w.start, form([SELECT, TEXT]), { id: null });
    const i = w.pick(["Medic"]);
    w.type("Police");
    await flush();
    expect(i.reply).not.toHaveBeenCalled();
    expect(w.texts().match(/\*\*Why\?\*\*/g)).toHaveLength(1);
    w.type("Because");
    await flush();
    expect(submitted()).toEqual([{ q1: "Medic", q2: "Because" }]);
  });

  it("въпрос с няколко избора: избраното се записва цяло", async () => {
    const w = world();
    await runFormSession(w.start, form([{ ...SELECT, type: "MULTI_SELECT" }]), { id: null });
    w.pick(["Police", "Other"]);
    await flush();
    expect(submitted()).toEqual([{ q1: "Police, Other" }]);
  });

  it("ЛС се затвори по средата → формата се освобождава, без необработена грешка", async () => {
    const w = world();
    await runFormSession(w.start, form([SELECT, TEXT]), { id: null });
    w.dm.send.mockRejectedValue(Object.assign(new Error("Cannot send messages to this user"), { code: 50007 }));
    const seen = [];
    const spy = (e) => seen.push(e);
    process.on("unhandledRejection", spy);
    w.pick(["Medic"]);
    await flush();
    process.off("unhandledRejection", spy);
    expect(seen).toEqual([]);
    expect(await sessionStore.has(`lock:${w.userId}`)).toBe(false);
  });
});

describe("Д8 — записана кандидатура не се обявява за неуспешна", () => {
  const reviewWorld = () => {
    const w = world();
    const thread = { id: "th", send: vi.fn(async () => ({})) };
    const msg = { id: "rm1", startThread: vi.fn(async () => thread) };
    const channel = { id: "rc", guildId: GUILD, send: vi.fn(async () => msg), permissionsFor: () => ({ has: () => true }), isThread: () => false, type: 0 };
    const guild = {
      id: GUILD, name: "G", roles: { cache: new Map() }, members: { cache: new Map(), fetch: vi.fn(async () => ({ id: w.userId, user: w.user, joinedTimestamp: 1, roles: { cache: new Map() } })), me: {} },
      channels: { cache: new Map([["rc", channel]]), fetch: vi.fn(async () => channel) }, client: w.client,
    };
    w.client.guilds.cache.set(GUILD, guild);
    w.client.users.fetch = async () => ({ id: w.userId, username: "bob", createdTimestamp: 1, displayAvatarURL: () => null, avatarURL: () => null });
    return { ...w, channel, msg };
  };

  it("Д8.1: записът на ID-то на съобщението се проваля → човекът чува „подадена“, нишката се отваря", async () => {
    const w = reviewWorld();
    patch.mockRejectedValue(new Error("timeout"));
    await runFormSession(w.start, form([TEXT], { reviewChannelId: "rc" }), { id: null });
    w.type("Because");
    await flush();
    expect(w.channel.send).toHaveBeenCalledTimes(1);
    expect(w.texts()).toContain(t("form.submittedBody", "en"));
    expect(w.texts()).not.toContain(t("form.submitFailed", "en"));
    expect(w.msg.startThread).toHaveBeenCalledTimes(1);
  });

  it("Д8.1: един неуспех се повтаря — втори опит записва ID-то", async () => {
    const w = reviewWorld();
    patch.mockRejectedValueOnce(new Error("timeout")).mockResolvedValue({ data: {} });
    await runFormSession(w.start, form([TEXT], { reviewChannelId: "rc" }), { id: null });
    w.type("Because");
    await flush();
    const calls = patch.mock.calls.filter(([u]) => u === "/bot/application/app1");
    expect(calls).toHaveLength(2);
    expect(calls[1][1]).toEqual({ reviewMessageId: "rm1", reviewChannelId: "rc" });
  });
});

describe("тикет от форма (Д10.1, Д11)", () => {
  const ticketWorld = ({ send } = {}) => {
    const user = { id: "299999999999999999", username: "bob", tag: "bob", send: vi.fn(async () => {}) };
    const channel = {
      id: "ch1", name: "ticket-0001", isThread: () => false, setName: vi.fn(async () => {}), delete: vi.fn(async () => {}),
      send: send || vi.fn(async () => ({ id: "w1", pin: async () => {} })), toString: () => "<#ch1>",
    };
    const member = { id: user.id, user, roles: { cache: new Map() } };
    const guild = {
      id: GUILD, name: "G", memberCount: 5, roles: { cache: new Map() },
      channels: { create: vi.fn(async () => channel), cache: new Map() }, members: { cache: new Map([[user.id, member]]), fetch: async () => member },
    };
    get.mockImplementation(async (url) => (String(url).includes("precheck") ? { data: { allowed: true } } : { data: [] }));
    post.mockImplementation(async (url) => ({ data: String(url).includes("/ticket/create") ? { id: "ticket-1", number: 1, priority: "HIGH" } : {} }));
    const interaction = { guild, guildId: GUILD, user, member, locale: "en", editReply: vi.fn(async () => {}) };
    return { interaction, channel, guild, user };
  };
  const panel = { id: "p1", name: "Support", supportRoleIds: [], pingMode: "NONE" };

  it("Д11.1: два въпроса с еднакъв текст → и двата отговора, по реда на въпросите", async () => {
    const w = ticketWorld();
    const session = {
      guildId: GUILD, userId: w.user.id, lang: "en", panel, form: { id: "f1" },
      questions: [{ id: "a", label: "Link" }, { id: "b", label: "Link" }, { id: "c", label: "7" }], answers: { a: "first", b: "second", c: "third" },
    };
    const r = await openTicketFromForm({ guilds: { cache: new Map([[GUILD, w.guild]]) } }, session, w.interaction);
    expect(r.ok).toBe(true);
    const text = w.channel.send.mock.calls[0][0].embeds[0].description;
    expect(text).toMatch(/\*\*Link\*\*\nfirst\n\n\*\*Link\*\*\nsecond\n\n\*\*7\*\*\nthird/);
    // Търсенето в базата знания вижда отговорите, не „Link,first“.
    const kb = get.mock.calls.find(([u, o]) => JSON.stringify([u, o]).includes("first"));
    expect(JSON.stringify(kb)).not.toContain("Link,first");
  });

  it("Д10.1: приветствието не минава като embed → същото като обикновен текст, с бутоните", async () => {
    const send = vi.fn(async (p) => { if (p.embeds) throw Object.assign(new Error("Missing Permissions"), { code: 50013 }); return { id: "w1", pin: async () => {} }; });
    const w = ticketWorld({ send });
    const r = await ic.createTicketFromPanel(w.interaction, panel, [["Why", "Because"]]);
    expect(r.ok).toBe(true);
    const plain = send.mock.calls.map(([p]) => p).filter((p) => !p.embeds);
    expect(plain[0].components).toHaveLength(1);
    expect(plain.map((p) => p.content).join("\n")).toContain("Because");
    expect(w.interaction.editReply).toHaveBeenLastCalledWith(t("ticket.opened", "en", { channel: "<#ch1>" }));
    expect(w.channel.delete).not.toHaveBeenCalled();
  });

  it("Д10.1: нищо не минава → тикетът остава, а човекът чува къде е и какво липсва", async () => {
    const w = ticketWorld({ send: vi.fn(async () => { throw Object.assign(new Error("Missing Access"), { code: 50001 }); }) });
    const r = await ic.createTicketFromPanel(w.interaction, panel, null);
    expect(r).toMatchObject({ ok: true, ticket: { id: "ticket-1" } });
    expect(w.channel.delete).not.toHaveBeenCalled();
    expect(w.interaction.editReply).toHaveBeenLastCalledWith(t("ticket.openedNoWelcome", "en", { channel: "<#ch1>" }));
  });
});

describe("новите текстове са на 8-те езика", () => {
  it.each(["error.menuInactive", "form.useMenu", "ticket.openedNoWelcome", "app.review.checkFailed"])("%s", (key) => {
    const all = ["en", "bg", "de", "es", "fr", "it", "nl", "pl"].map((l) => t(key, l, { channel: "#x" }));
    for (const s of all) expect(s).not.toBe(key);
    expect(new Set(all).size).toBe(8);
  });
});

describe("Д15 — правилата от редактора в таблото", () => {
  const ID = { id: "q2", label: "Discord ID", type: "SHORT_TEXT", order: 1, required: true, validationRegex: "^[0-9]{3}$" };

  it("отговорът води към избрания въпрос и прескача междинните", async () => {
    const w = world();
    const ROLE = { ...SELECT, branches: { Medic: "q3" } };
    const LAST = { id: "q3", label: "Shift?", type: "SHORT_TEXT", order: 2, required: true };
    await runFormSession(w.start, form([ROLE, TEXT, LAST]), { id: null });
    w.pick(["Medic"]);
    await flush();
    expect(w.texts()).toContain("Shift?");
    expect(w.texts()).not.toContain("Why?");
    w.type("Night");
    await flush();
    expect(submitted()).toEqual([{ q1: "Medic", q3: "Night" }]);
  });

  it("лични съобщения: собственият текст, а без него — стандартният на езика на човека", async () => {
    const w = world();
    await runFormSession({ ...w.start, locale: "bg" }, form([{ ...ID, order: 0 }]), { id: null });
    w.type("abc");
    await vi.waitFor(() => expect(w.texts()).toContain(t("form.invalidFormatDefault", "bg")));
    const own = world();
    await runFormSession(own.start, form([{ ...ID, order: 0, validationMessage: "Digits only." }]), { id: null });
    own.type("abc");
    await vi.waitFor(() => expect(own.texts()).toContain("Digits only."));
  });

  it("изскачащ прозорец: казва и текста, който собственикът е написал за полето", async () => {
    const w = world();
    get.mockImplementation(async (url) => (String(url).includes("/bot/panel/")
      ? { data: { id: "pv1", serverId: GUILD, name: "P", requireVerifiedRoleIds: [], supportRoleIds: [],
        buttons: [{ id: "b1", formId: "fv", form: { id: "fv", name: "R", isApplication: false, ticketSettings: {},
          questions: [{ ...ID, order: 0, validationMessage: "Digits only." }, { ...ID, id: "q9", label: "Code", order: 1 }] } }] } }
      : { data: { blacklisted: false } }));
    const i = {
      ...w.start, id: "mod1", type: 5, customId: "form_modal:pv1:b1:fv", guild: { id: GUILD }, message: { id: "m" }, channel: { id: "c1" },
      member: { roles: { cache: new Map() }, permissions: { has: () => false } },
      isChatInputCommand: () => false, isContextMenuCommand: () => false, isAutocomplete: () => false, isButton: () => false,
      isStringSelectMenu: () => false, isRoleSelectMenu: () => false, isChannelSelectMenu: () => false, isUserSelectMenu: () => false,
      isMessageComponent: () => false, isModalSubmit: () => true,
      fields: { getTextInputValue: () => "abc" },
      deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}), reply: vi.fn(async () => {}), followUp: vi.fn(async () => {}),
    };
    await handler.execute(i);
    const said = i.editReply.mock.calls.map(([p]) => (typeof p === "string" ? p : p.content)).join("\n");
    expect(said).toContain("**Discord ID**, **Code**");
    expect(said).toContain("Discord ID: Digits only.");
    expect(said.length).toBeLessThanOrEqual(2000);
    expect(post.mock.calls.find(([u]) => u === "/bot/ticket/create")).toBeUndefined();
  });
});

describe("Д18.11 — последното „благодаря“ не може да провали подадена форма", () => {
  it("ЛС се затварят точно след подаването → отговорите са записани, няма необработен отказ", async () => {
    const w = world();
    const rejected = vi.fn();
    process.on("unhandledRejection", rejected);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    post.mockImplementation(async (url) => {
      if (url === "/bot/application/submit") w.dm.send.mockRejectedValue(Object.assign(new Error("Cannot send messages to this user"), { code: 50007 }));
      return { data: { id: "a1" } };
    });
    const run = runFormSession(w.start, form([TEXT]), null);
    await flush();
    w.type("because");
    await flush();
    await run;
    process.off("unhandledRejection", rejected);
    expect(submitted()).toHaveLength(1);
    expect(rejected).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
  });
});
