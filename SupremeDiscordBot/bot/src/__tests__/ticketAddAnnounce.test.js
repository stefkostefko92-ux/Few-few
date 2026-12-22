// bot/src/__tests__/ticketAddAnnounce.test.js
// 3.18.3 (собственикът, 17.12.2026): „когато добавя някого в тикета, трябва да се вижда, че е добавен“.
// Преди: /ticket add отговаряше само на добавящия (ephemeral), а добавянето от таблото — на никого.
// Сега: обява в канала на тикета (вижда я всеки в тикета), добавеният човек е споменат и получава
// известие — само той, никой друг (allowedMentions). Провал → няма обява.
import { describe, it, expect, vi, beforeEach } from "vitest";

process.env.API_SECRET = "test-secret";
const get = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: vi.fn(), patch: vi.fn(), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const ticketCmd = (await import("../commands/ticket.js")).default;
const { manageTicket } = await import("../utils/ticketManage.js");
const { t } = await import("../i18n/index.js");

const GUILD = "111111111111111111";
const ADDED = "444444444444444444";
const STAFF = "222222222222222222";

function channel({ thread = false, failAdd = false } = {}) {
  const fail = async () => { throw Object.assign(new Error("Missing Permissions"), { code: 50013 }); };
  return {
    id: "900000000000000001", guildId: GUILD, client: {},
    isThread: () => thread,
    send: vi.fn(async () => ({})),
    permissionOverwrites: { create: vi.fn(failAdd ? fail : async () => ({})), delete: vi.fn(), cache: new Map() },
    members: { add: vi.fn(failAdd ? fail : async () => ({})), remove: vi.fn() },
  };
}

function slash(ch) {
  return {
    options: { getSubcommand: () => "add", getUser: () => ({ id: ADDED, toString: () => `<@${ADDED}>` }) },
    deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}),
    locale: "en-US", guildId: GUILD, channelId: ch.id, channel: ch,
    user: { id: STAFF, toString: () => `<@${STAFF}>` },
    member: { roles: { cache: new Map() }, permissions: { has: () => true } },
    client: {},
  };
}

/** Обявата за добавяне: съобщение в канала, което споменава добавения и казва, че е добавен. */
function addAnnouncement(ch) {
  return ch.send.mock.calls.map((c) => c[0]).find((m) => JSON.stringify(m).includes(t("tkt.userAddedTitle", "en")));
}

beforeEach(() => {
  vi.clearAllMocks();
  get.mockResolvedValue({ data: { id: "t1", serverId: GUILD, panel: { supportRoleIds: [] } } });
});

describe("добавен човек в тикета се обявява в канала (3.18.3)", () => {
  it("/ticket add в канал → обява в канала: кой е добавен и от кого; пингва само добавения", async () => {
    const ch = channel();
    const i = slash(ch);
    await ticketCmd.execute(i);
    expect(ch.permissionOverwrites.create).toHaveBeenCalled();
    const msg = addAnnouncement(ch);
    expect(msg).toBeTruthy();
    expect(msg.content).toBe(`<@${ADDED}>`);
    expect(JSON.stringify(msg.embeds)).toContain(`<@${ADDED}>`);
    expect(JSON.stringify(msg.embeds)).toContain(`<@${STAFF}>`);
    expect(msg.allowedMentions).toEqual({ parse: [], users: [ADDED] });
    expect(i.editReply).toHaveBeenCalledWith(t("tkt.userAdded", "en", { user: `<@${ADDED}>` }));
  });

  it("/ticket add в нишка → същата обява", async () => {
    const ch = channel({ thread: true });
    await ticketCmd.execute(slash(ch));
    expect(ch.members.add).toHaveBeenCalledWith(ADDED);
    expect(addAnnouncement(ch)?.allowedMentions).toEqual({ parse: [], users: [ADDED] });
  });

  it("/ticket add пада (няма права) → няма обява", async () => {
    const ch = channel({ failAdd: true });
    await ticketCmd.execute(slash(ch));
    expect(addAnnouncement(ch)).toBeUndefined();
  });

  it("добавяне от таблото → същата обява в канала, пингва само добавения", async () => {
    const ch = channel();
    const member = { id: ADDED, toString: () => `<@${ADDED}>` };
    const guild = { id: GUILD, roles: { cache: new Map() }, members: { fetch: vi.fn(async () => member) } };
    const r = await manageTicket({ guild, channel: ch, action: "add", userId: ADDED });
    expect(r.ok).toBe(true);
    const msg = addAnnouncement(ch);
    expect(msg.content).toBe(`<@${ADDED}>`);
    expect(JSON.stringify(msg.embeds)).toContain(`<@${ADDED}>`);
    expect(msg.allowedMentions).toEqual({ parse: [], users: [ADDED] });
  });

  it("таблото: не е член на сървъра → нищо не се добавя и не се обявява", async () => {
    const ch = channel();
    const guild = { id: GUILD, roles: { cache: new Map() }, members: { fetch: vi.fn(async () => { throw new Error("Unknown Member"); }) } };
    const r = await manageTicket({ guild, channel: ch, action: "add", userId: ADDED });
    expect(r.ok).toBe(false);
    expect(ch.send).not.toHaveBeenCalled();
  });

  it("текстовете на обявата съществуват", () => {
    for (const k of ["tkt.userAddedTitle", "tkt.userAddedBody", "tkt.userAddedBodyBy"]) expect(t(k, "en")).not.toBe(k);
  });
});
