// bot/src/__tests__/roleCatchUp.test.js
// 3.23.0 (docs/TEMP_ROLES_SPEC.md, ВР8) — какво е пропуснал ботът, докато не е слушал: временните роли и „пазачът на
// роли“. Бекендът е малка имитация СЪС СЪСТОЯНИЕ, за да се проверява изходът (кой каква роля има и какво е останало
// записано), а не само кои заявки са тръгнали. Истинският бекенд: backend/…/integration/roleCheck.integration.test.js.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";
import path from "node:path";
import { AuditLogEvent, Client, Collection, Events, GatewayIntentBits, PermissionFlagsBits as P, PermissionsBitField, Status } from "discord.js";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn(), patch: vi.fn() }));
vi.mock("../utils/api.js", async (orig) => ({ ...(await orig()), default: http, getServer: async () => ({ language: "en" }) }));
vi.mock("../utils/serverEventLog.js", async (orig) => ({ ...(await orig()), logServerEvent: vi.fn(async () => {}), isEventCategoryEnabled: async () => false }));
const brand = vi.hoisted(() => ({ pending: false }));
vi.mock("../services/clientManager.js", async (orig) => ({ ...(await orig()), brandPending: () => brand.pending }));

const tr = await import("../utils/tempRoles.js");
const { startRoleCatchUp, runRoleCatchUp, __test } = await import("../utils/roleCatchUp.js");
const { recheckMember, recheckServer } = await import("../utils/roleGaps.js");
const { saveRoles } = await import("../utils/stickyRoles.js");
const { memberCacheWarmer, createMemberCacheWarmer } = await import("../utils/memberCacheWarm.js");
const { setMainClient } = await import("../services/guildScope.js");
const { customClients } = await import("../services/clientManager.js");
const event = async (name) => (await import(`../events/${name}.js`)).default;
const [onAdd, onRemove, onUpdate, onBan, onUnban, onCreate] = await Promise.all(
  ["guildMemberAdd", "guildMemberRemove", "guildMemberUpdate", "guildBanAdd", "guildBanRemove", "guildCreate"].map(event));

const SID = "111111111111111111", USER = "222222222222222222", ROLE = "333333333333333333", BOT = "666666666666666666", BRAND = "666666666666666667";
const VIP = "333333333333333334", TOP = "333333333333333335";
const HOUR = 3_600_000;
const T0 = Date.parse("2026-12-25T12:00:00.000Z");
const at = (ms) => new Date(T0 + ms).toISOString();
const err = (code, extra = {}) => Object.assign(new Error(`discord ${code}`), { code, ...extra });
const down = () => Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED", isAxiosError: true });
const status = (n) => Object.assign(new Error(`status ${n}`), { isAxiosError: true, response: { status: n } });

// ─── Имитация на бекенда ─────────────────────────────────────────────────────
let db;
const respond = (data) => ({ data });
function backend(method, url, body) {
  if (db.down) throw down();
  const [path, query] = url.split("?");
  const params = new URLSearchParams(query);
  const m = (re) => re.exec(path)?.slice(1);
  let p;
  if (path === "/bot/role-check/servers") return respond({ serverIds: db.temp.length || db.saved.size ? [SID] : [] });
  if (m(/^\/bot\/role-check\/(\d+)$/)) {
    return respond({
      temp: db.temp.filter((r) => (r.appliedAt || r.lastError) && [null, r.userId].includes(params.get("userId")))
        .map(({ userId, roleId, appliedAt, createdAt }) => ({ userId, roleId, appliedAt, createdAt: createdAt ?? appliedAt })),
      saved: [...db.saved].filter(([id]) => [null, id].includes(params.get("userId"))).map(([userId, s]) => ({ userId, capturedAt: s.capturedAt })),
    });
  }
  if (path.endsWith("/members")) return respond({ userIds: [...new Set(db.temp.map((r) => r.userId))] });
  if ((p = m(/^\/bot\/temp-roles\/\d+\/member\/(\d+)$/))) {
    if (method === "delete") {
      const before = params.get("before");
      db.temp = db.temp.filter((r) => r.userId !== p[0] || (before && (r.appliedAt ?? r.createdAt) >= before));
      return respond({ ok: true });
    }
    return respond({ roles: db.temp.filter((r) => r.userId === p[0]).map(({ roleId, expiresAt, appliedAt }) => ({ roleId, expiresAt, appliedAt })) });
  }
  if ((p = m(/^\/bot\/temp-roles\/\d+\/member\/(\d+)\/(restored|missing|drop|sync)$/))) {
    const mine = db.temp.filter((r) => r.userId === p[0]);
    if (p[1] === "restored") {
      const hit = mine.filter((r) => body.roleIds.includes(r.roleId));
      hit.forEach((r) => { r.appliedAt = new Date().toISOString(); });
      return respond({ ok: true, roleIds: hit.map((r) => r.roleId) });
    }
    if (p[1] === "missing") mine.filter((r) => body.roleIds.includes(r.roleId)).forEach((r) => { r.appliedAt = null; });
    if (p[1] === "drop") db.temp = db.temp.filter((r) => !(r.userId === p[0] && body.roles.some((d) => d.roleId === r.roleId && d.appliedAt === r.appliedAt)));
    if (p[1] === "sync") db.temp = db.temp.filter((r) => r.userId !== p[0] || body.roleIds.includes(r.roleId) || !(r.appliedAt < body.checkedAt));
    return respond({ ok: true });
  }
  if ((p = m(/^\/bot\/member-roles\/\d+\/(\d+)$/))) {
    const snap = db.saved.get(p[0]), same = params.get("capturedAt") ?? body?.capturedAt;
    if (method !== "get" && same && snap?.capturedAt !== same) return respond({ ok: true });
    if (method === "delete") { db.saved.delete(p[0]); return respond({ ok: true }); }
    if (method === "post") { db.saved.set(p[0], { roleIds: body.roleIds.filter((id) => !db.temp.some((t) => t.userId === p[0] && t.roleId === id)), capturedAt: same ?? body.leftAt ?? new Date().toISOString() }); return respond({ ok: true }); }
    return respond({ roleIds: snap?.roleIds ?? [], capturedAt: snap?.capturedAt ?? null, enabled: true });
  }
  if (/^\/bot\/server\/\d+$/.test(path)) return respond({ stickyRolesEnabled: db.sticky, autoroleIds: db.autoroles });
  if (path.startsWith("/verification/bot/server/")) return respond({ panels: db.verify });
  if (path === "/bot/sticky-roles/servers") return respond({ serverIds: db.sticky ? [SID] : [] });
  return respond({});
}

