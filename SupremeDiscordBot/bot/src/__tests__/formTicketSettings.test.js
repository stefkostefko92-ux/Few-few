// bot/src/__tests__/formTicketSettings.test.js
// Настройките на тикета живеят във ФОРМАТА (docs/FORM_TICKET_SETTINGS_SPEC.md, К13–К15).
// Бекендът праща `buttons[].form.ticketSettings` вече нормализирани и изчистени по план;
// ботът само ги слага върху панела и праща formId при създаването.
import { describe, it, expect, vi, beforeEach } from "vitest";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn(), patch = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: (...a) => patch(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { effectivePanelForForm, TICKET_SETTING_KEYS } = await import("../utils/ticketSettings.js");
const ic = await import("../events/interactionCreate.js");
const { createTicketFromPanel } = ic;
const handler = ic.default;

const GUILD = "111111111111111111", USER = "222222222222222222";
const A = "333333333333333331", B = "333333333333333332", GATE = "333333333333333339";

beforeEach(() => { vi.clearAllMocks(); });

describe("effectivePanelForForm", () => {
  const panel = { id: "p1", name: "Поддръжка", buttonStyle: "BUTTON", supportRoleIds: [A], welcomeMessage: "панел", categoryId: "c-old", categoryOpenId: "c-old" };

  it("ключовете на формата побеждават, панелът не изтича; categoryId = categoryOpenId; formId", () => {
    const eff = effectivePanelForForm(panel, { id: "f1", ticketSettings: { supportRoleIds: [B], welcomeMessage: null, categoryOpenId: null } });
    expect(eff).toMatchObject({ id: "p1", name: "Поддръжка", buttonStyle: "BUTTON", formId: "f1", supportRoleIds: [B], welcomeMessage: null, categoryOpenId: null, categoryId: null });
  });
  it("форма без ticketSettings (стар бекенд по време на деплой) → панелът без промяна", () => {
    expect(effectivePanelForForm(panel, { id: "f1" })).toBe(panel);
    expect(effectivePanelForForm(panel, null)).toBe(panel);
  });
  it("непознат ключ от формата не влиза; входът не се мутира", () => {
    const before = JSON.stringify(panel);
    const eff = effectivePanelForForm(panel, { id: "f1", ticketSettings: { buttonStyle: "THREAD", supportRoleIds: [B] } });
    expect(eff.buttonStyle).toBe("BUTTON");
    expect(JSON.stringify(panel)).toBe(before);
  });
  it("същите 42 ключа като в бекенда (3.25.0: + 4 категории по приоритет)", () => {
    expect(TICKET_SETTING_KEYS).toHaveLength(42);
  });
});

function fakeChannel() {
  return {
    id: "999999999999999991", name: "ticket", toString: () => "<#999999999999999991>",
    setName: vi.fn(async () => {}), delete: vi.fn(async () => {}),
    send: vi.fn(async () => ({ pin: vi.fn(async () => {}) })),
  };
}

describe("К13/К14 — createTicketFromPanel с ефективния панел на формата", () => {
  it("precheck и create носят formId; каналът е с ролите и категорията на формата", async () => {
    const channel = fakeChannel();
    const create = vi.fn(async () => channel);
    const guild = { id: GUILD, name: "G", memberCount: 5, channels: { create, cache: new Map() }, roles: { cache: new Map([[B, {}]]) } };
    get.mockImplementation(async (url) => (String(url).includes("precheck") ? { data: { allowed: true } } : { data: [] }));
    post.mockResolvedValue({ data: { id: "t1", number: 1, priority: "HIGH" } });
    const interaction = { guild, guildId: GUILD, user: { id: USER, username: "bob", tag: "bob", send: vi.fn(async () => {}) }, locale: "en", editReply: vi.fn(async () => {}), member: { roles: { cache: new Map() } } };
    const panel = effectivePanelForForm(
      { id: "p1", name: "Поддръжка", supportRoleIds: [A], categoryOpenId: "c-panel", categoryId: null },
      { id: "f1", ticketSettings: { supportRoleIds: [B], categoryOpenId: "c-form", pingMode: "NONE" } },
    );
    const r = await createTicketFromPanel(interaction, panel, { Q: "A" });
    expect(r.ok).toBe(true);
    const pre = get.mock.calls.find(([u]) => String(u).includes("precheck"));
    expect(pre[1].params).toMatchObject({ serverId: GUILD, panelId: "p1", creatorId: USER, formId: "f1" });
    const [url, body] = post.mock.calls.find(([u]) => u === "/bot/ticket/create");
    expect(url).toBe("/bot/ticket/create");
    expect(body).toMatchObject({ serverId: GUILD, panelId: "p1", creatorId: USER, formId: "f1" });
    const opts = create.mock.calls[0][0];
    expect(opts.parent).toBe("c-form");
    const ids = opts.permissionOverwrites.map((o) => o.id);
    expect(ids).toContain(B);
    expect(ids).not.toContain(A);
  });

  it("К15: бутон без форма → без formId", async () => {
    const channel = fakeChannel();
    const guild = { id: GUILD, name: "G", memberCount: 5, channels: { create: vi.fn(async () => channel), cache: new Map() }, roles: { cache: new Map() } };
    get.mockResolvedValue({ data: { allowed: true } });
    post.mockResolvedValue({ data: { id: "t2", number: 2 } });
    const interaction = { guild, guildId: GUILD, user: { id: USER, username: "bob", tag: "bob" }, locale: "en", editReply: vi.fn(async () => {}), member: { roles: { cache: new Map() } } };
    await createTicketFromPanel(interaction, { id: "p1", name: "P", supportRoleIds: [] }, null);
    const [, body] = post.mock.calls.find(([u]) => u === "/bot/ticket/create");
    expect(body.formId ?? null).toBeNull();
  });
});

function buttonInteraction(customId, roleIds = []) {
  return {
    customId, guildId: GUILD, channelId: "c1", locale: "en", id: "i1",
    user: { id: USER, username: "bob", tag: "bob" },
    member: { roles: { cache: new Map(roleIds.map((r) => [r, {}])) }, permissions: { has: () => false } },
    guild: { id: GUILD, roles: { cache: new Map() } },
    client: {},
    isChatInputCommand: () => false, isContextMenuCommand: () => false, isAutocomplete: () => false,
    isButton: () => true, isStringSelectMenu: () => false, isRoleSelectMenu: () => false, isChannelSelectMenu: () => false,
    isModalSubmit: () => false, isMessageComponent: () => true,
    reply: vi.fn(async () => {}), deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}),
    showModal: vi.fn(async () => {}),
  };
}

