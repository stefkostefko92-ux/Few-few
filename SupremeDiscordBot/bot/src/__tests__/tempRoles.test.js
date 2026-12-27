// bot/src/__tests__/tempRoles.test.js
// 3.20.0 (docs/TEMP_ROLES_SPEC.md) — временни роли: правата, даването, махането, събитията и двете команди.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ApplicationCommandOptionType, Collection, MessageFlags, PermissionFlagsBits, PermissionsBitField } from "discord.js";

const BG_SID = vi.hoisted(() => "999999999999999999"); // сървър с български в таблото
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn(), patch: vi.fn() }));
vi.mock("../utils/api.js", async (orig) => ({ ...(await orig()), default: http, getServer: async (id) => ({ language: id === BG_SID ? "bg" : /^lang-(..)$/.exec(id)?.[1] ?? "en" }) }));
const log = vi.hoisted(() => ({ cause: vi.fn() }));
vi.mock("../utils/serverEventLog.js", async (orig) => ({ ...(await orig()), logServerEvent: vi.fn(async () => {}), isEventCategoryEnabled: async () => false, fetchRemovalCause: (...a) => log.cause(...a) }));

const brand = vi.hoisted(() => ({ pending: false }));
vi.mock("../services/clientManager.js", async (orig) => ({ ...(await orig()), brandPending: () => brand.pending }));

const tr = await import("../utils/tempRoles.js");
const { setMainClient } = await import("../services/guildScope.js");
const { customClients } = await import("../services/clientManager.js");
const { t } = await import("../i18n/index.js");
const cmdTr = (await import("../commands/tr.js")).default;
const cmdLeft = (await import("../commands/trleft.js")).default;
const onAdd = (await import("../events/guildMemberAdd.js")).default;
const onRemove = (await import("../events/guildMemberRemove.js")).default;
const onUpdate = (await import("../events/guildMemberUpdate.js")).default;
const onBan = (await import("../events/guildBanAdd.js")).default;
const onRoleDelete = (await import("../events/roleDelete.js")).default;

const SID = "111111111111111111", USER = "222222222222222222", ROLE = "333333333333333333", MOD = "444444444444444444", OWNER = "555555555555555555", BOT = "666666666666666666";
const P = PermissionFlagsBits;
const err = (code, extra = {}) => Object.assign(new Error(`discord ${code}`), { code, ...extra });

function mkRole(id, position, perms = [], over = {}) {
  const r = { id, name: `role-${id.slice(0, 3)}`, position, managed: false, permissions: new PermissionsBitField(perms), ...over };
  r.comparePositionTo = (o) => r.position - o.position;
  return r;
}

/** Сървър: бот (роля 10), модератор (роля 8, Manage Roles), човек, роля VIP (5). */
function world({ role = mkRole(ROLE, 5), botPerms = [P.ManageRoles], modPerms = [P.ManageRoles], modPos = 8, botPos = 10, timedOut = false } = {}) {
  const everyone = mkRole(SID, 0), modRole = mkRole("777777777777777777", modPos, modPerms), botRole = mkRole("888888888888888888", botPos, botPerms);
  const guild = { id: SID, ownerId: OWNER, name: "T19C", memberCount: 3, client: null };
  guild.roles = { cache: new Collection([everyone, modRole, botRole, ...(role ? [role] : [])].map((r) => [r.id, r])), fetch: vi.fn(async () => { throw err(10011); }) };
  const mkMember = (id, roles) => {
    const cache = new Collection(roles.map((r) => [r.id, r]));
    const m = { id, guild, partial: false, user: { id, username: `u${id[0]}`, tag: `u${id[0]}`, bot: false } };
    m.roles = {
      cache,
      get highest() { return [...cache.values()].sort((a, b) => b.position - a.position)[0]; },
      add: vi.fn(async (r) => { const rid = r?.id || r; cache.set(rid, guild.roles.cache.get(rid)); }),
      remove: vi.fn(async (r) => { cache.delete(r?.id || r); }),
    };
    Object.defineProperty(m, "permissions", { get: () => (id === OWNER ? new PermissionsBitField(PermissionsBitField.All) : new PermissionsBitField([...cache.values()].map((r) => r.permissions))) });
    m.isCommunicationDisabled = () => id === MOD && timedOut;
    return m;
  };
  const people = new Map([[USER, mkMember(USER, [everyone])], [MOD, mkMember(MOD, [everyone, modRole])], [OWNER, mkMember(OWNER, [everyone])], [BOT, mkMember(BOT, [everyone, botRole])]]);
  guild.members = {
    me: people.get(BOT), cache: new Map(),
    fetch: vi.fn(async (q) => { const id = typeof q === "string" ? q : q.user; const m = people.get(id); if (!m) throw err(10007); return m; }),
  };
  const client = { user: { id: BOT }, guilds: { cache: new Map([[SID, guild]]), fetch: vi.fn(async () => { throw err(10004); }) } };
  guild.client = client;
  for (const m of people.values()) m.client = client;
  setMainClient(client);
  return { guild, client, people, user: people.get(USER), role };
}

const EXP = "2027-01-01T00:00:00.000Z";
beforeEach(() => {
  vi.clearAllMocks();
  for (const m of ["log", "warn", "error"]) vi.spyOn(console, m).mockImplementation(() => {});
  customClients.clear();
  tr.__test.reset();
  log.cause.mockResolvedValue(null);
  http.get.mockResolvedValue({ data: {} });
  http.post.mockResolvedValue({ data: { ok: true } });
  http.put.mockResolvedValue({ data: { ok: true, id: "t1", expiresAt: EXP, created: true, previous: null } });
  http.delete.mockResolvedValue({ data: { ok: true } });
});
afterEach(() => { vi.restoreAllMocks(); setMainClient(null); });

