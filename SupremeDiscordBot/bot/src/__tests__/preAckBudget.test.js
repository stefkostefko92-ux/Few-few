// bot/src/__tests__/preAckBudget.test.js
// 3.18.0, К12 (docs/AGENCY_REMOVAL_SPEC.md) — бюджетът от 3 секунди. Писани ПРЕДИ кода.
//   К12.1 Едно взаимодействие има ЕДИН бюджет преди първия отговор: ≤ 2000 ms общо за всички стъпки.
//         Бутон на панел чака черния списък и панела ЗАЕДНО под една граница, не две по 2 s.
//   К12.2 Проверките за екип (`isStaffMember`) са под граница 1800 ms. При изтичане отговорът е
//         ефимерен „бавно, опитай пак“ (затворено при съмнение); кешът се попълва във фона; двете
//         контекстни менюта, които и без това правят ефимерен deferReply, го правят ПРЕДИ проверката.
//   К12.3 Черният списък остава отворен при изтичане, както досега.
//
// Изпълнява се реалният интерактивен диспечер с лъжливо време (vi.useFakeTimers) и подменен axios,
// който се държи като истинския: заявка без собствен `timeout` чака 10 s (api.js). Мери се на кой
// момент (в „фалшиви“ ms) е ПЪРВИЯТ отговор на взаимодействието — reply / deferReply / showModal.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

process.env.API_SECRET = "test-secret";

const h = vi.hoisted(() => ({ route: null }));

/** Като axios: без `timeout` в заявката важи 10 s на инстанцията (bot/src/utils/api.js). */
function axiosLike(url, cfg) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error("timeout of exceeded"), { code: "ECONNABORTED" })), cfg?.timeout ?? 10_000);
    Promise.resolve(h.route(url, cfg)).then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}
vi.mock("axios", () => ({
  default: {
    create: () => ({
      get: (url, cfg) => axiosLike(url, cfg),
      post: (url, body, cfg) => axiosLike(url, cfg),
      patch: (url, body, cfg) => axiosLike(url, cfg),
      delete: (url, cfg) => axiosLike(url, cfg),
      interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
    }),
  },
}));

const { MessageFlags } = await import("discord.js");
const { t, resolveLangSync } = await import("../i18n/index.js");
const { __testing: panelTesting, startBudget } = await import("../utils/panelCache.js");
const ic = await import("../events/interactionCreate.js");
const tagCmd = (await import("../commands/tag.js")).default;

const GUILD_BASE = 900000000000000000n;
let seq = 0;
const nextId = () => String(GUILD_BASE + BigInt(++seq));
const STAFF_ROLE = "600000000000000001";

const later = (ms, value) => new Promise((resolve) => setTimeout(() => resolve(value), ms));
const never = () => new Promise(() => {});
const ok = (data) => ({ data });

const ACKS = new Set(["reply", "deferReply", "showModal", "deferUpdate", "update"]);

function makeInteraction({ customId, kind = "button", values, staff = false, guildId = nextId(), userId = nextId(), command } = {}) {
  const log = [];
  const t0 = Date.now();
  const rec = (m, after) => vi.fn(async (p) => { log.push({ m, at: Date.now() - t0, p }); after?.(); return {}; });
  const i = {
    id: nextId(), guildId, channelId: nextId(), customId, values,
    user: { id: userId, username: "u", tag: "u#0" }, locale: "en-US",
    member: { permissions: { has: () => false }, roles: { cache: { has: (r) => staff && r === STAFF_ROLE } } },
    targetUser: { id: nextId(), username: "target" },
    targetMessage: { id: nextId(), author: { tag: "a#0" }, content: "x" },
    client: { commands: new Map(command ? [[command.name, command.cmd]] : []) },
    commandName: command?.name,
    deferred: false, replied: false,
    isChatInputCommand: () => kind === "slash",
    isContextMenuCommand: () => false,
    isAutocomplete: () => false,
    isButton: () => kind === "button",
    isStringSelectMenu: () => kind === "select",
    isModalSubmit: () => false,
    isMessageComponent: () => kind === "button" || kind === "select",
    isRoleSelectMenu: () => false,
    isChannelSelectMenu: () => false,
  };
  i.reply = rec("reply", () => { i.replied = true; });
  i.deferReply = rec("deferReply", () => { i.deferred = true; });
  i.deferUpdate = rec("deferUpdate", () => { i.deferred = true; });
  i.update = rec("update");
  i.showModal = rec("showModal", () => { i.replied = true; });
  i.editReply = rec("editReply");
  i.followUp = rec("followUp");
  i.log = log;
  return i;
}