describe("К13 — клик на бутон с форма", () => {
  const panelWith = (ticketSettings) => ({
    id: "pg1", serverId: GUILD, name: "Поддръжка", requireVerifiedRoleIds: [], verificationDeniedMessage: null,
    buttons: [
      { id: "b1", formId: "f1", form: { id: "f1", name: "NLR Report", isApplication: false, questions: [{ id: "q1", label: "Q", type: "SHORT_TEXT", order: 0 }], ticketSettings } },
    ],
  });

  it("вратата за верификация е тази на ФОРМАТА (панелът няма врата)", async () => {
    get.mockImplementation(async (url) => (String(url).includes("/bot/panel/") ? { data: panelWith({ requireVerifiedRoleIds: [GATE], verificationDeniedMessage: "Нужна е роля" }) } : { data: { blacklisted: false } }));
    const i = buttonInteraction("panel_button:pg1:b1");
    await handler.execute(i);
    expect(i.showModal).not.toHaveBeenCalled();
    const said = [...i.reply.mock.calls, ...i.editReply.mock.calls].map((c) => JSON.stringify(c[0])).join(" ");
    expect(said).toContain("Нужна е роля");
  });

  it("с ролята → модалът се показва", async () => {
    get.mockImplementation(async (url) => (String(url).includes("/bot/panel/") ? { data: { ...panelWith({ requireVerifiedRoleIds: [GATE] }), id: "pg2" } } : { data: { blacklisted: false } }));
    const i = buttonInteraction("panel_button:pg2:b1", [GATE]);
    await handler.execute(i);
    expect(i.showModal).toHaveBeenCalledTimes(1);
  });
});