const grant = (client, o = {}) => tr.grantTempRole(client, { serverId: SID, actorId: MOD, userId: USER, roleId: ROLE, hours: 24, via: "discord", ...o });

// ─── ВР1.1–ВР1.2 — кой и каква роля ──────────────────────────────────────────
describe("правата се проверяват на живо, еднакво за Discord и таблото", () => {
  it("модератор с Manage Roles над ролята → дава", async () => {
    const { client, user } = world();
    expect(await grant(client)).toMatchObject({ ok: true, expiresAt: EXP, hadRole: false, extended: false });
    expect(user.roles.add).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["без Manage Roles", { modPerms: [P.ManageGuild] }, "NO_PERMISSION"],
    ["заглушен модератор", { timedOut: true }, "NO_PERMISSION"],
    ["ролята е над неговата", { role: mkRole(ROLE, 9) }, "ROLE_ABOVE_YOU"],
    ["ролята е колкото неговата", { role: mkRole(ROLE, 8) }, "ROLE_ABOVE_YOU"],
    ["ролята е над бота", { role: mkRole(ROLE, 11), modPos: 20 }, "ROLE_ABOVE_BOT"],
    ["роля на интеграция", { role: mkRole(ROLE, 5, [], { managed: true }) }, "ROLE_MANAGED"],
    ["роля с модераторски права", { role: mkRole(ROLE, 5, [P.BanMembers]) }, "ROLE_DANGEROUS"],
    ["ботът няма Manage Roles", { botPerms: [] }, "BOT_NO_PERMISSION"],
    ["ролята я няма", { role: null }, "ROLE_MISSING"],
  ])("%s → отказ, без запис и без роля", async (_n, opts, code) => {
    const { client, user } = world(opts);
    expect(await grant(client)).toEqual({ ok: false, code });
    expect(http.put).not.toHaveBeenCalled();
    expect(user.roles.add).not.toHaveBeenCalled();
  });

  it("@everyone → ROLE_EVERYONE", async () => {
    expect((await grant(world().client, { roleId: SID })).code).toBe("ROLE_EVERYONE");
  });
  it("собственикът на сървъра няма нужда от роля над нея", async () => {
    expect((await grant(world().client, { actorId: OWNER })).ok).toBe(true);
  });
  it("човек извън сървъра (платформен администратор в таблото) → ACTOR_NOT_MEMBER", async () => {
    expect((await grant(world().client, { actorId: "999999999999999999" })).code).toBe("ACTOR_NOT_MEMBER");
  });
  it("получателят не е в сървъра → MEMBER_MISSING", async () => {
    expect((await grant(world().client, { userId: "999999999999999999" })).code).toBe("MEMBER_MISSING");
  });
  it("правата се четат от Discord, не от кеша (отнета роля важи веднага)", async () => {
    const { client, guild } = world();
    await grant(client);
    expect(guild.members.fetch).toHaveBeenCalledWith(expect.objectContaining({ user: MOD, force: true }));
  });
  it("ботът не е в сървъра → BOT_NOT_IN_SERVER; срив на Discord → UNAVAILABLE", async () => {
    const { client } = world();
    client.guilds.cache.clear();
    expect((await grant(client)).code).toBe("BOT_NOT_IN_SERVER");
    client.guilds.fetch = vi.fn(async () => { throw err(undefined, { status: 503 }); });
    expect((await grant(client)).code).toBe("UNAVAILABLE");
  });
});

describe("собственият бот на сървъра още се свързва (White-label)", () => {
  beforeEach(() => { brand.pending = true; });
  afterEach(() => { brand.pending = false; });
  it.each([["главният е под ролята", { role: mkRole(ROLE, 11), modPos: 20 }], ["главният няма Manage Roles", { botPerms: [] }]])(
    "%s → BOT_CONNECTING, а не съвет да се мести роля", async (_n, opts) => {
      expect(await grant(world(opts).client)).toEqual({ ok: false, code: "BOT_CONNECTING" });
      expect(await tr.expireTempRole(world(opts).client, { serverId: SID, userId: USER, roleId: ROLE })).toEqual({ ok: false, code: "BOT_CONNECTING" });
    });
  it("главният може → не се чака никой", async () => {
    expect((await grant(world().client)).ok).toBe(true);
  });
  it("ролята я няма → казва се това, не „свързва се“", async () => {
    expect((await grant(world({ role: null }).client)).code).toBe("ROLE_MISSING");
  });
});