// ─── Discord ─────────────────────────────────────────────────────────────────
function mkRole(id, position, perms = [], over = {}) {
  const r = { id, name: `role-${id}`, position, managed: false, permissions: new PermissionsBitField(perms), ...over };
  r.comparePositionTo = (o) => r.position - o.position;
  return r;
}
const audit = { entries: [], error: null, calls: 0 };
/** Един сървър през един бот. `people`: id → кога е влязъл; `has`: ролите му. */
function world({ botId = BOT, botPos = 10, botPerms = [P.ManageRoles, P.ViewAuditLog, P.BanMembers], roles = [mkRole(ROLE, 5), mkRole(VIP, 4)], shared = null } = {}) {
  const everyone = mkRole(SID, 0), botRole = mkRole(`8${botId.slice(1)}`, botPos, botPerms);
  const guild = { id: SID, ownerId: "555555555555555555", name: "T19C", available: true, memberCount: 3 };
  guild.roles = { cache: new Collection([everyone, botRole, ...roles].map((r) => [r.id, r])), fetch: vi.fn(async () => { throw err(10011); }) };
  // Хората са общи за двата бота, както в Discord.
  const state = shared || new Map();
  const cache = new Collection();
  const view = (id) => {
    const s = state.get(id);
    if (!s) return null;
    const rc = new Collection([...s.roles].filter((r) => guild.roles.cache.has(r)).map((r) => [r, guild.roles.cache.get(r)]));
    const m = { id, guild, client: guild.client, partial: false, joinedTimestamp: s.joined, user: { id, username: "u", tag: "u", bot: !!s.bot } };
    m.roles = {
      cache: rc,
      get highest() { return [...rc.values()].sort((a, b) => b.position - a.position)[0]; },
      add: vi.fn(async (r) => {
        const rid = r?.id || r;
        state.adds = (state.adds || 0) + 1;
        if (state.addError) throw state.addError;
        if (guild.roles.cache.get(rid).position >= botPos) throw err(50013);
        state.get(id).roles.add(rid); rc.set(rid, guild.roles.cache.get(rid));
        state.onAdd?.(rid);
      }),
      remove: vi.fn(async (r) => { const rid = r?.id || r; state.get(id).roles.delete(rid); rc.delete(rid); }),
    };
    m.permissions = new PermissionsBitField([...rc.values()].map((r) => r.permissions));
    return m;
  };
  state.set(botId, { joined: 0, roles: new Set([SID, botRole.id]) });
  const single = vi.fn(async (q) => {
    if (state.fetchError) throw state.fetchError;
    const id = typeof q === "string" ? q : q.user;
    const m = view(id);
    if (!m) throw err(10007);
    return m;
  });
  const all = vi.fn(() => { cache.clear(); for (const id of state.keys()) if (/^\d+$/.test(id)) cache.set(id, view(id)); });
  const client = { user: { id: botId }, listeners: new Map(), on(e, f) { this.listeners.set(e, [...(this.listeners.get(e) || []), f]); }, guilds: { cache: new Map([[SID, guild]]), fetch: vi.fn(async () => { throw err(10004); }) } };
  guild.client = client;
  guild.members = { cache, all, single, fetch: vi.fn(async (q) => (q === undefined ? all() : single(q))) };
  Object.defineProperty(guild.members, "me", { get: () => view(botId) });
  guild.bans = { fetch: vi.fn(async () => { throw err(10026); }) };
  guild.fetchAuditLogs = vi.fn(async ({ type, limit = 50, before } = {}) => {
    audit.calls++;
    if (audit.error) throw audit.error;
    const list = audit.entries.filter((e) => (type === undefined || e.action === type) && (!before || BigInt(e.id) < BigInt(before?.id ?? before)))
      .sort((a, b) => b.createdTimestamp - a.createdTimestamp).slice(0, limit);
    return { entries: new Collection(list.map((e) => [e.id, e])) };
  });
  client.gap = () => client.listeners.get(Events.GuildAvailable)?.forEach((f) => f(guild));
  return { guild, client, state, person: (id = USER) => state.get(id), view };
}
let seq = 0;
const punished = (userId, ms, action = AuditLogEvent.MemberKick) => {
  audit.entries.push({ id: String(1000 + ++seq), action, targetId: userId, target: { id: userId }, createdTimestamp: T0 + ms, executor: { id: "9", username: "mod" } });
};
const temp = (o = {}) => { db.temp.push({ userId: USER, roleId: ROLE, appliedAt: at(-2 * HOUR), expiresAt: at(5 * HOUR), ...o }); };
const saved = (roleIds, ms = -2 * HOUR, userId = USER) => db.saved.set(userId, { roleIds, capturedAt: at(ms) });
const join = (w, ms, roles = [], id = USER, o = {}) => w.state.set(id, { joined: T0 + ms, roles: new Set([SID, ...roles]), ...o });

/** Ботът току-що е тръгнал (или връзката му е нова) и проверката минава веднъж. */
async function boot(w, opts) {
  setMainClient(w.client);
  startRoleCatchUp(w.client, opts);
  w.client.gap();
  await runRoleCatchUp();
}

beforeEach(() => {
  vi.useFakeTimers({ now: T0, toFake: ["Date"] });
  vi.clearAllMocks();
  for (const m of ["log", "warn", "error"]) vi.spyOn(console, m).mockImplementation(() => {});
  db = { temp: [], saved: new Map(), sticky: true, autoroles: [], verify: [], down: false };
  Object.assign(audit, { entries: [], error: null, calls: 0 });
  brand.pending = false;
  customClients.clear();
  tr.__test.reset();
  __test.reset();
  for (const m of ["get", "post", "put", "delete"]) http[m].mockImplementation(async (url, body) => backend(m, url, body));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); setMainClient(null); });

const has = (w, roleId, id = USER) => w.person(id)?.roles.has(roleId);

// ─── ВР8.2 — временните роли ─────────────────────────────────────────────────
describe("временна роля: излязъл и влязъл, докато ботът е бил спрян", () => {
  it("ролята се връща, редът остава с пресен час на потвърждение", async () => {
    const w = world(); temp(); join(w, -HOUR);
    await boot(w);
    expect(has(w, ROLE)).toBe(true);
    expect(db.temp).toHaveLength(1);
    expect(db.temp[0].appliedAt).toBe(at(0));
  });
  it("и на сървър без „пазач на роли“: списъкът с членове не се тегли", async () => {
    db.sticky = false;
    const w = world(); temp(); join(w, -HOUR);
    await boot(w);
    expect(has(w, ROLE)).toBe(true);
    expect(w.guild.members.all).not.toHaveBeenCalled();
  });
  it("махната на ръка, без да е излизал → не се връща, записът се трие", async () => {
    const w = world(); temp(); join(w, -10 * HOUR);
    await boot(w);
    expect(has(w, ROLE)).toBe(false);
    expect(db.temp).toEqual([]);
  });
  it("върната при влизане, после махната на ръка, докато ботът е спрян → НЕ се връща втори път (ВР8.7)", async () => {
    const w = world(); temp(); join(w, -HOUR);
    await onAdd.execute(w.view(USER));
    expect(has(w, ROLE)).toBe(true);
    vi.setSystemTime(T0 + HOUR);
    w.person().roles.delete(ROLE);
    await boot(w);
    expect(has(w, ROLE)).toBe(false);
    expect(db.temp).toEqual([]);
  });
  it("има си я → нищо не се пипа", async () => {
    const w = world(); temp(); join(w, -10 * HOUR, [ROLE]);
    await boot(w);
    expect(db.temp).toMatchObject([{ appliedAt: at(-2 * HOUR) }]);
    expect(http.post).not.toHaveBeenCalled();
  });
  it("влязъл пак и вече я има (дал я е друг) → само часът се опреснява", async () => {
    const w = world(); temp(); join(w, -HOUR, [ROLE]);
    await boot(w);
    expect(db.temp).toMatchObject([{ appliedAt: at(0) }]);
  });
  it("няма го в сървъра → редът чака влизането му (ВР8.6)", async () => {
    const w = world(); temp();
    await boot(w);
    expect(db.temp).toHaveLength(1);
  });
  it("две роли: едната дадена преди излизането, другата след връщането и махната на ръка", async () => {
    const w = world(); temp(); temp({ roleId: VIP, appliedAt: at(-HOUR / 2) }); join(w, -HOUR);
    await boot(w);
    expect([has(w, ROLE), has(w, VIP)]).toEqual([true, false]);
    expect(db.temp.map((r) => r.roleId)).toEqual([ROLE]);
  });
  it("още непотвърден ред не се пипа: с него се занимава друг", async () => {
    const w = world(); temp({ appliedAt: null }); temp({ roleId: VIP }); join(w, -10 * HOUR, [VIP]);
    await boot(w);
    expect(db.temp).toHaveLength(2);
    expect(has(w, ROLE)).toBe(false);
  });
  it("махането на ролята от нас още върви → не се приема за ръчно", async () => {
    const w = world(); temp(); join(w, -10 * HOUR, [ROLE]);
    setMainClient(w.client);
    await tr.expireTempRole(w.client, { serverId: SID, userId: USER, roleId: ROLE });
    await boot(w);
    expect(db.temp).toHaveLength(1);
  });
  it("Discord не приема ролята → редът чака новия опит на бекенда; опасна роля не се дава", async () => {
    for (const role of [mkRole(ROLE, 12), mkRole(ROLE, 5, [P.Administrator])]) {
      db.temp = []; __test.reset(); tr.__test.reset();
      const w = world({ roles: [role] }); temp(); join(w, -HOUR);
      await boot(w);
      expect(has(w, ROLE)).toBe(false);
      expect(db.temp).toMatchObject([{ appliedAt: null }]);
    }
  });
  it("записът е изтрит, докато ролята се дава → тя се сваля: няма роля без срок", async () => {
    const w = world(); temp(); join(w, -HOUR);
    w.state.onAdd = () => { db.temp = []; };
    await boot(w);
    expect(has(w, ROLE)).toBe(false);
  });
  it("същото при обикновено влизане", async () => {
    const w = world(); temp(); join(w, 0);
    setMainClient(w.client);
    w.state.onAdd = () => { db.temp = []; };
    await onAdd.execute(w.view(USER));
    expect(has(w, ROLE)).toBe(false);
  });
});

