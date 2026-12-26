// bot/src/__tests__/applicationDiscussion.test.js
// Каналът за обсъждане на кандидатура се затваря ръчно от екипа (docs/APPLICATION_DISCUSSION_SPEC.md,
// Д4–Д6). Собственикът: „The applications discussion shouldn't be automatically closed, it should be
// manually closed by a member with the allowed roles like the tickets.“
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

process.env.API_SECRET = "test-secret";
const get = vi.fn(), post = vi.fn(), patch = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: (...a) => patch(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { t } = await import("../i18n/index.js");
const { discussionWelcome, discussionDecisionText } = await import("../utils/applicationDiscussion.js");
const handler = (await import("../events/interactionCreate.js")).default;
const ticketCmd = (await import("../commands/ticket.js")).default;
const escalateCmd = (await import("../commands/escalate.js")).default;

const GUILD = "111111111111111111", APPLICANT = "222222222222222222", REVIEWER = "333333333333333333";
const MGR_ROLE = "444444444444444444", MANAGER = "555555555555555555";

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "index.js"), "utf-8");
const route = (path) => {
  const start = src.indexOf(`app.post("${path}"`);
  return start < 0 ? "" : src.slice(start, src.indexOf("\napp.", start + 10));
};

beforeEach(() => { vi.clearAllMocks(); });

describe("Д4 — приветствието носи бутон „Затвори“", () => {
  const welcome = (over = {}) => discussionWelcome({
    applicantId: APPLICANT, applicantKnown: true, reviewerId: REVIEWER, managerRoleIds: [MGR_ROLE],
    formName: "Staff", applicationId: "a1", ticketId: "t1", lang: "bg", ...over,
  });

  it("бутонът е `ticket:close:<ticketId>` — същият като при тикетите", () => {
    const btn = welcome().components[0].components[0].data;
    expect(btn.custom_id).toBe("ticket:close:t1");
    expect(btn.label).toBe(t("tkt.btnClose", "bg"));
    expect(btn.style).toBe(4);
  });
  it("текстът не обещава затваряне при решение", () => {
    const text = JSON.stringify(welcome().embeds);
    expect(text).not.toMatch(/closed once a decision is made/i);
    expect(text).toMatch(/close this channel/i);
  });
  it("споменава кандидата, ревюъра и ролите-мениджъри, без @everyone", () => {
    const w = welcome();
    expect(w.content).toBe(`<@${APPLICANT}> <@${REVIEWER}>`);
    expect(w.embeds[0].description).toContain(`<@&${MGR_ROLE}>`);
    expect(w.allowedMentions.parse).not.toContain("everyone");
  });
  it("без ticketId (стар бекенд) → без бутон, не счупен customId", () => {
    expect(welcome({ ticketId: undefined }).components).toEqual([]);
  });
  it("маршрутът на бота подава ticketId на приветствието", () => {
    const r = route("/internal/application-discuss");
    expect(r).toMatch(/discussionWelcome\(/);
    expect(r).toMatch(/ticketId/);
  });
});

describe("Д5 — решението се обявява, каналът не се заключва", () => {
  it("текстът казва решението и че екипът затваря, не „каналът е затворен“", () => {
    expect(discussionDecisionText("approve", "en")).toMatch(/approved/i);
    expect(discussionDecisionText("deny", "en")).toMatch(/denied/i);
    for (const o of ["approve", "deny"]) expect(discussionDecisionText(o, "en")).not.toMatch(/now closed/i);
    expect(discussionDecisionText("approve", "bg")).not.toBe(discussionDecisionText("approve", "en"));
  });
  it("преводите съществуват на всичките 8 езика", () => {
    for (const lang of ["bg", "en", "de", "es", "fr", "it", "nl", "pl"]) {
      for (const k of ["app.review.discussionDecisionApproved", "app.review.discussionDecisionDenied"]) {
        expect(t(k, lang), `${k} ${lang}`).not.toBe(k);
      }
    }
  });
  it("/internal/application-discussion-decision: каналът е в същия сървър, правата не се пипат", () => {
    const r = route("/internal/application-discussion-decision");
    expect(r, "маршрутът липсва").not.toBe("");
    expect(r).toMatch(/guildChannel\(serverId, channelId\)/);
    expect(r).toMatch(/discussionDecisionText\(/);
    expect(r).not.toMatch(/permissionOverwrites/);
  });
  it("старото заключване при решение го няма", () => {
    expect(route("/internal/application-discussion-close")).toBe("");
  });
});

describe("Д6 — кой затваря тикет на кандидатура", () => {
  const appTicket = (over = {}) => ({
    id: "t1", serverId: GUILD, creatorId: APPLICANT, channelId: "dc1", status: "OPEN", applicationId: "a1",
    panel: { supportRoleIds: [MGR_ROLE], name: "Staff" }, ...over,
  });
  const member = (roleIds = [], perms = []) => ({
    roles: { cache: new Map(roleIds.map((r) => [r, { id: r }])) },
    permissions: { has: (p) => perms.includes(p) },
  });
  const button = (customId, userId, m) => ({
    customId, guildId: GUILD, channelId: "dc1", locale: "en", id: `i${Math.random()}`,
    user: { id: userId, username: "u", tag: "u" }, member: m,
    guild: { id: GUILD, name: "G", roles: { cache: new Map() } }, channel: { name: "discuss-u" }, client: {},
    isChatInputCommand: () => false, isContextMenuCommand: () => false, isAutocomplete: () => false,
    isButton: () => true, isStringSelectMenu: () => false, isRoleSelectMenu: () => false, isChannelSelectMenu: () => false,
    isModalSubmit: () => false, isMessageComponent: () => true,
    reply: vi.fn(async () => {}), deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}), update: vi.fn(async () => {}),
  });
  const prompted = (i) => i.reply.mock.calls.some(([p]) => JSON.stringify(p?.components || []).includes("ticket:close-confirm:t1"));
  const denied = (i) => i.reply.mock.calls.some(([p]) => p?.content === t("ticket.staffOnly", "en"));

  it("кандидатът (създателят) без роля → отказ, без потвърждение", async () => {
    get.mockResolvedValue({ data: appTicket() });
    const i = button("ticket:close:t1", APPLICANT, member());
    await handler.execute(i);
    expect(denied(i)).toBe(true);
    expect(prompted(i)).toBe(false);
  });
  it("кандидатът не минава и на потвърждението (копиран бутон)", async () => {
    get.mockResolvedValue({ data: appTicket() });
    const i = button("ticket:close-confirm:t1", APPLICANT, member());
    await handler.execute(i);
    expect(denied(i)).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });
  it("мениджър с роля от формата → потвърждение за затваряне", async () => {
    get.mockResolvedValue({ data: appTicket() });
    const i = button("ticket:close:t1", MANAGER, member([MGR_ROLE]));
    await handler.execute(i);
    expect(prompted(i)).toBe(true);
  });
  it("„Управление на сървъра“ без роля → потвърждение", async () => {
    get.mockResolvedValue({ data: appTicket() });
    const i = button("ticket:close:t1", MANAGER, member([], ["ManageGuild"]));
    await handler.execute(i);
    expect(prompted(i)).toBe(true);
  });
  it("обикновен тикет: създателят пак затваря своя", async () => {
    get.mockResolvedValue({ data: appTicket({ applicationId: null, panel: { supportRoleIds: [MGR_ROLE] } }) });
    const i = button("ticket:close:t1", APPLICANT, member());
    await handler.execute(i);
    expect(prompted(i)).toBe(true);
  });

  const slashClose = (userId, m) => ({
    options: { getSubcommand: () => "close", getString: () => null },
    deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}), locale: "en",
    guildId: GUILD, channelId: "dc1", user: { id: userId, tag: "u", username: "u" }, member: m,
    channel: { send: vi.fn(async () => ({})), isThread: () => false, name: "discuss-u" }, client: {},
    guild: { id: GUILD, name: "G" },
  });
  it("/ticket close: кандидатът → отказ, без заявка за затваряне", async () => {
    get.mockResolvedValue({ data: appTicket() });
    const i = slashClose(APPLICANT, member());
    await ticketCmd.execute(i);
    expect(i.editReply.mock.calls.at(-1)[0]).toBe(t("ticket.staffOnly", "en"));
    expect(post).not.toHaveBeenCalled();
  });
  it("/ticket close: обикновен тикет — създателят минава проверката", async () => {
    get.mockResolvedValue({ data: appTicket({ applicationId: null }) });
    post.mockRejectedValue({ response: { status: 409, data: { code: "ALREADY_CLOSED" } } });
    const i = slashClose(APPLICANT, member());
    await ticketCmd.execute(i);
    expect(i.editReply.mock.calls.map((c) => c[0])).not.toContain(t("tkt.closeStaffOrCreator", "en"));
    expect(i.editReply.mock.calls.map((c) => c[0])).not.toContain(t("ticket.staffOnly", "en"));
  });
});