const firstAck = (i) => i.log.find((e) => ACKS.has(e.m));
const textOf = (p) => (typeof p === "string" ? p : p?.content ?? "");
const said = (i) => i.log.filter((e) => e.m === "reply" || e.m === "editReply" || e.m === "followUp").map((e) => textOf(e.p));
const isEphemeral = (p) => typeof p === "object" && p !== null && (Number(p.flags) & Number(MessageFlags.Ephemeral)) !== 0;

/** Пуска `fn` и върти фалшивото време до `ms`. */
async function drive(fn, ms = 12_000) {
  const p = fn();
  p.catch(() => {});
  await vi.advanceTimersByTimeAsync(ms);
  await p.catch(() => {});
}

beforeEach(() => {
  vi.useFakeTimers();
  panelTesting.panelCache.clear();
  panelTesting.inflight.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); h.route = null; });

const PANEL_TIMEOUT = 2200; // К12.1: 2000 + малък запас за обработка
const STAFF_SLOW_MAX = 1900; // К12.2: граница 1800 + малък запас

// ─── К12.1 — един бюджет за панелните бутони и менюта ────────────────────────
describe("К12.1 — панелен бутон/меню: черният списък и панелът под ЕДНА граница", () => {
  const CASES = [
    ["panel_button:p1:b1", "button", undefined],
    ["panel_select:p1", "select", ["b1"]],
    ["panel_select_multi", "select", ["p1:b1"]],
  ];

  describe.each(CASES)("%s", (customId, kind, values) => {
    const open = () => makeInteraction({ customId, kind, values });
    const panel = { id: "p1", name: "Support", buttons: [] }; // бутон b1 липсва → ack + „buttonNotFound“, без мрежа след това

    it.each([
      ["и двете бавни, но под таванa (1900 + 1900 ms) — не се събират до 3800", 1900, 1900],
      ["1000 + 1500 ms — сборът 2500 над бюджета", 1000, 1500],
    ])("първият отговор е ≤ 2200 ms, когато %s", async (_n, blMs, panelMs) => {
      h.route = (url) => {
        if (url.includes("/blacklisted")) return later(blMs, ok({ blacklisted: false }));
        if (url.includes("/bot/panel/")) return later(panelMs, ok(panel));
        return never();
      };
      const i = open();
      await drive(() => ic.default.execute(i));
      const ack = firstAck(i);
      expect(ack, "никакъв отговор до края").toBeTruthy();
      expect(ack.at).toBeLessThanOrEqual(PANEL_TIMEOUT);
    });

    it("бекенд, който не отговаря никога: първият отговор е ≤ 2200 ms (не 2 s + 2 s)", async () => {
      h.route = () => never();
      const i = open();
      await drive(() => ic.default.execute(i));
      const ack = firstAck(i);
      expect(ack, "никакъв отговор до края").toBeTruthy();
      expect(ack.at).toBeLessThanOrEqual(PANEL_TIMEOUT);
    });

    it("К12.3: черният списък не отговаря, панелът е мигновен → потокът минава (отворено при изтичане), без отказ", async () => {
      h.route = (url) => (url.includes("/blacklisted") ? never() : url.includes("/bot/panel/") ? Promise.resolve(ok(panel)) : never());
      const i = open();
      await drive(() => ic.default.execute(i));
      const ack = firstAck(i);
      expect(ack).toBeTruthy();
      expect(ack.at).toBeLessThanOrEqual(PANEL_TIMEOUT);
      expect(said(i)).not.toContain(t("error.blacklisted", resolveLangSync(i)));
      expect(said(i)).toContain(t("tkt.buttonNotFound", resolveLangSync(i))); // стигна до панела
    });
  });
});