// ─── ВР8.3, ВР8.10, ВР8.11 — „пазачът на роли“ ───────────────────────────────
describe("пазачът на роли: влязъл, докато ботът е бил спрян", () => {
  it("ролите се връщат и снимката се трие", async () => {
    const w = world(); saved([ROLE, VIP]); join(w, -HOUR);
    await boot(w);
    expect([has(w, ROLE), has(w, VIP)]).toEqual([true, true]);
    expect(db.saved.size).toBe(0);
  });
  it("няма го → снимката чака; за него няма отделна заявка към Discord", async () => {
    const w = world(); saved([ROLE]);
    await boot(w);
    expect(db.saved.size).toBe(1);
    expect(w.guild.members.single).not.toHaveBeenCalled();
  });
  it("списъкът с членове не дойде → нищо не се решава, следващият опит успява", async () => {
    const w = world(); saved([ROLE]); join(w, -HOUR);
    w.guild.members.all.mockImplementationOnce(() => { throw new Error("GuildMembersTimeout"); });
    await boot(w);
    expect(db.saved.size).toBe(1);
    await runRoleCatchUp();
    expect(has(w, ROLE)).toBe(true);
  });
  it("спряна от гарда роля не се помни повече: иначе се връщаше месеци по-късно", async () => {
    const w = world({ roles: [mkRole(ROLE, 5), mkRole(TOP, 6, [P.Administrator])] }); saved([ROLE, TOP]); join(w, -HOUR);
    await boot(w);
    expect([has(w, ROLE), has(w, TOP)]).toEqual([true, false]);
    expect(db.saved.size).toBe(0);
  });
  it("Discord падна при даването → ролята чака и се дава при следващата проверка", async () => {
    const w = world(); saved([ROLE]); join(w, -HOUR);
    w.state.addError = err(500);
    await boot(w);
    expect(db.saved.get(USER)?.roleIds).toEqual([ROLE]);
    w.state.addError = null;
    await runRoleCatchUp();
    expect(has(w, ROLE)).toBe(true);
    expect(db.saved.size).toBe(0);
  });
  it("ботовете се пропускат, без заявка за тях", async () => {
    const w = world(); saved([ROLE]); join(w, -HOUR, [], USER, { bot: true });
    await boot(w);
    expect(has(w, ROLE)).toBe(false);
    expect(w.guild.members.single).not.toHaveBeenCalled();
  });
  it("два наши бота: ролята е над главния, но не и над бранд бота → дава я бранд ботът, и при влизане, и при проверка", async () => {
    for (const run of [(w) => boot(w), async (w) => { setMainClient(w.client); await onAdd.execute(w.view(USER)); }]) {
      const roles = [mkRole(TOP, 15)];
      const main = world({ roles }), own = world({ botId: BRAND, botPos: 20, roles, shared: main.state });
      db.saved.clear(); __test.reset();
      saved([TOP]); join(main, -HOUR);
      customClients.set(SID, Object.assign(own.client, { isReady: () => true }));
      await run(main);
      expect(has(main, TOP)).toBe(true);
      expect(db.saved.size).toBe(0);
    }
  });
  it("бранд ботът още се свързва → проверката чака; при влизане ролята му не се забравя", async () => {
    const w = world({ roles: [mkRole(TOP, 15)] }); saved([TOP]); join(w, -HOUR);
    brand.pending = true;
    await boot(w);
    await onAdd.execute(w.view(USER));
    expect(db.saved.get(USER)?.roleIds).toEqual([TOP]);
    expect(http.get.mock.calls.some(([u]) => u === `/bot/role-check/${SID}`)).toBe(false);
  });
});

// ─── ВР8.4, ВР8.5 — наказанието остава ───────────────────────────────────────
describe("изгонен или баннат, докато ботът е бил спрян", () => {
  it.each([["изгонен", AuditLogEvent.MemberKick], ["баннат", AuditLogEvent.MemberBanAdd]])("%s и пак вътре → нищо не се връща, нищо не остава записано", async (_n, action) => {
    const w = world(); temp(); saved([VIP]); join(w, -HOUR);
    punished(USER, -1.5 * HOUR, action);
    await boot(w);
    expect([has(w, ROLE), has(w, VIP)]).toEqual([false, false]);
    expect([db.temp.length, db.saved.size]).toEqual([0, 0]);
  });
  it("още го няма → записите пак се трият: иначе се връщаха при влизането", async () => {
    const w = world(); temp(); saved([VIP]);
    punished(USER, -HOUR);
    await boot(w);
    expect([db.temp.length, db.saved.size]).toEqual([0, 0]);
  });
  it("наказание отпреди даването или на друг човек не пречи", async () => {
    const w = world(); temp(); saved([VIP]); join(w, -HOUR);
    punished(USER, -3 * HOUR); punished("999999999999999999", -HOUR);
    await boot(w);
    expect([has(w, ROLE), has(w, VIP)]).toEqual([true, true]);
  });
  it("над 100 записа в дневника → чете се и следващата страница", async () => {
    const w = world(); temp(); join(w, -HOUR);
    punished(USER, -1.9 * HOUR);
    for (let i = 0; i < 150; i++) punished("999999999999999999", -1.8 * HOUR + i * 1000);
    await boot(w);
    expect(has(w, ROLE)).toBe(false);
  });
  it("изгонването е записано миг преди снимката (дневникът закъснява) → снимката не се връща", async () => {
    const w = world(); saved([VIP], -HOUR); join(w, -HOUR / 2);
    punished(USER, -HOUR - 2000);
    await boot(w);
    expect(has(w, VIP)).toBe(false);
    expect(db.saved.size).toBe(0);
  });
  it("дневникът е по-дълъг, отколкото четем → за старото не се гадае: нито се връща, нито се трие", async () => {
    const w = world(); temp({ appliedAt: at(-9 * HOUR) }); temp({ roleId: VIP, appliedAt: at(-HOUR / 2) }); saved([VIP], -9 * HOUR);
    join(w, -HOUR / 4);
    for (let i = 2100; i > 0; i--) punished("999999999999999999", -HOUR - i * 1000); // по-новото е с по-голямо ID
    await boot(w);
    expect([has(w, ROLE), has(w, VIP)]).toEqual([false, true]);
    expect([db.temp.length, db.saved.size]).toEqual([2, 1]);
    expect(audit.calls).toBeLessThanOrEqual(21);
  });
  it("без право View Audit Log → важи като напускане (ВР4.2) и дневникът не се пита", async () => {
    const w = world({ botPerms: [P.ManageRoles] }); temp(); join(w, -HOUR);
    await boot(w);
    expect(has(w, ROLE)).toBe(true);
    expect(audit.calls).toBe(0);
  });
  it("дневникът не отговаря → не се гадае: нищо не се връща и не се трие, пробва се пак", async () => {
    const w = world(); temp(); saved([VIP]); join(w, -HOUR);
    audit.error = err(500);
    await boot(w);
    expect([has(w, ROLE), has(w, VIP), db.temp.length, db.saved.size]).toEqual([false, false, 1, 1]);
    audit.error = null;
    await runRoleCatchUp();
    expect([has(w, ROLE), has(w, VIP)]).toEqual([true, true]);
  });
  it("отбанен → записите и снимката се трият и при изключен дневник (ВР8.5)", async () => {
    const w = world(); temp(); saved([VIP]);
    await onUnban.execute({ guild: w.guild, client: w.client, user: { id: USER, username: "u" } });
    expect([db.temp.length, db.saved.size]).toEqual([0, 0]);
  });
});

