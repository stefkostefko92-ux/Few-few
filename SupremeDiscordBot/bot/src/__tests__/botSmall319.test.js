// bot/src/__tests__/botSmall319.test.js
// 3.19.0 (docs/AUDIT_319_SPEC.md): Д3.6 (/privacy), Д9 (двоен Reopen), Д17.1–Д17.3.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ComponentType } from "discord.js";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn(), patch = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: (...a) => patch(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { t, resolveLang } = await import("../i18n/index.js");
const handler = (await import("../events/interactionCreate.js")).default;
const privacy = (await import("../commands/privacy.js")).default;
const { validateDmBody } = await import("../utils/dmPurposes.js");

const GUILD = "111111111111111111", USER = "222222222222222222";
const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const component = (customId, over = {}) => ({
  id: "i1", customId, guildId: GUILD, channelId: "c1", locale: "en-US",
  user: { id: USER, username: "bob", tag: "bob" }, client: { commands: new Map() },
  member: { roles: { cache: new Map() }, permissions: { has: () => true } }, guild: { id: GUILD, roles: { cache: new Map() } },
  isChatInputCommand: () => false, isContextMenuCommand: () => false, isAutocomplete: () => false,
  isButton: () => true, isStringSelectMenu: () => false, isRoleSelectMenu: () => false, isChannelSelectMenu: () => false, isUserSelectMenu: () => false,
  isModalSubmit: () => false, isMessageComponent: () => true,
  reply: vi.fn(async () => {}), deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}), followUp: vi.fn(async () => {}),
  deferUpdate: vi.fn(async () => {}), update: vi.fn(async () => {}), showModal: vi.fn(async () => {}), ...over,
});

beforeEach(() => { vi.clearAllMocks(); get.mockResolvedValue({ data: {} }); post.mockResolvedValue({ data: {} }); });

describe("Д3.6 — бутоните на /privacy delete", () => {
  /** Пуска командата; `press(n)` натиска n-тия бутон през общия обработчик И през колектора, както в Discord. */
  function run({ clickOver } = {}) {
    let resolveClick;
    const editReply = vi.fn(async () => ({ awaitMessageComponent: ({ componentType }) => { expect(componentType).toBe(ComponentType.Button); return new Promise((r) => { resolveClick = r; }); } }));
    const cmd = {
      id: `cmd${Math.random()}`, guildId: GUILD, user: { id: `3${String(Math.floor(Math.random() * 1e17)).padStart(17, "0")}` },
      options: { getSubcommand: () => "delete" }, deferReply: vi.fn(async () => {}), editReply,
    };
    const done = privacy.execute(cmd);
    const press = (n) => {
      const ids = editReply.mock.calls[0][0].components[0].toJSON().components.map((c) => c.custom_id);
      const i = component(ids[n], { user: cmd.user, ...clickOver });
      void handler.execute(i); // закачен е преди колектора
      resolveClick(i);
      return i;
    };
    return { cmd, done, press, editReply };
  }

  it("общият обработчик не отговаря вместо командата; данните се трият веднъж", async () => {
    post.mockResolvedValue({ data: { counts: {}, scope: "identity" } });
    const r = run();
    await tick();
    const click = r.press(0);
    await r.done;
    await tick();
    expect(click.reply).not.toHaveBeenCalled();
    expect(post.mock.calls.filter(([u]) => u === "/bot/dsr/erase")).toHaveLength(1);
  });

  it("провал на deferUpdate не спира потвърденото изтриване", async () => {
    post.mockResolvedValue({ data: { counts: {}, scope: "full" } });
    const r = run({ clickOver: { deferUpdate: vi.fn(async () => { throw Object.assign(new Error("Unknown interaction"), { code: 10062 }); }) } });
    await tick();
    r.press(1);
    await r.done;
    expect(post).toHaveBeenCalledWith("/bot/dsr/erase", expect.objectContaining({ scope: "full" }));
    expect(r.editReply.mock.calls.at(-1)[0].content).toMatch(/^✅ Done/);
  });

  it("бутон на изтекло запитване → „менюто вече не е активно“, не „панелът е махнат“", async () => {
    const i = component("privacy:erase:1:2");
    await handler.execute(i);
    expect(i.reply.mock.calls[0][0].content).toBe(t("error.menuInactive", "en"));
    expect(post).not.toHaveBeenCalled();
  });
});