// ─── К12.1 — бутоните на тикет и слаш командите ───────────────────────────────
describe("К12.1 — бутон на тикет и слаш команда", () => {
  it("ticket: бутон при бекенд, който не отговаря: първият отговор („бавно“) е ≤ 2200 ms (не 2500)", async () => {
    h.route = () => never();
    const i = makeInteraction({ customId: "ticket:claim:t1", kind: "button" });
    await drive(() => ic.default.execute(i));
    const ack = firstAck(i);
    expect(ack, "никакъв отговор до края").toBeTruthy();
    expect(ack.at).toBeLessThanOrEqual(PANEL_TIMEOUT);
    expect(textOf(ack.p)).toBe(t("tkt.slow", resolveLangSync(i)));
  });

  it("К12.3: слаш команда с черен списък, който не отговаря → командата се изпълнява ≤ 2200 ms, без отказ", async () => {
    h.route = () => never();
    const exec = vi.fn(async () => {});
    const i = makeInteraction({ kind: "slash", command: { name: "ping", cmd: { execute: exec } } });
    let calledAt = null;
    exec.mockImplementation(async () => { calledAt = Date.now() - start; });
    const start = Date.now();
    await drive(() => ic.default.execute(i));
    expect(exec).toHaveBeenCalledTimes(1);
    expect(calledAt).toBeLessThanOrEqual(PANEL_TIMEOUT);
    expect(said(i)).not.toContain(t("error.blacklisted", resolveLangSync(i)));
  });
});