describe("влязъл, преди пропуснатото да е прочетено (ВР8.4)", () => {
  /** Ботът току-що се е свързал, но обходът още не е минал. */
  const online = (w) => { setMainClient(w.client); startRoleCatchUp(w.client); w.client.gap(); };

  it("изгонен, докато ботът е бил спрян, влиза в първите секунди → нищо не се връща, нито сега, нито после", async () => {
    const w = world(); temp(); saved([VIP]); punished(USER, -HOUR);
    online(w); join(w, 0);
    await onAdd.execute(w.view(USER));
    expect([has(w, ROLE), has(w, VIP)]).toEqual([false, false]);
    await runRoleCatchUp();
    expect([has(w, ROLE), has(w, VIP), db.temp.length, db.saved.size]).toEqual([false, false, 0, 0]);
  });
  it("неизгонен → ролите се връщат веднага, без да чакат обхода; „Unverified“ не се дава на върнат „Verified“ (З3)", async () => {
    const w = world({ roles: [mkRole(ROLE, 5), mkRole(VIP, 4), mkRole(TOP, 3)] }); temp(); saved([VIP]);
    db.autoroles = [TOP]; db.verify = [{ grantRoleIds: [VIP], removeRoleIds: [TOP] }];
    online(w); join(w, 0);
    await onAdd.execute(w.view(USER));
    expect([has(w, ROLE), has(w, VIP), has(w, TOP)]).toEqual([true, true, false]);
  });
  it("дневникът не отговаря → ролите чакат; отговори ли, решава той", async () => {
    for (const kicked of [false, true]) {
      db.temp = []; db.saved.clear(); __test.reset(); tr.__test.reset(); audit.entries = [];
      const w = world(); temp(); saved([VIP]);
      if (kicked) punished(USER, -HOUR);
      online(w); join(w, 0);
      audit.error = err(500);
      await onAdd.execute(w.view(USER));
      expect([has(w, ROLE), has(w, VIP)]).toEqual([false, false]);
      audit.error = null;
      await runRoleCatchUp();
      expect([has(w, ROLE), has(w, VIP)]).toEqual([!kicked, !kicked]);
    }
  });
  it("дневникът мълчи с часове → проверката не се отказва и наказаният не си връща нищо", async () => {
    const GONE = "222222222222222229"; // и той е изгонен, но не се връща
    const w = world(); temp(); punished(USER, -HOUR); temp({ userId: GONE }); punished(GONE, -HOUR);
    online(w); audit.error = err(500);
    for (let i = 0; i < 1200; i++) await runRoleCatchUp();
    expect(audit.calls, "не повече от веднъж на час след първите опити").toBeLessThan(25);
    join(w, 0);
    await onAdd.execute(w.view(USER));
    expect(has(w, ROLE)).toBe(false);
    audit.error = null;
    for (let i = 0; i < 130; i++) await runRoleCatchUp();
    expect([has(w, ROLE), db.temp.length]).toEqual([false, 0]);
  });
  it("дневникът не стига до часа на записа (над 2000 изгонвания оттогава) → при влизане нищо не се връща", async () => {
    const w = world(); temp(); saved([VIP]); online(w);
    for (let i = 2100; i > 0; i--) punished("999999999999999999", -HOUR - i * 1000);
    join(w, 0);
    await onAdd.execute(w.view(USER));
    expect([has(w, ROLE), has(w, VIP)]).toEqual([false, false]);
    await runRoleCatchUp();
    expect([has(w, ROLE), has(w, VIP), db.temp.length, db.saved.size], "и не се трие: не знаем").toEqual([false, false, 1, 1]);
  });
  it("същото, но има само запазени роли → и те не се връщат", async () => {
    const w = world(); saved([VIP]); online(w);
    for (let i = 2100; i > 0; i--) punished("999999999999999999", -HOUR - i * 1000);
    join(w, 0);
    await onAdd.execute(w.view(USER));
    await runRoleCatchUp();
    expect([has(w, VIP), db.saved.size]).toEqual([false, 1]);
  });
  /** Масови банове, проверка, а после човек излиза сам пред бота, още с временната си роля (или с `roles`). */
  async function leavesAfterRaid(roles = [ROLE]) {
    const w = world(); temp(); online(w);
    for (let i = 2100; i > 0; i--) punished("999999999999999999", -HOUR - i * 1000);
    join(w, -10 * HOUR, roles);
    await runRoleCatchUp();
    const m = w.view(USER);
    w.state.delete(USER);
    await onRemove.execute(m);
    vi.setSystemTime(T0 + HOUR / 2);
    return w;
  }
  it("дневникът е къс, но сме го видели да излиза сам с ролята → връща се веднага", async () => {
    const w = await leavesAfterRaid();
    join(w, HOUR / 2);
    await onAdd.execute(w.view(USER));
    expect([has(w, ROLE), db.temp.length]).toEqual([true, 1]);
  });
  it("същото, но се е върнал, докато сме били спрени → връща я обходът", async () => {
    const w = await leavesAfterRaid();
    join(w, HOUR / 2);
    recheckServer(SID);
    await runRoleCatchUp();
    expect([has(w, ROLE), db.temp.length]).toEqual([true, 1]);
  });
  it("същото, но и дневникът след излизането е по-дълъг от прочетеното → пак не се знае", async () => {
    const w = await leavesAfterRaid();
    for (let i = 2100; i > 0; i--) punished("999999999999999998", HOUR / 2 - i * 100);
    recheckServer(SID);
    join(w, HOUR / 2);
    await onAdd.execute(w.view(USER));
    await runRoleCatchUp();
    expect([has(w, ROLE), db.temp.length]).toEqual([false, 1]);
  });
  it("същото, но е излязъл вече без ролята → не се връща: може да е изгонен по-рано", async () => {
    const w = await leavesAfterRaid([VIP]);
    join(w, HOUR / 2);
    await onAdd.execute(w.view(USER));
    await runRoleCatchUp();
    expect([has(w, ROLE), db.temp.length]).toEqual([false, 1]);
  });
  it("проверен е само един човек, а целият сървър още чака → за другите пак не се знае", async () => {
    const OTHER = "222222222222222223";
    const w = world(); temp(); punished(USER, -HOUR); temp({ userId: OTHER });
    online(w); join(w, -HOUR, [ROLE], OTHER);
    audit.error = err(500);
    for (let i = 0; i < 4; i++) await runRoleCatchUp(); // следващият опит за целия сървър е чак след няколко обхода
    audit.error = null;
    recheckMember(SID, OTHER);
    await runRoleCatchUp();
    audit.error = err(500);
    join(w, 0);
    await onAdd.execute(w.view(USER));
    expect(has(w, ROLE)).toBe(false);
  });
  it("след проверката влизането не пита дневника", async () => {
    const w = world(); temp(); online(w);
    await runRoleCatchUp();
    const n = audit.calls;
    join(w, 0);
    await onAdd.execute(w.view(USER));
    expect(has(w, ROLE)).toBe(true);
    expect(audit.calls).toBe(n);
  });
  it("нова връзка, докато проверката върви → пак не се знае: влизането пита дневника", async () => {
    const w = world(); temp(); online(w);
    const real = w.guild.fetchAuditLogs.getMockImplementation();
    w.guild.fetchAuditLogs.mockImplementationOnce(async (q) => { w.client.gap(); return real(q); });
    await runRoleCatchUp();
    punished(USER, 0); vi.setSystemTime(T0 + 1000); join(w, 1000);
    await onAdd.execute(w.view(USER));
    expect(has(w, ROLE)).toBe(false);
  });
  it("нова връзка точно когато обходът тръгва → сървърът пак се проверява, а не остава вечно „непрочетен“", async () => {
    const w = world(); temp({ userId: "999999999999999999" }); online(w); join(w, -HOUR);
    const real = http.get.getMockImplementation();
    http.get.mockImplementationOnce(async (url) => { w.client.gap(); return real(url); });
    await runRoleCatchUp(); await runRoleCatchUp();
    expect(await tr.restoreTempRole(w.client, { serverId: SID, userId: USER, roleId: ROLE })).toEqual({ ok: true });
  });
  it("баннат, докато бекендът не отговаря, и влязъл преди обхода → изтриването минава първо", async () => {
    const w = world(); temp(); saved([VIP]); setMainClient(w.client);
    await tr.isWatched(SID, USER);
    db.down = true;
    await onBan.execute({ guild: w.guild, client: w.client, user: { id: USER, username: "u" } });
    db.down = false;
    vi.setSystemTime(T0 + 5000); join(w, 5000);
    await onAdd.execute(w.view(USER));
    expect([has(w, ROLE), has(w, VIP)]).toEqual([false, false]);
    await runRoleCatchUp();
    expect([has(w, ROLE), has(w, VIP), db.temp.length, db.saved.size]).toEqual([false, false, 0, 0]);
  });
  it("изгонен и влязъл пак за миг, докато изгонването още се обработва → влизането го изчаква", async () => {
    vi.useRealTimers();
    const w = world(); const now = Date.now();
    temp({ appliedAt: new Date(now - HOUR).toISOString(), expiresAt: new Date(now + HOUR).toISOString() });
    join(w, now - T0 - HOUR, [ROLE]); setMainClient(w.client);
    const m = w.view(USER);
    w.state.delete(USER);
    const leaving = onRemove.execute(m);
    setTimeout(() => punished(USER, Date.now() - T0), 300); // записът в дневника закъснява
    join(w, now - T0 + 100);
    await Promise.all([leaving, onAdd.execute(w.view(USER))]);
    expect(has(w, ROLE)).toBe(false);
    expect(db.temp).toEqual([]);
  });
  /** Изгонен; записът в дневника излиза след 300 ms, а човекът е вътре пак след 100. */
  function kickedAndBack() {
    vi.useRealTimers();
    const w = world(); const now = Date.now();
    temp({ appliedAt: new Date(now - HOUR).toISOString(), expiresAt: new Date(now + HOUR).toISOString() });
    join(w, now - T0 - HOUR, [ROLE]); setMainClient(w.client);
    const m = w.view(USER);
    w.state.delete(USER);
    const leaving = onRemove.execute(m);
    setTimeout(() => punished(USER, Date.now() - T0), 300);
    join(w, now - T0 + 100);
    return { w, leaving };
  }
  it("същото, но ролята я връща обходът → и той изчаква изгонването", async () => {
    const { w, leaving } = kickedAndBack();
    recheckMember(SID, USER);
    await Promise.all([leaving, runRoleCatchUp()]);
    expect([has(w, ROLE), db.temp.length]).toEqual([false, 0]);
  });
  it("същото, но я връща бекендът → „опитай пак“, а после няма какво да връща", async () => {
    const { w, leaving } = kickedAndBack();
    expect(await tr.restoreTempRole(w.client, { serverId: SID, userId: USER, roleId: ROLE })).toEqual({ ok: false, code: "BOT_CONNECTING" });
    await leaving;
    expect([has(w, ROLE), db.temp.length]).toEqual([false, 0]);
  });
  it("/tr на току-що изгонен и върнал се човек изчаква изгонването: новият запис не се трие с него", async () => {
    const { w, leaving } = kickedAndBack();
    const MOD = "444444444444444444";
    join(w, 0, [], MOD); w.guild.ownerId = MOD;
    let leaveDone = false, atPut = null;
    leaving.then(() => { leaveDone = true; });
    http.put.mockImplementation(async () => { atPut = leaveDone; return respond({ id: "t1", created: true, previous: null, expiresAt: at(HOUR) }); });
    await tr.grantTempRole(w.client, { serverId: SID, actorId: MOD, userId: USER, roleId: ROLE, hours: 1, via: "command" });
    expect(atPut).toBe(true);
    await leaving;
  });
  it("собственият бот на сървъра още се свързва, а само той вижда дневника → влизането чака", async () => {
    const w = world({ botPerms: [P.ManageRoles] }); temp(); saved([VIP]); punished(USER, -HOUR);
    brand.pending = true;
    online(w); join(w, 0);
    await onAdd.execute(w.view(USER));
    expect([has(w, ROLE), has(w, VIP)]).toEqual([false, false]);
    const own = world({ botId: "666666666666666667", shared: w.state });
    customClients.set(SID, Object.assign(own.client, { isReady: () => true }));
    brand.pending = false;
    await runRoleCatchUp();
    expect([has(w, ROLE), has(w, VIP), db.temp.length, db.saved.size]).toEqual([false, false, 0, 0]);
  });
  it("изгонен човек извън кеша, докато бекендът мълчи → дневникът се чете втори път и изтриването не се губи", async () => {
    vi.useRealTimers();
    const w = world(); temp({ appliedAt: new Date(Date.now() - HOUR).toISOString(), expiresAt: new Date(Date.now() + HOUR).toISOString() }); setMainClient(w.client);
    db.down = true;
    setTimeout(() => punished(USER, Date.now() - T0), 300);
    await onRemove.execute({ id: USER, guild: w.guild, client: w.client, partial: true, user: { id: USER, username: "u" }, roles: { cache: new Collection() } });
    db.down = false;
    await runRoleCatchUp();
    expect(db.temp).toEqual([]);
  });
  it("сто души влизат наведнъж след старта → дневникът се чете веднъж за всички", async () => {
    const w = world(); const ids = Array.from({ length: 100 }, (_, i) => `222222222222222${100 + i}`);
    for (const id of ids) { saved([VIP], -HOUR, id); join(w, 0, [], id); }
    punished(ids[7], -HOUR / 2);
    online(w);
    await Promise.all(ids.map((id) => onAdd.execute(w.view(id))));
    expect(audit.calls).toBe(2); // изгонвания и банове
    expect(http.get.mock.calls.filter(([u]) => u.includes("/role-check/"))).toHaveLength(1);
    expect(ids.filter((id) => has(w, VIP, id))).toHaveLength(99);
    expect(has(w, VIP, ids[7])).toBe(false);
  });
  it("„Unverified“ е дадена, докато не се знае, а после се върне „Verified“ → „Unverified“ пада (З3)", async () => {
    const w = world({ roles: [mkRole(ROLE, 5), mkRole(VIP, 4), mkRole(TOP, 3)] }); saved([VIP]);
    db.autoroles = [TOP]; db.verify = [{ grantRoleIds: [VIP], removeRoleIds: [TOP] }];
    online(w); join(w, 0);
    audit.error = err(500);
    await onAdd.execute(w.view(USER));
    expect([has(w, VIP), has(w, TOP)]).toEqual([false, true]);
    audit.error = null;
    await runRoleCatchUp();
    expect([has(w, VIP), has(w, TOP)]).toEqual([true, false]);
  });
  it("„Unverified“ от самата снимка не се пипа, нито без върната роля за верификация", async () => {
    for (const [snapshot, verify] of [[[VIP, TOP], [VIP]], [[VIP], [ROLE]]]) {
      db.saved.clear(); __test.reset();
      const w = world({ roles: [mkRole(ROLE, 5), mkRole(VIP, 4), mkRole(TOP, 3)] }); saved(snapshot);
      db.verify = [{ grantRoleIds: verify, removeRoleIds: [TOP] }];
      join(w, -HOUR, [TOP]);
      await boot(w);
      expect([has(w, VIP), has(w, TOP)]).toEqual([true, true]);
    }
  });
  it("изгонен, докато ролите му още се връщат → остатъкът от снимката не я създава наново", async () => {
    const w = world(); saved([VIP, ROLE]); join(w, 0); setMainClient(w.client);
    w.state.onAdd = () => { db.saved.clear(); w.state.addError = err(10007); }; // изгонването е записано по средата
    await onAdd.execute(w.view(USER));
    expect(db.saved.size).toBe(0);
  });
  it("връзката още не е готова (discord.js мълчи за влизания) → проверката и връщането чакат", async () => {
    const w = world(); temp(); join(w, -HOUR);
    w.guild.shard = { status: Status.WaitingForGuilds };
    await boot(w);
    expect(has(w, ROLE)).toBe(false);
    __test.reset();
    expect(await tr.restoreTempRole(w.client, { serverId: SID, userId: USER, roleId: ROLE })).toEqual({ ok: false, code: "BOT_CONNECTING" });
    w.guild.shard.status = Status.Ready;
    recheckServer(SID);
    await runRoleCatchUp();
    expect(has(w, ROLE)).toBe(true);
  });
  it("бекендът сам връща роля, преди наказанията да са прочетени → отказ „опитай пак“; после може", async () => {
    const w = world(); temp({ userId: "999999999999999999" }); online(w); join(w, -HOUR);
    const ids = { serverId: SID, userId: USER, roleId: ROLE };
    expect(await tr.restoreTempRole(w.client, ids)).toEqual({ ok: false, code: "BOT_CONNECTING" });
    expect(has(w, ROLE)).toBe(false);
    await runRoleCatchUp();
    expect(await tr.restoreTempRole(w.client, ids)).toEqual({ ok: true });
  });
  it("роля, която бекендът още се опитва да върне: изгонен → записът се трие; неизгонен → не се пипа", async () => {
    for (const kicked of [true, false]) {
      db.temp = []; __test.reset(); audit.entries = [];
      const w = world(); temp({ appliedAt: null, lastError: "UNAVAILABLE", createdAt: at(-5 * HOUR) }); join(w, -HOUR);
      if (kicked) punished(USER, -2 * HOUR);
      await boot(w);
      expect(db.temp).toHaveLength(kicked ? 0 : 1);
      expect(has(w, ROLE)).toBe(false);
      expect(http.get.mock.calls.some(([u]) => u.endsWith(`/temp-roles/${SID}/member/${USER}`)), "не е за бота").toBe(false);
    }
  });
});