describe("Д9 — двоен Reopen", () => {
  const thread = () => ({ id: "th1", isThread: () => true, setLocked: vi.fn(async () => {}), setArchived: vi.fn(async () => {}), members: { add: vi.fn(async () => {}) }, send: vi.fn(async () => {}), messages: { fetch: vi.fn(async () => new Map()) } });
  const press = async (code) => {
    const channel = thread();
    get.mockImplementation(async (url) => (String(url).includes("/bot/ticket") ? { data: { id: "t1", serverId: GUILD, status: "CLOSED", creatorId: "9", channelId: "th1", panel: null } } : { data: {} }));
    post.mockRejectedValue(Object.assign(new Error("409"), { response: { status: 409, data: { code } } }));
    const i = component("ticket:reopen:t1", { channel, channelId: "th1" });
    await handler.execute(i);
    await tick();
    return { channel, i };
  };

  it("Д9.1: тикетът вече е отворен → нишката остава отворена, човекът чува защо", async () => {
    const { channel, i } = await press("NOT_CLOSED");
    expect(channel.setArchived).toHaveBeenCalledWith(false);
    expect(channel.setLocked).not.toHaveBeenCalledWith(true);
    expect(channel.setArchived).not.toHaveBeenCalledWith(true);
    expect(i.editReply).toHaveBeenLastCalledWith(t("tkt.notClosed", "en"));
  });
  it("друг отказ на базата → нишката се връща затворена", async () => {
    const { channel } = await press("SOMETHING_ELSE");
    expect(channel.setLocked).toHaveBeenLastCalledWith(true);
    expect(channel.setArchived).toHaveBeenLastCalledWith(true);
  });
});

describe("Д17 — дребните", () => {
  it("Д17.1: езикът никога не чака мрежата повече от 1 s (отговорът към Discord е до 3 s)", async () => {
    get.mockImplementation(() => new Promise(() => {}));
    const from = Date.now();
    expect(await resolveLang({ locale: "ja", guildId: "999999999999999991" })).toBe("en");
    expect(Date.now() - from).toBeLessThan(1000);
  });

  it("Д17.2: бекендът мълчи при проверка на правата → „не можах да проверя“, не „нямаш право“", async () => {
    get.mockRejectedValue(new Error("ECONNREFUSED"));
    const i = component("app_review:app1:approve", { member: { permissions: { has: () => false }, roles: { cache: new Map() } } });
    await handler.execute(i);
    expect(i.reply.mock.calls[0][0].content).toBe(t("app.review.checkFailed", "en"));
    expect(i.showModal).not.toHaveBeenCalled();
  });
  it("Д17.2: ролите са известни и човекът няма такава → „нямаш право“", async () => {
    get.mockResolvedValue({ data: { managerRoleIds: ["5"] } });
    const i = component("app_review:app1:approve", { member: { permissions: { has: () => false }, roles: { cache: new Map() } } });
    await handler.execute(i);
    expect(i.reply.mock.calls[0][0].content).toBe(t("app.review.noPermission", "en"));
  });

  it("Д17.3: заглавията в модала не разполовяват емоджи", async () => {
    const label = `${"a".repeat(44)}🎉 tail`;
    const form = { id: "f1", name: label, isApplication: true, isOpen: true, questions: [{ id: "q1", label, placeholder: `${"b".repeat(99)}🎉`, type: "SHORT_TEXT", order: 0 }] };
    const panel = { id: "p1", serverId: GUILD, name: "P", requireVerifiedRoleIds: [], buttons: [{ id: "b1", formId: "f1", form }] };
    get.mockImplementation(async (url) => (String(url).includes("/bot/panel/") ? { data: panel } : { data: { blacklisted: false } }));
    const i = component("panel_button:p1:b1");
    await handler.execute(i);
    const modal = i.showModal.mock.calls[0][0].toJSON();
    const input = modal.components[0].components[0];
    for (const [text, max] of [[modal.title, 45], [input.label, 45], [input.placeholder, 100]]) {
      expect(text.length).toBeLessThanOrEqual(max);
      expect(text).not.toMatch(/[\uD800-\uDBFF]$/);
    }
  });

  it("ЛС с цел: поле над лимита на Discord се отказва тук, не с 50035 от Discord", () => {
    const body = (embed) => ({ userId: USER, purpose: "SLA_BREACH", embed });
    expect(validateDmBody(body({ title: "T", fields: [{ name: "n", value: "v" }] }))).toBeNull();
    expect(validateDmBody(body({ fields: [{ name: "n".repeat(257), value: "v" }] }))).toMatch(/fields/);
    expect(validateDmBody(body({ fields: [{ name: "n", value: "v".repeat(1025) }] }))).toMatch(/fields/);
    expect(validateDmBody(body({ fields: [{ name: "n", value: 5 }] }))).toMatch(/fields/);
    expect(validateDmBody(body({ description: "d".repeat(4096), fields: Array.from({ length: 3 }, () => ({ name: "n", value: "v".repeat(1000) })) }))).toMatch(/6000/);
  });
});