// ─── К12.2 — проверките за екип ──────────────────────────────────────────────
describe("К12.2 — контекстните менюта: deferReply ПРЕДИ проверката, „бавно“ при изтичане", () => {
  const MENUS = [
    ["Open ticket for user", () => ic.handleOpenTicketForUserContextMenu],
    ["Reply with tag", () => ic.handleReplyWithTagContextMenu],
  ];

  describe.each(MENUS)("%s", (_name, getHandler) => {
    it("ефимерният deferReply е първото нещо — още преди бекендът да е отговорил", async () => {
      h.route = () => never();
      const i = makeInteraction({ kind: "context" });
      const p = getHandler()(i);
      p.catch(() => {});
      await vi.advanceTimersByTimeAsync(0);
      expect(i.deferReply).toHaveBeenCalledTimes(1);
      expect(isEphemeral(i.deferReply.mock.calls[0][0])).toBe(true);
      expect(i.reply).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(12_000);
      await p.catch(() => {});
    });

    it("бавен getServer → ефимерно „бавно, опитай пак“ ≤ 1900 ms през editReply; нищо повече не се тегли (затворено при съмнение)", async () => {
      const urls = [];
      h.route = (url) => { urls.push(url); return never(); };
      const i = makeInteraction({ kind: "context", staff: true });
      await drive(() => getHandler()(i));
      const slow = t("tkt.slow", resolveLangSync(i));
      const hit = i.log.find((e) => e.m === "editReply" && textOf(e.p) === slow);
      expect(hit, `казано: ${JSON.stringify(said(i))}`).toBeTruthy();
      expect(hit.at).toBeLessThanOrEqual(STAFF_SLOW_MAX);
      expect(i.reply).not.toHaveBeenCalled(); // след defer „reply“ хвърля — само editReply
      expect(urls.filter((u) => !u.includes("/bot/server/"))).toEqual([]);
    });
  });

  // DC3: след deferReply имаме 15 минути — остатъкът от 3-секундния бюджет вече не важи. Бавен
  // черен списък (≈1900 ms от часовника на взаимодействието) не бива да обезсили проверката за екип.
  describe.each(MENUS)("DC3 — %s: бавен черен списък + бавен, но достатъчен getServer", (_name, getHandler) => {
    it("човек от екипа не получава „бавно“, когато часовникът вече е изяден преди defer-а", async () => {
      const guildId = nextId();
      h.route = (url) => (url.includes("/bot/server/")
        ? later(100, ok({ panels: [{ supportRoleIds: [STAFF_ROLE] }] }))
        : never());
      const i = makeInteraction({ kind: "context", staff: true, guildId });
      startBudget(i); // часовникът на диспечера (interactionCreate.js:96)
      await vi.advanceTimersByTimeAsync(1900); // черният списък е отнел почти всичко
      await drive(() => getHandler()(i));
      expect(i.deferReply).toHaveBeenCalledTimes(1);
      expect(said(i), `казано: ${JSON.stringify(said(i))}`).not.toContain(t("tkt.slow", resolveLangSync(i)));
      expect(said(i).join(" ")).not.toMatch(/Manage Messages|support role/);
    });
  });

  it("повторният опит се обслужва от кеша: късният getServer попълва ролите във фона, вторият опит минава без втора заявка", async () => {
    const guildId = nextId();
    const urls = [];
    h.route = (url) => {
      urls.push(url);
      if (url.includes("/bot/server/")) return later(5000, ok({ panels: [{ supportRoleIds: [STAFF_ROLE] }] }));
      if (url.includes("/bot/tag/")) return Promise.resolve(ok([]));
      return never();
    };
    const first = makeInteraction({ kind: "context", staff: true, guildId });
    await drive(() => ic.handleReplyWithTagContextMenu(first), 6000);
    expect(said(first)).toContain(t("tkt.slow", resolveLangSync(first)));

    const retry = makeInteraction({ kind: "context", staff: true, guildId });
    await drive(() => ic.handleReplyWithTagContextMenu(retry), 1000);
    expect(urls.filter((u) => u.includes("/bot/server/"))).toHaveLength(1); // нова заявка за екипа няма
    expect(urls.some((u) => u.includes("/bot/tag/"))).toBe(true); // проверката мина — стигна до етикетите
    expect(said(retry)).not.toContain(t("tkt.slow", resolveLangSync(retry)));
    expect(retry.log.some((e) => e.m === "editReply")).toBe(true);
  });

  it("човек без право: бърз отговор на бекенда → отказът си е отказ, не „бавно“ (двете състояния не се смесват)", async () => {
    h.route = (url) => (url.includes("/bot/server/") ? Promise.resolve(ok({ panels: [{ supportRoleIds: [STAFF_ROLE] }] })) : never());
    const i = makeInteraction({ kind: "context", staff: false });
    await drive(() => ic.handleReplyWithTagContextMenu(i));
    expect(said(i)).not.toContain(t("tkt.slow", resolveLangSync(i)));
    expect(said(i).join(" ")).toMatch(/Manage Messages|support role/);
  });
});

describe("К12.2 — /tag: проверката за екип е под 1800 ms във всички подкоманди", () => {
  it.each(["add", "remove", "list", "use"])("/tag %s при бавен getServer → ефимерно „бавно“ ≤ 1900 ms, без публичен defer и без действие", async (sub) => {
    const urls = [];
    h.route = (url, cfg) => { urls.push({ url, cfg }); return never(); };
    const i = makeInteraction({ kind: "slash", staff: true });
    i.options = { getSubcommand: () => sub, getString: () => "name" };
    await drive(() => tagCmd.execute(i));

    const ack = firstAck(i);
    expect(ack, "никакъв отговор до края").toBeTruthy();
    expect(ack.at).toBeLessThanOrEqual(STAFF_SLOW_MAX);
    expect(ack.m).toBe("reply");
    expect(textOf(ack.p)).toBe(t("tkt.slow", resolveLangSync(i)));
    expect(isEphemeral(ack.p)).toBe(true);
    expect(i.deferReply).not.toHaveBeenCalled(); // /tag use е публичен: defer без Ephemeral би направил отказа публичен
    expect(urls.filter((u) => !u.url.includes("/bot/server/"))).toEqual([]); // нито етикети, нито запис
  });
});