// ─── ВР8.13, ВР8.14 — без безкраен цикъл и без да се чакат едни други ─────────
describe("провалите имат край", () => {
  const OTHER = "222222222222222223";
  it("Discord не приема запазена роля → няколко опита и край, дори други хора в сървъра да имат събития", async () => {
    const w = world(); saved([VIP]); join(w, -HOUR); join(w, -HOUR, [], OTHER);
    w.state.addError = err(50013);
    await boot(w);
    for (let i = 0; i < 700; i++) { if (i % 5 === 0) recheckMember(SID, OTHER); await runRoleCatchUp(); }
    expect(w.state.adds).toBeGreaterThan(3);
    expect(w.state.adds).toBeLessThanOrEqual(9);
    expect(db.saved.get(USER)?.roleIds, "снимката чака следващото влизане").toEqual([VIP]);
  });
  it("никой наш бот няма Manage Roles → Discord не се пита изобщо, ролята чака", async () => {
    const w = world({ botPerms: [P.ViewAuditLog] }); saved([VIP]); join(w, -HOUR);
    await boot(w);
    await onAdd.execute(w.view(USER));
    expect(w.state.adds).toBeUndefined();
    expect(db.saved.get(USER)?.roleIds).toEqual([VIP]);
  });
  it("същото за временна роля: без Manage Roles Discord не се пита; записът остава", async () => {
    const w = world({ botPerms: [P.ViewAuditLog] }); temp(); join(w, -HOUR);
    await boot(w);
    expect(w.state.adds).toBeUndefined();
    expect(db.temp).toHaveLength(1);
  });
  it("списъкът с членове никога не идва → опитите имат край: наказанията вече са прочетени", async () => {
    const w = world(); saved([VIP]); join(w, -HOUR);
    w.guild.members.all.mockImplementation(() => { throw new Error("GuildMembersTimeout"); });
    await boot(w);
    for (let i = 0; i < 1200; i++) await runRoleCatchUp();
    expect(audit.calls).toBeLessThanOrEqual(2 * 9);
  });
  it("огромен сървър се проверява с минути → чакащите изтривания и другите сървъри не го чакат", async () => {
    const HUGE = "111111111111111118";
    const w = world(); temp(); join(w, -HOUR); setMainClient(w.client);
    w.client.guilds.cache.set(HUGE, { id: HUGE, available: true, members: { cache: new Collection() } });
    let release;
    http.get.mockImplementation(async (url) => {
      if (url === "/bot/role-check/servers") return respond({ serverIds: [HUGE, SID] });
      if (url.includes(HUGE)) return new Promise((r) => { release = () => r(respond({ temp: [], saved: [] })); });
      return backend("get", url);
    });
    recheckServer(HUGE);
    const slow = runRoleCatchUp();
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    saved([VIP], -HOUR, OTHER); db.down = true;
    await onUnban.execute({ guild: w.guild, client: w.client, user: { id: OTHER, username: "u" } });
    db.down = false;
    recheckServer(SID); recheckServer(HUGE);
    await runRoleCatchUp(); // следващият такт
    expect(db.saved.has(OTHER)).toBe(false);
    expect(has(w, ROLE)).toBe(true);
    const asked = () => http.get.mock.calls.filter(([u]) => u.includes(HUGE)).length;
    expect(asked(), "започнатият не се започва втори път").toBe(1);
    release();
    await slow;
    const again = runRoleCatchUp();
    await vi.waitFor(() => expect(asked(), "но новото прекъсване не се забравя").toBe(2));
    release();
    await again;
  });
  it("списъкът с членове не идва → временните роли пак се връщат", async () => {
    const w = world(); temp(); saved([VIP], -HOUR, OTHER); join(w, -HOUR);
    w.guild.members.all.mockImplementation(() => { throw new Error("GuildMembersTimeout"); });
    await boot(w);
    expect(has(w, ROLE)).toBe(true);
  });
  it("бавен сървър не държи другите", async () => {
    const SLOW = "111111111111111119";
    const w = world(); temp(); join(w, -HOUR); setMainClient(w.client);
    w.client.guilds.cache.set(SLOW, { id: SLOW, available: true, members: { cache: new Collection() } });
    let release;
    http.get.mockImplementation(async (url) => {
      if (url === "/bot/role-check/servers") return respond({ serverIds: [SLOW, SID] });
      if (url.includes(SLOW)) return new Promise((r) => { release = () => r(respond({ temp: [], saved: [] })); });
      return backend("get", url);
    });
    recheckServer(SLOW); recheckServer(SID);
    const pass = runRoleCatchUp();
    await vi.waitFor(() => expect(has(w, ROLE)).toBe(true));
    release();
    await pass;
  });
  it("бекендът замлъква или ни спира (429) по средата → обходът не пита за всеки от останалите", async () => {
    for (const failure of [down(), status(429)]) {
      db.temp = []; __test.reset(); tr.__test.reset();
      const w = world();
      for (let i = 100; i < 200; i++) { const id = `222222222222222${i}`; temp({ userId: id }); join(w, -HOUR, [], id); }
      http.post.mockImplementation(async () => { throw failure; });
      http.post.mockClear();
      await boot(w);
      expect(http.post.mock.calls.length).toBeLessThan(4);
      expect(db.temp).toHaveLength(100);
    }
  });
  it("Discord откаже ролята при влизане, после приеме → връща се при следващия обход", async () => {
    const w = world(); temp({ userId: OTHER }); setMainClient(w.client);
    saved([VIP]); join(w, 0);
    w.state.addError = err(500);
    await onAdd.execute(w.view(USER));
    expect(has(w, VIP)).toBe(false);
    w.state.addError = null;
    await runRoleCatchUp();
    expect(has(w, VIP)).toBe(true);
  });
  it("429 при един сървър → останалите не се питат в този обход, а чакат следващия", async () => {
    const w = world(); setMainClient(w.client);
    const ids = Array.from({ length: 50 }, (_, i) => `1111111111111112${10 + i}`);
    for (const id of ids) { w.client.guilds.cache.set(id, { id, available: true, members: { cache: new Collection() } }); recheckServer(id); }
    let limited = true;
    http.get.mockImplementation(async (url) => {
      if (url === "/bot/role-check/servers") return respond({ serverIds: ids });
      if (limited) throw status(429);
      return respond({ temp: [], saved: [] });
    });
    await runRoleCatchUp();
    expect(http.get.mock.calls.length).toBeLessThanOrEqual(1 + 3);
    limited = false; http.get.mockClear();
    for (let i = 0; i < 3; i++) await runRoleCatchUp();
    expect(new Set(http.get.mock.calls.map(([u]) => u)).size).toBe(1 + ids.length);
  });
  it("бекендът гърми само при записа на ролите, и при влизането още гърми → връщат се, щом запише", async () => {
    const w = world(); temp({ userId: OTHER }); setMainClient(w.client);
    const real = http.post.getMockImplementation();
    http.post.mockImplementation(async () => { throw status(500); });
    await saveRoles(SID, USER, [VIP]);
    join(w, 1000);
    await onAdd.execute(w.view(USER));
    expect(has(w, VIP)).toBe(false);
    http.post.mockImplementation(real);
    await runRoleCatchUp();
    expect(has(w, VIP)).toBe(true);
  });
  it("130 000 запазени снимки → проверката минава", async () => {
    const w = world(); saved([VIP]); join(w, -HOUR);
    for (let i = 0; i < 130_000; i++) db.saved.set(`3${String(i).padStart(17, "0")}`, { roleIds: [VIP], capturedAt: at(-HOUR) });
    await boot(w);
    expect(has(w, VIP)).toBe(true);
  });
});