// ─── ВР1.4–ВР1.5 — редът на стъпките ─────────────────────────────────────────
describe("няма роля без срок и няма срок без роля", () => {
  it("запис → роля → потвърждение", async () => {
    const { client, user } = world();
    const steps = [];
    http.put.mockImplementation(async () => { steps.push("put"); return { data: { ok: true, id: "t1", expiresAt: EXP, created: true, previous: null } }; });
    user.roles.add.mockImplementation(async () => { steps.push("add"); });
    http.post.mockImplementation(async (u) => { steps.push(u.split("/").at(-1)); return { data: {} }; });
    await grant(client);
    expect(steps).toEqual(["put", "add", "applied"]);
    expect(http.put).toHaveBeenCalledWith(`/bot/temp-roles/${SID}`, { userId: USER, roleId: ROLE, hours: 24, grantedById: MOD });
    expect(http.post).toHaveBeenCalledWith(`/bot/temp-roles/${SID}/t1/applied`, { hours: 24, via: "discord", extended: false, expiresAt: expect.any(String) });
  });

  it("бекендът не записа → ролята не се дава", async () => {
    const { client, user } = world();
    http.put.mockRejectedValue(new Error("ECONNREFUSED"));
    expect(await grant(client)).toEqual({ ok: false, code: "UNAVAILABLE" });
    expect(user.roles.add).not.toHaveBeenCalled();
  });

  it("таванът на сървъра идва от бекенда с кода си", async () => {
    http.put.mockRejectedValue(Object.assign(new Error("409"), { response: { status: 409, data: { code: "TEMP_ROLE_LIMIT" } } }));
    expect((await grant(world().client)).code).toBe("TEMP_ROLE_LIMIT");
  });

  it("Discord отказа ролята → записът се връща точно какъвто беше", async () => {
    const { client, user } = world();
    const previous = { expiresAt: EXP, grantedById: OWNER, appliedAt: EXP };
    http.put.mockResolvedValue({ data: { ok: true, id: "t1", expiresAt: EXP, created: false, previous } });
    user.roles.add.mockRejectedValue(err(50013));
    expect(await grant(client)).toEqual({ ok: false, code: "BOT_NO_PERMISSION" });
    expect(http.post).toHaveBeenCalledWith(`/bot/temp-roles/${SID}/t1/rollback`, { previous, expiresAt: EXP });
  });

  it("неясен провал, а Discord вече е дал ролята → успех, не връщане", async () => {
    const { client, user } = world();
    user.roles.add.mockImplementation(async () => { user.roles.cache.set(ROLE, {}); throw new Error("timeout"); });
    expect((await grant(client)).ok).toBe(true);
    expect(http.post.mock.calls.map(([u]) => u.split("/").at(-1))).toEqual(["applied"]);
  });

  it("ролята е дадена, а потвърждението падна → успех; срокът вече е записан", async () => {
    vi.useFakeTimers();
    try {
      const { client } = world();
      http.post.mockRejectedValue(new Error("503"));
      const done = grant(client);
      await vi.runAllTimersAsync();
      expect((await done).ok).toBe(true);
      expect(http.post).toHaveBeenCalledTimes(3); // 3.24.1: непотвърден ред се чете като „даване, което върви“
    } finally { vi.useRealTimers(); }
  });
  it("бекендът мигна → потвърждението се повтаря и минава, ролята се дава веднъж", async () => {
    vi.useFakeTimers();
    try {
      const { client, user } = world();
      http.post.mockRejectedValueOnce(new Error("ECONNRESET"));
      const done = grant(client);
      await vi.runAllTimersAsync();
      expect((await done).ok).toBe(true);
      expect(http.post.mock.calls.map(([u]) => u.split("/").at(-1))).toEqual(["applied", "applied"]);
      expect(user.roles.add).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  // Редът е махнат, докато ролята се даваше: таблото, бан или /privacy delete. Без реда никой няма да я свали.
  const gone = () => http.post.mockImplementation(async (u) => { if (u.endsWith("/applied")) throw err("ERR_BAD_REQUEST", { response: { status: 404, data: { ok: false } } }); return { data: {} }; });
  it("записът е изтрит междувременно → ролята се сваля и отговорът не е успех", async () => {
    const { client, user } = world(); gone();
    expect(await grant(client)).toEqual({ ok: false, code: "CONFLICT" });
    expect(user.roles.cache.has(ROLE)).toBe(false);
  });
  it("същото при смяна на срока → сваля се; ролята е била само временна", async () => {
    const { client, user, role } = world(); gone();
    user.roles.cache.set(ROLE, role);
    http.put.mockResolvedValue({ data: { ok: true, id: "t1", expiresAt: EXP, created: false, previous: { expiresAt: EXP, grantedById: MOD, appliedAt: EXP } } });
    expect((await grant(client)).code).toBe("CONFLICT");
    expect(user.roles.cache.has(ROLE)).toBe(false);
  });
  it("човекът я е имал завинаги → остава му", async () => {
    const { client, user, role } = world(); gone();
    user.roles.cache.set(ROLE, role);
    expect((await grant(client)).code).toBe("CONFLICT");
    expect(user.roles.cache.has(ROLE)).toBe(true);
  });
  it("имал я е завинаги, а Discord мълчи → срокът се връща: иначе постоянната роля пада, а модераторът е видял „не се получи“", async () => {
    const { client, user, role, guild } = world();
    user.roles.cache.set(ROLE, role);
    let calls = 0;
    const real = guild.members.fetch.getMockImplementation();
    guild.members.fetch.mockImplementation(async (q) => { if (++calls > 2) throw err(undefined, { status: 503 }); return real(q); });
    user.roles.add.mockRejectedValue(err(undefined, { status: 503 }));
    expect(await grant(client)).toEqual({ ok: false, code: "UNAVAILABLE" });
    expect(http.post.mock.calls.map(([u]) => u)).toEqual([`/bot/temp-roles/${SID}/t1/rollback`]);
  });
  it("не я е имал, а Discord мълчи → срокът остава (ролята може вече да е дадена)", async () => {
    const { client, user, guild } = world();
    let calls = 0;
    const real = guild.members.fetch.getMockImplementation();
    guild.members.fetch.mockImplementation(async (q) => { if (++calls > 2) throw err(undefined, { status: 503 }); return real(q); });
    user.roles.add.mockRejectedValue(err(undefined, { status: 503 }));
    expect((await grant(client)).code).toBe("UNAVAILABLE");
    expect(http.post).not.toHaveBeenCalled();
  });

  it("човекът вече я има → пак се дава (махане в движение не я печели) и отговорът го казва", async () => {
    const { client, user, role } = world();
    user.roles.cache.set(ROLE, role);
    expect(await grant(client)).toMatchObject({ ok: true, hadRole: true, extended: false });
    expect(user.roles.add).toHaveBeenCalledTimes(1);
  });
});

// ─── ВР3 — махане ────────────────────────────────────────────────────────────
describe("махане след срока", () => {
  const expire = (client) => tr.expireTempRole(client, { serverId: SID, userId: USER, roleId: ROLE });
  it("маха ролята, дори кешът да твърди, че я няма", async () => {
    const { client, user } = world();
    expect(await expire(client)).toEqual({ ok: true });
    expect(user.roles.remove).toHaveBeenCalledWith(ROLE, expect.any(String));
  });
  it("човекът или ролята ги няма → свършено", async () => {
    const a = world(); a.people.delete(USER);
    expect(await expire(a.client)).toEqual({ ok: true });
    expect(await expire(world({ role: null }).client)).toEqual({ ok: true });
    for (const code of [10007, 10011, 10013]) {
      const w = world(); w.user.roles.remove.mockRejectedValue(err(code));
      expect(await expire(w.client), String(code)).toEqual({ ok: true });
    }
  });
  it.each([
    ["ролята вече е над бота", { role: mkRole(ROLE, 12) }, "ROLE_ABOVE_BOT"],
    ["ботът вече няма Manage Roles", { botPerms: [] }, "BOT_NO_PERMISSION"],
  ])("%s → причината, без отказана заявка към Discord", async (_n, opts, code) => {
    const { client, user, role } = world(opts);
    user.roles.cache.set(ROLE, role);
    expect(await expire(client)).toEqual({ ok: false, code });
    expect(user.roles.remove).not.toHaveBeenCalled();
    // Вече я няма → свършено. Иначе чакащият ред сваляше ролята, ако после я дадат завинаги (3.22.1).
    user.roles.cache.delete(ROLE);
    expect(await expire(client)).toEqual({ ok: true });
  });
  it("отказана роля от магазина се следи веднага: махната на ръка, редът ѝ си отива (3.22.1)", async () => {
    http.get.mockImplementation(async (u) => ({ data: u.endsWith("/members") ? { userIds: [] } : {} }));
    const { client, user, role } = world({ role: mkRole(ROLE, 12) });
    await tr.isWatched(SID, USER); // списъкът е зареден, преди покупката да изтече
    user.roles.cache.set(ROLE, role);
    await expire(client);
    user.roles.cache.delete(ROLE);
    await onUpdate.execute({ ...user, partial: false, roles: { cache: new Collection([[ROLE, role]]) } }, user);
    expect(http.post).toHaveBeenCalledWith(`/bot/temp-roles/${SID}/member/${USER}/sync`, expect.objectContaining({ roleIds: [] }));
  });
  it("срив на Discord → опитай пак", async () => {
    const w = world(); w.user.roles.remove.mockRejectedValue(err(undefined, { status: 503 }));
    expect(await expire(w.client)).toEqual({ ok: false, code: "UNAVAILABLE" });
  });
  it("роля, получила междувременно опасни права, пак се маха", async () => {
    expect(await expire(world({ role: mkRole(ROLE, 5, [P.Administrator]) }).client)).toEqual({ ok: true });
  });
});

describe("махане от таблото — същите права като даването", () => {
  const remove = (client, actorId = MOD) => tr.removeTempRole(client, { serverId: SID, actorId, userId: USER, roleId: ROLE });
  it("модераторът може; без права или за роля над него — не", async () => {
    expect(await remove(world().client)).toEqual({ ok: true });
    expect(await remove(world({ modPerms: [] }).client)).toEqual({ ok: false, code: "NO_PERMISSION" });
    expect(await remove(world({ role: mkRole(ROLE, 9) }).client)).toEqual({ ok: false, code: "ROLE_ABOVE_YOU" });
    expect(await remove(world().client, "999999999999999999")).toEqual({ ok: false, code: "ACTOR_NOT_MEMBER" });
  });
  it("ролята е изтрита от сървъра → записът може да се махне", async () => {
    expect(await remove(world({ role: null }).client)).toEqual({ ok: true });
  });
});

// ─── ВР4 — събитията ─────────────────────────────────────────────────────────
describe("влизане, напускане, бан", () => {
  const active = () => http.get.mockImplementation(async (u) => ({ data:
    u.endsWith("/members") ? { userIds: [USER] } : u.includes("/temp-roles/") ? { roles: [{ roleId: ROLE, expiresAt: EXP }] } : {} }));

  it("влязъл пак → активните временни роли се връщат", async () => {
    const { user } = world(); active();
    await onAdd.execute(user);
    expect(user.roles.add.mock.calls.map(([r]) => r?.id || r)).toEqual([ROLE]);
  });
  it("остава под минута → не се връща: задачата може да махне записа, преди Discord да е дал ролята", async () => {
    const { user } = world();
    http.get.mockImplementation(async (u) => ({ data: u.endsWith("/members") ? { userIds: [USER] }
      : u.includes("/temp-roles/") ? { roles: [{ roleId: ROLE, expiresAt: new Date(Date.now() + 30_000).toISOString() }] } : {} }));
    await onAdd.execute(user);
    expect(user.roles.add).not.toHaveBeenCalled();
  });
  it("станала опасна или над бота → не се връща", async () => {
    for (const role of [mkRole(ROLE, 5, [P.Administrator]), mkRole(ROLE, 12)]) {
      const { user } = world({ role }); tr.__test.reset(); active();
      await onAdd.execute(user);
      expect(user.roles.add).not.toHaveBeenCalled();
    }
  });
  it("една роля падна при връщане → другите се връщат, а падналата чака нов опит (3.22.1)", async () => {
    const OTHER = "999999999999999991";
    const { user, guild } = world();
    guild.roles.cache.set(OTHER, mkRole(OTHER, 4));
    http.get.mockImplementation(async (u) => ({ data: u.endsWith("/members") ? { userIds: [USER] }
      : u.includes("/temp-roles/") ? { roles: [ROLE, OTHER].map((roleId) => ({ roleId, expiresAt: EXP })) } : {} }));
    user.roles.add.mockRejectedValueOnce(err(503));
    expect(await tr.restoreOnJoin(user)).toEqual([OTHER]);
    expect(http.post).toHaveBeenCalledWith(`/bot/temp-roles/${SID}/member/${USER}/missing`, { roleIds: [ROLE] });
  });
  it("всичко се върна → нищо не се обявява за липсващо; спряна от гарда роля се обявява", async () => {
    const { user } = world(); active();
    await tr.restoreOnJoin(user);
    expect(http.post.mock.calls.map(([u]) => u)).toEqual([`/bot/temp-roles/${SID}/member/${USER}/restored`]);
    const above = world({ role: mkRole(ROLE, 12) }); tr.__test.reset();
    await tr.restoreOnJoin(above.user);
    expect(http.post).toHaveBeenCalledWith(`/bot/temp-roles/${SID}/member/${USER}/missing`, { roleIds: [ROLE] });
  });
  it("няма конфигурация на сървъра (бекендът пада за нея) → временните роли пак се връщат", async () => {
    const { user } = world(); active();
    const base = http.get.getMockImplementation();
    http.get.mockImplementation(async (u) => { if (u.startsWith("/bot/server/")) throw new Error("503"); return base(u); });
    await onAdd.execute(user);
    expect(user.roles.add).toHaveBeenCalledTimes(1);
  });
  it("човек без временна роля не струва заявка", async () => {
    const { user } = world();
    http.get.mockImplementation(async (u) => ({ data: u.endsWith("/members") ? { userIds: [] } : {} }));
    await onAdd.execute(user);
    expect(http.get.mock.calls.some(([u]) => u.includes(`/temp-roles/${SID}/member/`))).toBe(false);
  });

  const deletes = () => http.delete.mock.calls.map(([u]) => u.split("?")[0]); // от 3.23.0 носи и часа на наказанието
  it("изгонен → записите се трият; напуснал сам → остават", async () => {
    const { user } = world();
    user.roles.cache.set(ROLE, mkRole(ROLE, 5));
    log.cause.mockResolvedValue({ kind: "kick", executorId: MOD });
    await onRemove.execute(user);
    expect(deletes()).toContain(`/bot/temp-roles/${SID}/member/${USER}`);
    http.delete.mockClear();
    log.cause.mockResolvedValue({ kind: "leave" });
    await onRemove.execute(user);
    expect(deletes().filter((u) => u.includes("temp-roles"))).toEqual([]);
  });
  it("бан → записите се трият, и при изключен дневник", async () => {
    const { guild, client } = world();
    await onBan.execute({ guild, client, user: { id: USER } });
    expect(deletes()).toContain(`/bot/temp-roles/${SID}/member/${USER}`);
  });
  it("изтрита роля → записите за нея се трият, и при изключен дневник", async () => {
    const { guild, client } = world();
    await onRoleDelete.execute({ id: ROLE, guild, client, name: "VIP" });
    expect(deletes()).toContain(`/bot/temp-roles/${SID}/role/${ROLE}`);
  });
});

describe("ролята е махната на ръка (ВР4.4)", () => {
  const snapshot = (m, roles) => ({ ...m, partial: false, guild: m.guild, roles: { cache: new Collection(roles.map((id) => [id, { id }])) } });
  const syncs = () => http.post.mock.calls.filter(([u]) => u.endsWith("/sync"));
  beforeEach(() => { http.get.mockImplementation(async (u) => ({ data: u.endsWith("/members") ? { userIds: [USER] } : {} })); });

  it("сверява се с Discord и праща ролите, които човекът НАИСТИНА има", async () => {
    const { user, guild } = world();
    await onUpdate.execute(snapshot(user, [SID, ROLE]), user);
    expect(guild.members.fetch).toHaveBeenCalledWith({ user: USER, force: true });
    expect(syncs()).toEqual([[`/bot/temp-roles/${SID}/member/${USER}/sync`, { roleIds: [], checkedAt: expect.any(String) }]]);
  });
  it("стар член извън кеша → пак се сверява", async () => {
    const { user } = world();
    await onUpdate.execute({ ...snapshot(user, []), partial: true }, user);
    expect(syncs()).toHaveLength(1);
  });
  it("добавена роля, смяна на име, човек без временна роля → нито една заявка", async () => {
    const { user, guild } = world();
    await onUpdate.execute(snapshot(user, [SID]), user);
    const other = { ...user, id: MOD, guild };
    await onUpdate.execute(snapshot(other, [SID, ROLE]), { ...other, roles: { cache: new Collection() } });
    expect(syncs()).toEqual([]);
  });
  it("махането от самата задача не се брои за ръчно", async () => {
    const { client, user } = world();
    await tr.expireTempRole(client, { serverId: SID, userId: USER, roleId: ROLE });
    await onUpdate.execute(snapshot(user, [SID, ROLE]), user);
    for (const [, body] of syncs()) expect(body.roleIds).toContain(ROLE);
  });
  it("махната от нас, после дадена пак → следващото ръчно махане се брои за ръчно", async () => {
    const { client, user } = world();
    await tr.expireTempRole(client, { serverId: SID, userId: USER, roleId: ROLE });
    await grant(client);
    user.roles.cache.delete(ROLE); // модераторът я сваля на ръка
    await onUpdate.execute(snapshot(user, [SID, ROLE]), user);
    expect(syncs()).toHaveLength(1);
    expect(syncs()[0][1].roleIds).not.toContain(ROLE);
  });
  it("даването свърши, докато нашето махане още върви → махането пак е наше", async () => {
    const { client, user } = world();
    let finish;
    user.roles.remove.mockImplementation(() => new Promise((ok) => { finish = () => { user.roles.cache.delete(ROLE); ok(); }; }));
    const removing = tr.expireTempRole(client, { serverId: SID, userId: USER, roleId: ROLE });
    await vi.waitFor(() => expect(user.roles.remove).toHaveBeenCalled());
    await grant(client);
    finish(); await removing;
    await onUpdate.execute(snapshot(user, [SID, ROLE]), user);
    for (const [, body] of syncs()) expect(body.roleIds).toContain(ROLE);
  });
  it("Discord не отговаря при сверката → нищо не се праща", async () => {
    const { user, guild } = world();
    guild.members.fetch.mockRejectedValue(new Error("503"));
    await onUpdate.execute(snapshot(user, [SID, ROLE]), user);
    expect(syncs()).toEqual([]);
  });
  it("нова временна роля влиза веднага в списъка за следене", async () => {
    http.get.mockResolvedValue({ data: { userIds: [] } });
    const { client, user } = world();
    expect(await tr.isWatched(SID, USER)).toBe(false);
    await grant(client);
    expect(await tr.isWatched(SID, USER)).toBe(true);
    await onUpdate.execute(snapshot(user, [SID, ROLE]), Object.assign(user, { roles: { ...user.roles, cache: new Collection() } }));
    expect(syncs()).toHaveLength(1);
  });
});

// ─── Команди ─────────────────────────────────────────────────────────────────
function interaction(w, { user = MOD, options = {} } = {}) {
  const out = { edit: null, private: null, deferred: null, deleted: false };
  return {
    out, id: "i1", guildId: SID, guild: w.guild, client: w.client, locale: "en", user: { id: user },
    options: { getUser: (n) => options[n] ?? null, getRole: (n) => options[n] ?? null, getString: (n) => options[n] ?? null },
    deferReply: vi.fn(async (o) => { out.deferred = o || {}; }),
    editReply: vi.fn(async (p) => { out.edit = p; }),
    deleteReply: vi.fn(async () => { out.deleted = true; }),
    followUp: vi.fn(async (p) => { out.private = p; }),
  };
}
const L10N = ["bg", "de", "es-ES", "fr", "it", "nl", "pl"];

describe("/tr", () => {
  const def = cmdTr.data.toJSON();
  it("скрита е за хора без Manage Roles, не работи в ЛС, времето е текст („1h“, „1d“)", () => {
    expect(def.name).toBe("tr");
    expect(def.default_member_permissions).toBe(String(P.ManageRoles));
    expect(def.dm_permission).toBe(false);
    expect(def.options.map((o) => [o.name, o.required])).toEqual([["user", true], ["role", true], ["time", true]]);
    expect(def.options[2].type).toBe(ApplicationCommandOptionType.String);
    expect(Object.keys(def.description_localizations).sort()).toEqual(L10N);
  });
  const opts = { user: { id: USER }, role: { id: ROLE }, time: "1d" };
  it("успех: съобщение в канала — кой, коя роля, за колко; точният край е под него; никой не се известява", async () => {
    const i = interaction(world(), { options: opts });
    await cmdTr.execute(i);
    expect(i.out.deferred.flags).toBeUndefined();
    const [first, second] = i.out.edit.content.split("\n");
    expect(first).toBe(`<@${USER}> got the role <@&${ROLE}> for 1 day.`);
    expect(second).toContain(`<t:${Math.floor(Date.parse(EXP) / 1000)}:f>`);
    expect(i.out.edit.allowedMentions).toEqual({ parse: [] });
  });
  it.each([["1h", 1, "1 час"], ["24h", 24, "24 часа"], ["1d", 24, "1 ден"], ["7D", 168, "7 дни"], [" 2 д ", 48, "2 дни"], ["3ч", 3, "3 часа"], ["5", 5, "5 часа"], ["365d", 8760, "365 дни"], ["8760h", 8760, "8760 часа"]])(
    "%s → %i часа за бекенда, „%s“ в канала — на езика на сървъра, не на модератора", async (time, hours, text) => {
      const w = world();
      w.client.guilds.cache.set(BG_SID, w.guild);
      const i = Object.assign(interaction(w, { options: { ...opts, time } }), { locale: "pl", guildId: BG_SID });
      await cmdTr.execute(i);
      expect(http.put.mock.calls[0][1].hours).toBe(hours);
      expect(i.out.edit.content.split("\n")[0]).toBe(`<@${USER}> получи роля <@&${ROLE}> за ${text}.`);
    });
  it.each(["0h", "0", "366d", "8761h", "1w", "1.5d", "-1h", "1d12h", "h", "", "abc", "99999d", null])("„%s“ → нищо не се дава, обяснението е само за човека", async (time) => {
    const i = interaction(world(), { options: { ...opts, time } });
    await cmdTr.execute(i);
    expect(http.put).not.toHaveBeenCalled();
    expect(i.out.deferred.flags).toBe(MessageFlags.Ephemeral);
    expect(i.out.edit.content).toBe(t("tr.badTime", "en"));
    expect(i.out.edit.content).toMatch(/1h.*1d.*365d/);
  });
  it("вече я има завинаги → казва, че ще бъде махната; удължена → казва, че срокът е нов", async () => {
    const w = world(); w.user.roles.cache.set(ROLE, w.role);
    let i = interaction(w, { options: opts });
    await cmdTr.execute(i);
    expect(i.out.edit.content).toContain(t("tr.hadRole", "en"));
    http.put.mockResolvedValue({ data: { ok: true, id: "t1", expiresAt: EXP, created: false, previous: { expiresAt: EXP } } });
    i = interaction(w, { options: opts });
    await cmdTr.execute(i);
    expect(i.out.edit.content).not.toContain(t("tr.hadRole", "en"));
    expect(i.out.edit.content).toContain(t("tr.extended", "en"));
  });
  it("отказ: публичният отговор се маха, причината е само за човека", async () => {
    const i = interaction(world({ modPerms: [] }), { options: opts });
    await cmdTr.execute(i);
    expect(i.out.deleted).toBe(true);
    expect(i.out.edit).toBeNull();
    expect(i.out.private).toMatchObject({ content: t("tr.err.NO_PERMISSION", "en"), flags: MessageFlags.Ephemeral });
  });
});

describe("/tr: отказът остава личен и когато Discord не изтрие публичния отговор", () => {
  // Първият followUp след публичен defer го РЕДАКТИРА и флагът Ephemeral се губи → причината щеше да е за всички.
  const refused = (over) => Object.assign(interaction(world({ modPerms: [] }), { options: { user: { id: USER }, role: { id: ROLE }, time: "1h" } }), over);
  const fail = () => vi.fn(async () => { throw err(500); });
  it("изтриването пада → публично остава само ❌, причината е лична", async () => {
    const i = refused({ deleteReply: fail() });
    await cmdTr.execute(i);
    expect(i.out.edit).toEqual({ content: "❌" });
    expect(i.editReply.mock.invocationCallOrder[0]).toBeLessThan(i.followUp.mock.invocationCallOrder[0]);
    expect(i.out.private).toMatchObject({ content: t("tr.err.NO_PERMISSION", "en"), flags: MessageFlags.Ephemeral });
  });
  it("и редакцията пада → причината не се праща", async () => {
    const i = refused({ deleteReply: fail(), editReply: fail() });
    await cmdTr.execute(i);
    expect(i.followUp).not.toHaveBeenCalled();
  });
});

describe("/trleft", () => {
  const def = cmdLeft.data.toJSON();
  it("достъпна е за всички; човекът е по избор", () => {
    expect(def.name).toBe("trleft");
    expect(def.default_member_permissions ?? null).toBeNull();
    expect(def.dm_permission).toBe(false);
    expect(def.options.map((o) => [o.name, o.required ?? false])).toEqual([["user", false]]);
    expect(Object.keys(def.description_localizations).sort()).toEqual(L10N);
  });
  const roles = (list) => http.get.mockImplementation(async (u) => ({ data: u.includes("/temp-roles/") ? { roles: list } : {} }));

  const inHours = (h) => new Date(Date.now() + h * 3_600_000 - 1000).toISOString();

  it("без посочен човек показва питащия: съобщение в канала като на /tr, с точния край под него; никой не се известява", async () => {
    const at = inHours(2 * 24 + 5);
    roles([{ roleId: ROLE, expiresAt: at }]);
    const i = interaction(world(), { user: USER });
    await cmdLeft.execute(i);
    expect(i.out.deferred?.flags).toBeUndefined();
    expect(http.get).toHaveBeenCalledWith(`/bot/temp-roles/${SID}/member/${USER}`);
    expect(i.out.edit).toEqual({
      content: `<@${USER}> has the role <@&${ROLE}> for 2 days and 5 hours more.\n-# Until <t:${Math.floor(Date.parse(at) / 1000)}:f>`,
      allowedMentions: { parse: [] },
    });
  });
  it("на езика на сървъра, не на питащия; всяка роля е отделно изречение", async () => {
    const w = world();
    w.client.guilds.cache.set(BG_SID, w.guild);
    roles([{ roleId: ROLE, expiresAt: inHours(1) }, { roleId: "444444444444444444", expiresAt: inHours(24) }]);
    const i = Object.assign(interaction(w, { user: USER }), { locale: "pl", guildId: BG_SID });
    await cmdLeft.execute(i);
    const lines = i.out.edit.content.split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(`<@${USER}> има роля <@&${ROLE}> още 1 час.`);
    expect(lines[2]).toBe(`<@${USER}> има роля <@&444444444444444444> още 1 ден.`);
  });
  it("друг човек → неговите роли; няма → ясно изречение, пак в канала", async () => {
    roles([]);
    const i = interaction(world(), { user: USER, options: { user: { id: MOD } } });
    await cmdLeft.execute(i);
    expect(http.get).toHaveBeenCalledWith(`/bot/temp-roles/${SID}/member/${MOD}`);
    expect(i.out.deferred?.flags).toBeUndefined();
    expect(i.out.edit).toEqual({ content: t("tr.left.none", "en", { user: `<@${MOD}>` }), allowedMentions: { parse: [] } });
  });
  it.each(["en", "bg", "de", "es", "fr", "it", "nl", "pl"])("%s: много роли → 15 и „още N“, под границата от 2000 знака", async (lang) => {
    const id = (n) => `99999999999999999${String(n).padStart(3, "0")}`; // най-дългото възможно ID
    roles(Array.from({ length: 50 }, (_, n) => ({ roleId: id(n), expiresAt: inHours(364 * 24 + 23) })));
    const i = Object.assign(interaction(world(), { user: id(999) }), { guildId: `lang-${lang}` });
    await cmdLeft.execute(i);
    const { content } = i.out.edit;
    expect(content.match(/<@&/g)).toHaveLength(15);
    expect(content).toContain(t("tr.left.more", lang, { count: 35 }));
    expect(content.length).toBeLessThanOrEqual(2000);
    if (lang !== "en") expect(t("tr.left", lang)).not.toBe(t("tr.left", "en"));
  });
  it("бекендът е недостъпен → в канала не остава нищо, обяснението е само за питащия", async () => {
    http.get.mockRejectedValue(Object.assign(new Error("x"), { code: "ECONNREFUSED" }));
    const i = interaction(world(), { user: USER });
    await cmdLeft.execute(i);
    expect(i.out.deleted).toBe(true);
    expect(i.out.edit).toBeNull();
    expect(i.out.private.flags).toBe(MessageFlags.Ephemeral);
    expect(i.out.private.embeds).toHaveLength(1);
  });
  it("и Discord не изтрие публичния отговор → там остава само ❌", async () => {
    http.get.mockRejectedValue(Object.assign(new Error("x"), { code: "ECONNREFUSED" }));
    const i = Object.assign(interaction(world(), { user: USER }), { deleteReply: vi.fn(async () => { throw err(500); }) });
    await cmdLeft.execute(i);
    expect(i.out.edit).toEqual({ content: "❌" });
    expect(i.out.private.flags).toBe(MessageFlags.Ephemeral);
  });
});

describe("оставащо време", () => {
  const H = 3_600_000, M = 60_000;
  it.each([[49 * H, "2 days and 1 hour"], [48 * H, "2 days"], [5 * H + 12 * M, "5 hours and 12 minutes"], [12 * M, "12 minutes"], [20_000, "1 minute"], [-5, "1 minute"]])("%i ms → %s", (ms, out) => {
    expect(tr.formatLeft(ms, "en")).toBe(out);
  });
  it.each([
    ["bg", "2 дни и 1 час", "5 часа и 12 минути", "1 минута"], ["de", "2 Tage und 1 Stunde", "5 Stunden und 12 Minuten", "1 Minute"],
    ["es", "2 días y 1 hora", "5 horas y 12 minutos", "1 minuto"], ["fr", "2 jours et 1 heure", "5 heures et 12 minutes", "1 minute"],
    ["it", "2 giorni e 1 ora", "5 ore e 12 minuti", "1 minuto"], ["nl", "2 dagen en 1 uur", "5 uur en 12 minuten", "1 minuut"],
    ["pl", "2 dni i 1 godzinę", "5 godzin i 12 minut", "1 minutę"],
  ])("с думи на %s", (lang, days, hours, minute) => {
    expect([49 * H, 5 * H + 12 * M, M].map((ms) => tr.formatLeft(ms, lang))).toEqual([days, hours, minute]);
  });
});

describe("„за колко време“ с вярната форма за броя", () => {
  it.each([
    ["en", "1 hour", "2 hours", "1 day", "30 days"], ["bg", "1 час", "2 часа", "1 ден", "30 дни"],
    ["de", "1 Stunde", "2 Stunden", "1 Tag", "30 Tage"], ["es", "1 hora", "2 horas", "1 día", "30 días"],
    ["fr", "1 heure", "2 heures", "1 jour", "30 jours"], ["it", "1 ora", "2 ore", "1 giorno", "30 giorni"],
    ["nl", "1 uur", "2 uur", "1 dag", "30 dagen"], ["pl", "1 godzinę", "2 godziny", "1 dzień", "30 dni"],
  ])("%s", (lang, h1, h2, d1, d30) => {
    expect([tr.formatFor(1, "h", lang), tr.formatFor(2, "h", lang), tr.formatFor(1, "d", lang), tr.formatFor(30, "d", lang)]).toEqual([h1, h2, d1, d30]);
    for (const key of ["tr.given", "tr.until", "tr.badTime"]) if (lang !== "en") expect(t(key, lang)).not.toBe(t(key, "en"));
  });
  it("полски: 5 godzin, 12 godzin, 22 godziny", () => {
    expect([5, 12, 22].map((n) => tr.formatFor(n, "h", "pl"))).toEqual(["5 godzin", "12 godzin", "22 godziny"]);
  });
});

describe("текстовете на отказите са на всичките 8 езика", () => {
  const CODES = ["NO_PERMISSION", "ACTOR_NOT_MEMBER", "ROLE_MISSING", "ROLE_EVERYONE", "ROLE_MANAGED", "ROLE_DANGEROUS", "ROLE_ABOVE_BOT", "ROLE_ABOVE_YOU", "BOT_NO_PERMISSION", "BOT_NOT_IN_SERVER", "BOT_CONNECTING", "MEMBER_MISSING", "TEMP_ROLE_LIMIT", "CONFLICT", "UNAVAILABLE"];
  it("кодовете в модула са точно тези", () => { expect([...tr.TEMP_ROLE_CODES].sort()).toEqual([...CODES].sort()); });
  it.each(["en", "bg", "de", "es", "fr", "it", "nl", "pl"])("%s", async (lang) => {
    const dict = (await import(`../i18n/${lang}.js`)).default;
    for (const c of CODES) expect(dict[`tr.err.${c}`], `${lang}: ${c}`).toBeTruthy();
    if (lang !== "en") for (const c of CODES) expect(dict[`tr.err.${c}`]).not.toBe(t(`tr.err.${c}`, "en"));
  });
});
