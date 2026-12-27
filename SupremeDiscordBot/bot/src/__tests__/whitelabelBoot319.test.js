// bot/src/__tests__/whitelabelBoot319.test.js
// 3.19.0, Д18.15 (docs/AUDIT_319_SPEC.md) — вдигане и смяна на бранд бота, без изоставени връзки към Discord.
// Реалният clientManager.js с подменен discord.js Client (без gateway).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const h = vi.hoisted(() => ({ made: [], login: null, order: [], api: { get: null, delete: null }, register: null }));
vi.mock("discord.js", async (importOriginal) => {
  const real = await importOriginal();
  class FakeClient {
    constructor() {
      this.handlers = new Map(); this.ready = false; this.user = { id: `90000000000000000${h.made.length + 1}`, tag: "b", username: "b", edit: async () => { h.order.push("brand"); } };
      this.guilds = { cache: new Map() };
      this.rest = { patch: vi.fn() };
      this.destroy = vi.fn(async () => { h.order.push(`destroy${h.made.indexOf(this)}`); this.ready = false; });
      h.made.push(this);
    }
    on(n, f) { this.handlers.set(n, [...(this.handlers.get(n) || []), f]); return this; }
    once(n, f) { return this.on(n, f); }
    async emitReady() { this.ready = true; for (const f of this.handlers.get(real.Events.ClientReady) || []) await f(this); }
    login(t) { return h.login(t, this); }
    isReady() { return this.ready; }
  }
  class FakeRest { setToken() { return this; } async put() {} }
  return { ...real, Client: FakeClient, REST: FakeRest };
});
vi.mock("../utils/api.js", async (orig) => ({
  ...(await orig()), registerServer: (...a) => h.register(...a),
  default: { get: (...a) => h.api.get(...a), delete: (...a) => h.api.delete(...a), post: vi.fn(async () => ({ data: {} })), patch: vi.fn(async () => ({ data: {} })) },
}));

const SID = "111111111111111111";
const { bootCustomClient, restartCustomClient, reconcileCustomClients, bootAllCustomClients, shutdownCustomClient, expectCustomClients, customClients } = await import("../services/clientManager.js");
const { setMainClient, anotherBotIn, ownMessage, guildsFor } = await import("../services/guildScope.js");
const { expireTempRole } = await import("../utils/tempRoles.js");
const guildDelete = (await import("../events/guildDelete.js")).default;
const { Events } = await import("discord.js");
const main = { commands: new Map(), isReady: () => true, guilds: { cache: new Map() }, user: { id: "1" } };

beforeEach(async () => {
  for (const m of ["log", "warn", "error"]) vi.spyOn(console, m).mockImplementation(() => {});
  h.made.length = 0; h.order.length = 0;
  h.login = async (_t, c) => { c.ready = true; };
  h.api.get = vi.fn(async (url) => ({ data: url.endsWith("/token") ? { token: "t" } : url.endsWith("/branding") ? { name: "New" } : url.endsWith("with-custom-tokens") ? [{ id: SID }] : {} }));
  h.api.delete = vi.fn(async () => ({ data: {} }));
  h.register = vi.fn(async () => ({}));
  customClients.clear(); main.guilds.cache.clear();
  await shutdownCustomClient(SID); // и „чакан ли е“ започва отначало
  setMainClient(main);
});
afterEach(() => vi.restoreAllMocks());

describe("една връзка към Discord на сървър", () => {
  it("смяна на токена: старият бот слиза, преди новият да се пребоядиса", async () => {
    const old = await bootCustomClient(SID, main);
    const fresh = await restartCustomClient(SID, main);
    expect(fresh).not.toBe(old);
    expect(old.destroy).toHaveBeenCalledTimes(1);
    expect(customClients.get(SID)).toBe(fresh);
    expect(h.order.indexOf("destroy0")).toBeLessThan(h.order.indexOf("brand"));
  });
  it("метлата вдига нов бот на мястото на изпаднал → изпадналият не остава да се свързва сам", async () => {
    const stuck = await bootCustomClient(SID, main);
    stuck.ready = false;
    await reconcileCustomClients(main);
    expect(customClients.get(SID)).not.toBe(stuck);
    expect(stuck.destroy).toHaveBeenCalledTimes(1);
  });
  it("грешен токен: провалилият се клиент се затваря, работещият остава", async () => {
    const old = await bootCustomClient(SID, main);
    h.login = async () => { throw Object.assign(new Error("An invalid token was provided."), { code: "TokenInvalid" }); };
    expect(await restartCustomClient(SID, main)).toBe(old);
    expect(h.made[1].destroy).toHaveBeenCalledTimes(1);
    expect(old.destroy).not.toHaveBeenCalled();
  });
  it("токенът е махнат → няма върнат угасен клиент като „работещ“", async () => {
    const old = await bootCustomClient(SID, main);
    h.api.get = vi.fn(async () => ({ data: { token: null } }));
    expect(await restartCustomClient(SID, main)).toBeNull();
    expect(old.destroy).toHaveBeenCalledTimes(1);
  });
});