// ─── ВР8.1, ВР8.9 — кога се проверява ────────────────────────────────────────
describe("кога се проверява", () => {
  it("сървър без записани роли не струва нищо повече от една заявка за всички", async () => {
    const w = world(); join(w, -HOUR);
    await boot(w);
    expect(http.get.mock.calls.map(([u]) => u)).toEqual(["/bot/role-check/servers"]);
    await runRoleCatchUp();
    expect(http.get).toHaveBeenCalledTimes(1);
  });
  it("бекендът още не е тръгнал → опитва се пак и успява, без загуба", async () => {
    const w = world(); temp(); join(w, -HOUR);
    db.down = true;
    await boot(w);
    for (let i = 0; i < 30; i++) await runRoleCatchUp();
    db.down = false;
    await runRoleCatchUp();
    expect(has(w, ROLE)).toBe(true);
  });
  it("Discord отказва за един сървър отново и отново → спира след няколко опита, не се върти вечно", async () => {
    const w = world(); temp(); join(w, -HOUR);
    w.state.fetchError = err(500);
    await boot(w);
    for (let i = 0; i < 9; i++) await runRoleCatchUp();
    expect(w.guild.members.single, "опити на обход 1, 2, 4 и 8, не на всеки").toHaveBeenCalledTimes(4);
    for (let i = 0; i < 300; i++) await runRoleCatchUp();
    const n = http.get.mock.calls.length;
    for (let i = 0; i < 300; i++) await runRoleCatchUp();
    expect(http.get.mock.calls.length).toBe(n);
    expect(db.temp, "нищо не е изтрито").toHaveLength(1);
  });
  it("сървърът е недостъпен (срив на Discord) → чака", async () => {
    const w = world(); temp(); join(w, -HOUR);
    w.guild.available = false;
    await boot(w);
    expect(has(w, ROLE)).toBe(false);
    w.guild.available = true;
    await runRoleCatchUp();
    expect(has(w, ROLE)).toBe(true);
  });
  it("поканен пак → проверява се и там", async () => {
    const w = world(); temp(); join(w, -HOUR);
    setMainClient(w.client);
    w.guild.channels = { cache: new Collection(), fetch: async () => null };
    await onCreate.execute(w.guild).catch(() => {});
    await runRoleCatchUp();
    expect(has(w, ROLE)).toBe(true);
  });
  it("бранд ботът гледа само своя сървър", async () => {
    const w = world(); temp(); join(w, -HOUR);
    await boot(w, { serverId: "123123123123123123" });
    expect(has(w, ROLE)).toBe(false);
  });
  it("влязъл, докато бекендът не отговаря → ролите се връщат, щом отговори", async () => {
    const w = world(); temp(); saved([VIP]);
    setMainClient(w.client);
    join(w, 0);
    db.down = true;
    await onAdd.execute(w.view(USER));
    db.down = false;
    await runRoleCatchUp();
    expect([has(w, ROLE), has(w, VIP)]).toEqual([true, true]);
  });
  it("същото, когато човекът има само запазени роли", async () => {
    const w = world(); saved([VIP]);
    setMainClient(w.client);
    expect(await tr.isWatched(SID, USER)).toBe(false);
    join(w, 0);
    db.down = true;
    await onAdd.execute(w.view(USER));
    db.down = false;
    await runRoleCatchUp();
    expect(has(w, VIP)).toBe(true);
  });
  it("нова връзка, докато ботът върви → списъкът с членове се тегли пак, без да се чака 10-минутният обход", async () => {
    const w = world(); saved([VIP], -HOUR, "999999999999999999");
    await boot(w);
    expect(w.guild.members.all).toHaveBeenCalledTimes(1);
    db.saved.clear(); temp(); join(w, -10 * HOUR, [ROLE]);
    w.client.isReady = () => true;
    w.client.gap();
    await runRoleCatchUp();
    await vi.waitFor(() => expect(w.guild.members.all).toHaveBeenCalledTimes(2));
  });
  it("махната на ръка, докато бекендът не отговаря → записът се трие, щом отговори", async () => {
    const w = world(); temp(); join(w, -10 * HOUR, [ROLE]);
    setMainClient(w.client);
    await tr.isWatched(SID, USER);
    const before = w.view(USER);
    w.person().roles.delete(ROLE);
    db.down = true;
    await onUpdate.execute(before, w.view(USER));
    db.down = false;
    await runRoleCatchUp();
    expect(db.temp).toEqual([]);
  });
});

