// bot/src/__tests__/ticketRemoveAnnounce.test.js
// 3.18.4 (собственикът, 17.12.2026): „трябва да излиза и когато даден човек е премахнат от тикета“.
// Преди: /ticket remove отговаряше само на премахващия (ephemeral), а премахването от таблото — на
// никого. Сега: обява в канала на тикета, както при добавяне (3.18.3).
// Разликата с добавянето: премахнатият вече НЕ вижда канала — споменаване, което го пингва, би му
// дало известие към канал, който не може да отвори. Затова обявата не пингва никого
// (allowedMentions: parse [] и без users); името стои в embed-а (там споменаване не пингва).
// Провал → няма обява.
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
const REMOVED = "444444444444444444";
const STAFF = "222222222222222222";
const LANGS = ["en", "bg", "de", "es", "fr", "it", "nl", "pl"];

function channel({ thread = false, failRemove = false, overwrite = null } = {}) {
  const fail = async () => { throw Object.assign(new Error("Missing Permissions"), { code: 50013 }); };
  return {
    id: "900000000000000001", guildId: GUILD, client: {},
    isThread: () => thread,
    send: vi.fn(async () => ({})),
    permissionOverwrites: { create: vi.fn(), delete: vi.fn(failRemove ? fail : async () => ({})), cache: new Map(overwrite ? [[REMOVED, overwrite]] : []) },
    members: { add: vi.fn(), remove: vi.fn(failRemove ? fail : async () => ({})) },
  };
}

function slash(ch) {
  return {
    options: { getSubcommand: () => "remove", getUser: () => ({ id: REMOVED, toString: () => `<@${REMOVED}>` }) },
    deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}),
    locale: "en-US", guildId: GUILD, channelId: ch.id, channel: ch,
    user: { id: STAFF, toString: () => `<@${STAFF}>` },
    member: { roles: { cache: new Map() }, permissions: { has: () => true } },
    client: {},
  };
}

const guildWith = (member) => ({
  id: GUILD, roles: { cache: new Map() },
  members: { fetch: vi.fn(async () => { if (!member) throw new Error("Unknown Member"); return member; }) },
});

/** Обявата за премахване: съобщение в канала със заглавието „Member Removed“. */
function removeAnnouncement(ch) {
  return ch.send.mock.calls.map((c) => c[0]).find((m) => JSON.stringify(m).includes(t("tkt.userRemovedTitle", "en")));
}

beforeEach(() => {
  vi.clearAllMocks();
  get.mockResolvedValue({ data: { id: "t1", serverId: GUILD, panel: { supportRoleIds: [] } } });
});

describe("премахнат човек от тикета се обявява в канала (3.18.4)", () => {
  it("/ticket remove в канал → обява: кой е премахнат и от кого; не пингва никого", async () => {
    const ch = channel();
    const i = slash(ch);
    await ticketCmd.execute(i);
    expect(ch.permissionOverwrites.delete).toHaveBeenCalled();
    const msg = removeAnnouncement(ch);
    expect(msg, "няма обява в канала").toBeTruthy();
    expect(msg.content).toBeUndefined();
    expect(JSON.stringify(msg.embeds)).toContain(`<@${REMOVED}>`);
    expect(JSON.stringify(msg.embeds)).toContain(`<@${STAFF}>`);
    expect(msg.allowedMentions).toEqual({ parse: [] });
    expect(i.editReply).toHaveBeenCalledWith(t("tkt.userRemoved", "en", { user: `<@${REMOVED}>` }));
  });

  it("/ticket remove в нишка → същата обява", async () => {
    const ch = channel({ thread: true });
    await ticketCmd.execute(slash(ch));
    expect(ch.members.remove).toHaveBeenCalledWith(REMOVED);
    expect(removeAnnouncement(ch)?.allowedMentions).toEqual({ parse: [] });
  });

  it("/ticket remove пада (няма права) → няма обява", async () => {
    const ch = channel({ failRemove: true });
    await ticketCmd.execute(slash(ch));
    expect(removeAnnouncement(ch)).toBeUndefined();
  });

  it("премахване от таблото (член на сървъра) → обява, без пинг", async () => {
    const ch = channel();
    const r = await manageTicket({ guild: guildWith({ id: REMOVED }), channel: ch, action: "remove", userId: REMOVED });
    expect(r.ok).toBe(true);
    const msg = removeAnnouncement(ch);
    expect(JSON.stringify(msg.embeds)).toContain(`<@${REMOVED}>`);
    expect(msg.allowedMentions).toEqual({ parse: [] });
  });

  it("таблото, нишка → обява", async () => {
    const ch = channel({ thread: true });
    const r = await manageTicket({ guild: guildWith({ id: REMOVED }), channel: ch, action: "remove", userId: REMOVED });
    expect(r.ok).toBe(true);
    expect(removeAnnouncement(ch)).toBeTruthy();
  });

  it("таблото, напуснал сървъра, но с лично право в канала → правото се маха и се обявява", async () => {
    const ow = { type: 1, delete: vi.fn(async () => ({})) };
    const ch = channel({ overwrite: ow });
    const r = await manageTicket({ guild: guildWith(null), channel: ch, action: "remove", userId: REMOVED });
    expect(r.ok).toBe(true);
    expect(ow.delete).toHaveBeenCalled();
    expect(removeAnnouncement(ch)).toBeTruthy();
  });

  it("таблото: не е в тикета (няма член, няма право) → нищо не се обявява", async () => {
    const ch = channel();
    const r = await manageTicket({ guild: guildWith(null), channel: ch, action: "remove", userId: REMOVED });
    expect(r.ok).toBe(false);
    expect(ch.send).not.toHaveBeenCalled();
  });

  it("таблото: провал на Discord → няма обява", async () => {
    const ch = channel({ failRemove: true });
    await expect(manageTicket({ guild: guildWith({ id: REMOVED }), channel: ch, action: "remove", userId: REMOVED })).rejects.toThrow();
    expect(removeAnnouncement(ch)).toBeUndefined();
  });

  it("текстовете съществуват на всичките 8 езика и пазят {{user}} / {{by}}", () => {
    for (const l of LANGS) {
      for (const k of ["tkt.userRemovedTitle", "tkt.userRemovedBody", "tkt.userRemovedBodyBy"]) {
        expect(t(k, l), `${l}:${k}`).not.toBe(k);
      }
      expect(t("tkt.userRemovedBody", l, { user: "@U" }), l).toContain("@U");
      const by = t("tkt.userRemovedBodyBy", l, { user: "@U", by: "@S" });
      expect(by, l).toContain("@U");
      expect(by, l).toContain("@S");
    }
  });
});