describe("„напуснат“ ли е сървърът", () => {
  it("бранд ботът още се свързва → не гадаем, че го няма", async () => {
    const c = await bootCustomClient(SID, main);
    c.ready = false;
    expect(anotherBotIn(SID, main)).toBe(true);
    c.ready = true;
    expect(anotherBotIn(SID, main)).toBe(false);
  });
  it("бранд ботът се свърза, но го няма в сървъра, и главният го няма → сървърът е „напуснат“", async () => {
    await bootCustomClient(SID, main);
    await h.made[0].emitReady();
    expect(h.api.delete).toHaveBeenCalledWith(`/bot/server/${SID}`);
  });
  it("някой от двата е вътре → нищо не се отбелязва", async () => {
    main.guilds.cache.set(SID, { id: SID });
    await bootCustomClient(SID, main);
    await h.made[0].emitReady();
    main.guilds.cache.clear();
    h.made[0].guilds.cache.set(SID, { id: SID });
    await h.made[0].emitReady();
    expect(h.api.delete).not.toHaveBeenCalled();
    expect(h.register).toHaveBeenCalledTimes(1);
  });
});

describe("бранд ботът още се свързва → „опитай пак“, не „няма го“ (Д18.20)", () => {
  const CH = "222222222222222222", MSG = "333333333333333333";
  const role = { serverId: SID, userId: "4", roleId: "5" };
  /** Главният е в сървъра и вижда съобщение, пратено от бранд бота. */
  const mainSees = (author) => {
    const channel = { id: CH, guildId: SID, messages: { fetch: async () => ({ id: MSG, author: { id: author } }) } };
    main.guilds.cache.set(SID, { id: SID, client: main, channels: { cache: new Map([[CH, channel]]) } });
  };
  const connecting = async () => { const c = await bootCustomClient(SID, main); c.ready = false; return c; };
  beforeEach(() => { main.guilds.fetch = vi.fn(async () => { throw Object.assign(new Error("Unknown Guild"), { code: 10004 }); }); });

  it("изтекла платена роля не се брои за махната", async () => {
    const c = await connecting();
    expect(await expireTempRole(main, role)).toEqual({ ok: false, code: "BOT_CONNECTING" });
    c.ready = true; // свърза се и наистина го няма
    c.guilds.fetch = main.guilds.fetch;
    expect(await expireTempRole(main, role)).toEqual({ ok: false, code: "BOT_NOT_IN_SERVER" });
  });
  it("редакция на негово съобщение → „още се свързва“, не „публикувай пак“ и не „изтрито е“", async () => {
    await connecting();
    mainSees("900000000000000001");
    await expect(ownMessage(SID, CH, MSG, main)).rejects.toMatchObject({ code: "BOT_CONNECTING" });
    main.guilds.cache.clear();
    await expect(ownMessage(SID, CH, MSG, main)).rejects.toMatchObject({ code: "BOT_CONNECTING" });
  });
  it("съобщение на главния се редактира и докато бранд ботът се свързва", async () => {
    await connecting();
    mainSees(main.user.id);
    expect((await ownMessage(SID, CH, MSG, main)).msg.id).toBe(MSG);
  });
  it("при старт на процеса, преди списъкът с бранд ботове да е прочетен, също не гадаем", async () => {
    let release;
    h.api.get = vi.fn((url) => (url.endsWith("with-custom-tokens") ? new Promise((r) => { release = () => r({ data: [] }); }) : Promise.resolve({ data: {} })));
    expectCustomClients();
    const booting = bootAllCustomClients(main);
    await expect(guildsFor(SID, main, { strict: true })).rejects.toMatchObject({ code: "BOT_CONNECTING" });
    release();
    await booting;
    expect(await guildsFor(SID, main, { strict: true })).toEqual([]);
  });
  it("бекендът не отговаря при старт → пробва се пак до минута, не след 6 часа", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const works = h.api.get;
      h.api.get = vi.fn(async () => { throw new Error("ECONNREFUSED"); });
      expectCustomClients();
      await bootAllCustomClients(main);
      await expect(guildsFor(SID, main, { strict: true })).rejects.toMatchObject({ code: "BOT_CONNECTING" });
      h.api.get = works;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(customClients.get(SID)?.isReady()).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it("неуспяло свързване също се повтаря скоро", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const works = h.login;
      h.login = async () => { throw new Error("connect ETIMEDOUT"); };
      await bootAllCustomClients(main);
      expect(customClients.has(SID)).toBe(false);
      h.login = works;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(customClients.get(SID)?.isReady()).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  // Истинските грешки: discord.js дава код само при 401; отказът от gateway е без код (@discordjs/ws).
  it.each([[{ code: "TokenInvalid", message: "An invalid token was provided." }], [{ message: "Used disallowed intents" }], [{ message: "Authentication failed" }]])("%o: няма какво да се чака → изпадналият клиент слиза, сървърът може да е „напуснат“", async (refusal) => {
    const stuck = await connecting();
    stuck.guilds.cache.set(SID, { id: SID }); // остарял кеш на отнет токен
    h.login = async () => { throw Object.assign(new Error(refusal.message), refusal); };
    await reconcileCustomClients(main);
    expect(stuck.destroy).toHaveBeenCalledTimes(1);
    expect(customClients.has(SID)).toBe(false);
    expect(anotherBotIn(SID, main)).toBe(false);
  });
  it("главният няма право за ролята, а бранд ботът се свързва → „опитай пак“", async () => {
    await connecting();
    main.guilds.cache.set(SID, { id: SID, client: main, roles: { cache: new Map([["5", { id: "5" }]]) }, members: { me: { permissions: { has: () => false } } } });
    expect(await expireTempRole(main, role)).toEqual({ ok: false, code: "BOT_CONNECTING" });
  });
  it("мрежова грешка при вдигане → още го чакаме", async () => {
    h.login = async () => { throw Object.assign(new Error("connect ETIMEDOUT"), { code: "ETIMEDOUT" }); };
    await bootCustomClient(SID, main);
    expect(anotherBotIn(SID, main)).toBe(true);
  });
  it("главният още не е свързан → празният му кеш не значи „напуснат“", async () => {
    main.isReady = () => false;
    await bootCustomClient(SID, main);
    await h.made[0].emitReady();
    main.isReady = () => true;
    expect(h.api.delete).not.toHaveBeenCalled();
  });
  it("главният напуска, докато бранд ботът се свързва, а той получава отказ → сървърът е „напуснат“, веднъж", async () => {
    await connecting();
    await guildDelete.execute({ id: SID, name: "S", client: main });
    expect(h.api.delete).not.toHaveBeenCalled();
    h.login = async () => { throw new Error("Authentication failed"); };
    await reconcileCustomClients(main);
    await reconcileCustomClients(main);
    expect(h.api.delete.mock.calls).toEqual([[`/bot/server/${SID}`]]);
  });
  it("токенът е сменен в Discord, докато ботът работи → мъртвият клиент слиза и главният поема", async () => {
    const c = await bootCustomClient(SID, main); // isReady() остава true и след необратимо затваряне
    c.handlers.get(Events.ShardDisconnect).forEach((f) => f({ code: 4004 }, 0));
    await vi.waitFor(() => expect(c.destroy).toHaveBeenCalledTimes(1));
    expect(customClients.has(SID)).toBe(false);
    expect(h.api.delete).not.toHaveBeenCalled(); // още е член на сървъра — данните не тръгват за изтриване
  });
});

describe("вдигане, смяна и сваляне по едно и също време (Д18.20)", () => {
  const slowLogin = () => { const go = []; h.login = (_t, c) => new Promise((r) => go.push(() => { c.ready = true; r(); })); return go; };
  const started = (n) => vi.waitFor(() => expect(h.made.length).toBe(n));

  it("нов токен, докато старият още се свързва → в картата остава ботът с новия", async () => {
    const used = [];
    let token = "old";
    h.api.get = vi.fn(async (url) => ({ data: url.endsWith("/token") ? { token } : {} }));
    const go = slowLogin(), slow = h.login;
    h.login = (t, c) => { used.push(t); return slow(t, c); };
    const first = bootCustomClient(SID, main);
    await started(1);
    token = "new";
    const second = restartCustomClient(SID, main);
    go[0]();
    await first;
    await vi.waitFor(() => expect(go.length).toBe(2));
    go[1]();
    await second;
    expect(used).toEqual(["old", "new"]);
    expect(customClients.get(SID)).toBe(h.made[1]);
    expect(h.made[0].destroy).toHaveBeenCalledTimes(1);
  });
  it("правото пада, докато ботът се свързва → той не влиза в картата", async () => {
    const go = slowLogin();
    const booting = bootCustomClient(SID, main);
    await started(1);
    h.api.get = vi.fn(async () => ({ data: [] }));
    await reconcileCustomClients(main);
    go[0]();
    expect(await booting).toBeNull();
    expect(customClients.has(SID)).toBe(false);
    expect(h.made[0].destroy).toHaveBeenCalledTimes(1);
  });
  it("сваляне, което се бави, не изхвърля току-що вдигнатия нов бот", async () => {
    const old = await bootCustomClient(SID, main);
    let done; old.destroy = vi.fn(() => new Promise((r) => { done = r; }));
    const stopping = shutdownCustomClient(SID);
    const fresh = await bootCustomClient(SID, main);
    done();
    await stopping;
    expect(fresh).not.toBe(old);
    expect(customClients.get(SID)).toBe(fresh);
  });
});