describe("напуснал, докато бекендът не отговаря (ВР8.8)", () => {
  const leave = async (w) => { const m = w.view(USER); w.state.delete(USER); await onRemove.execute(m); };
  it("ролите се записват, щом отговори", async () => {
    const w = world(); join(w, -10 * HOUR, [ROLE]); setMainClient(w.client);
    vi.useRealTimers();
    db.down = true;
    await leave(w);
    db.down = false;
    await runRoleCatchUp();
    expect(db.saved.get(USER)?.roleIds).toEqual([ROLE]);
  });
  it("върнал се е преди това → ролите направо са му върнати", async () => {
    const w = world(); join(w, -10 * HOUR, [ROLE]); setMainClient(w.client);
    vi.useRealTimers();
    db.down = true;
    await leave(w);
    join(w, 0);
    await onAdd.execute(w.view(USER));
    db.down = false;
    await runRoleCatchUp();
    expect(has(w, ROLE)).toBe(true);
    expect(db.saved.size).toBe(0);
  });
  it("върнал се е, след като бекендът е отговорил, но преди обхода → ролите му се връщат веднага", async () => {
    const w = world(); join(w, -10 * HOUR, [ROLE]); setMainClient(w.client);
    vi.useRealTimers();
    db.down = true;
    await leave(w);
    db.down = false;
    join(w, 0);
    await onAdd.execute(w.view(USER));
    expect(has(w, ROLE)).toBe(true);
    await runRoleCatchUp();
    expect(db.saved.size, "върнатата снимка не се записва наново").toBe(0);
  });
  it("върнал се е, докато се чака одитният дневник → ролите пак му се връщат", async () => {
    const w = world(); join(w, -10 * HOUR, [ROLE]); setMainClient(w.client);
    vi.useRealTimers();
    const leaving = onRemove.execute(w.view(USER));
    join(w, 0);
    await Promise.all([leaving, onAdd.execute(w.view(USER))]);
    expect(has(w, ROLE)).toBe(true);
  });
  it("после баннат, когато бекендът вече отговаря → чакащите роли пак не се записват", async () => {
    const w = world(); join(w, -10 * HOUR, [ROLE]); setMainClient(w.client);
    vi.useRealTimers();
    db.down = true;
    await leave(w);
    db.down = false;
    await onBan.execute({ guild: w.guild, client: w.client, user: { id: USER, username: "u" } });
    await runRoleCatchUp();
    expect(db.saved.size).toBe(0);
  });
  it("баннат, докато записът на ролите му още пътува → записът не надживява бана", async () => {
    const w = world(); join(w, -10 * HOUR, [ROLE]); setMainClient(w.client);
    vi.useRealTimers();
    const real = http.post.getMockImplementation();
    http.post.mockImplementationOnce(async (...a) => { await new Promise((r) => setTimeout(r, 300)); return real(...a); });
    const leaving = leave(w);
    await vi.waitFor(() => expect(http.post.mock.calls.some(([u]) => u.endsWith(`/member-roles/${SID}/${USER}`))).toBe(true), { timeout: 3000 });
    await onBan.execute({ guild: w.guild, client: w.client, user: { id: USER, username: "u" } });
    await leaving;
    expect(db.saved.size).toBe(0);
  });
  it("напуснал втори път, преди да си получи ролите → пазят се и старите, и новите, с часа на първото напускане", async () => {
    const w = world(); join(w, -10 * HOUR, [ROLE]); setMainClient(w.client);
    vi.useRealTimers();
    db.down = true;
    await leave(w);
    db.down = false;
    const first = [...db.saved].length;
    join(w, 0, [VIP]);
    const between = new Date().toISOString();
    await leave(w);
    await runRoleCatchUp();
    expect(first).toBe(0);
    expect([...db.saved.get(USER).roleIds].sort()).toEqual([ROLE, VIP]);
    expect(db.saved.get(USER).capturedAt < between, "срок, изтекъл между двете, се вижда от бекенда").toBe(true);
  });
  it("закъснялата снимка носи часа на напускането: бекендът вади ролите, изтекли след него", async () => {
    const w = world(); join(w, -10 * HOUR, [ROLE]); setMainClient(w.client);
    vi.useRealTimers();
    const left = Date.now();
    db.down = true;
    await leave(w);
    db.down = false;
    await new Promise((r) => setTimeout(r, 1500));
    await runRoleCatchUp();
    const sent = http.post.mock.calls.filter(([u]) => u.endsWith(`/member-roles/${SID}/${USER}`)).at(-1)[1];
    expect(Date.parse(sent.leftAt) - left).toBeLessThan(1000);
  });
  it("хиляди чакащи → на части, без да изядат лимита на бота; 429 спира обхода", async () => {
    const w = world(); setMainClient(w.client);
    db.down = true;
    for (let i = 0; i < 200; i++) await onUnban.execute({ guild: w.guild, client: w.client, user: { id: `2222222222222${10000 + i}`, username: "u" } });
    db.down = false;
    const calls = () => http.delete.mock.calls.length;
    http.delete.mockImplementationOnce(async () => { throw status(429); });
    let n = calls();
    await runRoleCatchUp();
    expect(calls() - n).toBe(1);
    n = calls();
    await runRoleCatchUp();
    expect(calls() - n).toBeGreaterThanOrEqual(50);
    expect(calls() - n).toBeLessThanOrEqual(150);
    for (let i = 0; i < 5; i++) await runRoleCatchUp();
    n = calls();
    await runRoleCatchUp();
    expect(calls()).toBe(n);
  });
  it("после баннат → нищо не се записва, старата снимка и записите се трият", async () => {
    const w = world(); temp({ roleId: VIP }); saved([VIP]); join(w, -10 * HOUR, [ROLE]); setMainClient(w.client);
    await tr.isWatched(SID, USER);
    vi.useRealTimers();
    db.down = true;
    await leave(w);
    await onBan.execute({ guild: w.guild, client: w.client, user: { id: USER, username: "u" } });
    db.down = false;
    await runRoleCatchUp();
    expect([db.temp.length, db.saved.size]).toEqual([0, 0]);
  });
});