// Ревю на Дискорджията (15.12.2026, F1): синтетичният панел носи ролите-мениджъри и
// `moveTicketToPanel` ги ТРИЕШЕ от канала при /escalate (преди панелът беше null → нищо).
describe("Д7 — /escalate на канал за обсъждане не маха ролите-мениджъри", () => {
  it("overwrite-ите на мениджърите остават; новият екип се добавя", async () => {
    const TARGET_ROLE = "666666666666666666";
    get.mockImplementation(async (url) => (String(url).includes("/bot/panel/")
      ? { data: { id: "p2", name: "Escalation", supportRoleIds: [TARGET_ROLE] } }
      : { data: { id: "t1", serverId: GUILD, creatorId: APPLICANT, applicationId: "a1", panelId: null, panel: { supportRoleIds: [MGR_ROLE], name: "Staff" } } }));
    post.mockResolvedValue({ data: { ok: true } });
    const channel = {
      isThread: () => false, parent: null, setParent: vi.fn(async () => {}), send: vi.fn(async () => ({})),
      permissionOverwrites: { delete: vi.fn(async () => {}), create: vi.fn(async () => {}) },
    };
    const i = {
      options: { getString: (n) => (n === "panel" ? "p2" : null) }, deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}),
      locale: "en", guildId: GUILD, channelId: "dc1", channel, guild: { id: GUILD, roles: { cache: new Map() } },
      user: { id: MANAGER, tag: "m" }, member: { roles: { cache: new Map([[MGR_ROLE, {}]]) }, permissions: { has: () => false } },
    };
    await escalateCmd.execute(i);
    expect(channel.permissionOverwrites.delete).not.toHaveBeenCalled();
    expect(channel.permissionOverwrites.create).toHaveBeenCalledWith(TARGET_ROLE, expect.anything());
  });
});