describe("изтриване, което бекендът не е чул (ВР8.4)", () => {
  it("роля, дадена след наказанието, остава със срока си", async () => {
    const w = world(); temp(); temp({ roleId: VIP }); setMainClient(w.client);
    db.down = true;
    await onUnban.execute({ guild: w.guild, client: w.client, user: { id: USER, username: "u" } });
    db.down = false;
    db.temp.find((r) => r.roleId === VIP).appliedAt = at(5000); // бекендът е отговорил и /tr е минало преди обхода
    await runRoleCatchUp();
    expect(db.temp.map((r) => r.roleId)).toEqual([VIP]);
  });
  it("грешка при един човек не спира другите, а окончателен отказ (4xx) не се повтаря", async () => {
    const w = world(); const OTHER = "222222222222222223"; setMainClient(w.client);
    saved([VIP]); saved([VIP], -HOUR, OTHER);
    db.down = true;
    for (const id of [USER, OTHER]) await onUnban.execute({ guild: w.guild, client: w.client, user: { id, username: "u" } });
    db.down = false;
    let code = 500;
    http.delete.mockImplementation(async (url) => {
      if (url.includes(USER)) throw status(code);
      return backend("delete", url);
    });
    await runRoleCatchUp();
    expect([...db.saved.keys()]).toEqual([USER]);
    code = 400;
    await runRoleCatchUp();
    const n = http.delete.mock.calls.length;
    await runRoleCatchUp();
    expect(http.delete.mock.calls.length).toBe(n);
  });
});

// ─── ВР8.9 — истинският discord.js, не имитация ──────────────────────────────
describe("нова връзка без продължение изчиства кеша на членовете", () => {
  const require = createRequire(import.meta.url);
  const handlers = path.join(path.dirname(require.resolve("discord.js")), "client", "websocket", "handlers");
  const GUILD_CREATE = require(path.join(handlers, "GUILD_CREATE.js")), READY = require(path.join(handlers, "READY.js"));
  const member = (id) => ({ user: { id, username: `u${id.slice(-1)}`, discriminator: "0" }, roles: [ROLE], joined_at: at(0), flags: 0 });
  const payload = { id: SID, name: "S", unavailable: false, owner_id: USER, roles: [], channels: [], threads: [], emojis: [], stickers: [], voice_states: [], presences: [], members: [member(BOT)], member_count: 2 };
  const session = (client) => {
    const shard = { id: 0, checkReady() {} };
    READY(client, { d: { user: { id: BOT, username: "b", discriminator: "0" }, guilds: [{ id: SID, unavailable: true }], application: { id: BOT, flags: 0 } } }, shard);
    GUILD_CREATE(client, { d: structuredClone(payload) }, shard);
  };

  it("списъкът се тегли пак и пазачът на роли продължава да вижда хората", async () => {
    const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
    setMainClient(client);
    startRoleCatchUp(client);
    session(client);
    const guild = client.guilds.cache.get(SID);
    const fetchAll = vi.spyOn(guild.members, "fetch").mockImplementation(async () => { guild.members._add(member(USER)); return guild.members.cache; });
    await memberCacheWarmer.ensure(guild);
    expect(guild.members.cache.has(USER)).toBe(true);

    session(client); // сесията е загубена: нов IDENTIFY в същия процес
    expect(guild.members.cache.has(USER), "discord.js е изчистил кеша").toBe(false);
    await memberCacheWarmer.ensure(guild);
    expect(fetchAll).toHaveBeenCalledTimes(2);
    expect(guild.members.cache.has(USER)).toBe(true);
    await client.destroy();
  });
  it("връзката е паднала, докато списъкът се тегли → полученото не минава за пълен списък", async () => {
    const w = world(); let finish;
    const own = createMemberCacheWarmer({ pauseMs: 0 });
    w.guild.members.fetch.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    const first = own.ensure(w.guild);
    own.forget(w.guild);
    finish();
    expect(await first).toBe(false);
    expect(await own.ensure(w.guild)).toBe(true);
    expect(w.guild.members.fetch).toHaveBeenCalledTimes(2);
  });
  it("без нова връзка списъкът не се тегли втори път", async () => {
    const w = world();
    const own = createMemberCacheWarmer({ listEnabledIds: async () => [SID], isEnabled: async () => true, pauseMs: 0 });
    await own.warmAll(w.client); await own.warmAll(w.client);
    expect(w.guild.members.all).toHaveBeenCalledTimes(1);
  });
});
