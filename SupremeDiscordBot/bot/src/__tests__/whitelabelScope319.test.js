// bot/src/__tests__/whitelabelScope319.test.js
// 3.19.0, Д12.2–Д12.4 (docs/AUDIT_319_SPEC.md) — White-label сървър, в който е само бранд ботът.
// Реалните вътрешни маршрути: index.js с подменени express и discord.js Client (без gateway).
// Тук са и Д7 (нищо не се реже), Д10.2 (без празен канал за обсъждане) и Д17.4 (напомнянето) — същите маршрути.
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { Collection } from "discord.js";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const h = vi.hoisted(() => ({ routes: new Map(), api: { get: null, post: null, patch: null, delete: null } }));

vi.mock("express", () => {
  const reg = (method) => (path, ...handlers) => { h.routes.set(`${method} ${path}`, handlers); };
  const app = { use: vi.fn(), get: reg("GET"), post: reg("POST"), listen: vi.fn() };
  const express = () => app;
  express.json = () => (_req, _res, next) => next();
  return { default: express };
});
vi.mock("discord.js", async (importOriginal) => {
  const real = await importOriginal();
  class FakeClient {
    constructor() {
      this.user = { id: "900000000000000001" };
      this.users = { fetch: async () => null, send: async () => null };
      this.guilds = { cache: new Map(), fetch: async () => null };
      this.channels = { cache: new Map(), fetch: async () => { throw Object.assign(new Error("Missing Access"), { code: 50001 }); } };
      this.rest = { patch: vi.fn() };
    }
    on() { return this; }
    once() { return this; }
    login() { return Promise.resolve("tok"); }
    isReady() { return true; }
  }
  return { ...real, Client: FakeClient };
});
vi.mock("../utils/api.js", async (orig) => {
  const api = {
    get: (...a) => h.api.get(...a), post: (...a) => h.api.post(...a),
    patch: (...a) => h.api.patch(...a), put: vi.fn(async () => ({ data: {} })), delete: (...a) => h.api.delete(...a),
  };
  return { ...(await orig()), default: api, registerServer: (...a) => h.register(...a),
    getPanel: async () => h.panel, markPanelSpawned: async () => ({}) };
});

const SID = "111111111111111111", CH = "222222222222222222", MSG = "333333333333333333";
const MAIN = "900000000000000001", BRAND = "900000000000000002", APPLICANT = "444444444444444444";

let main, brand, customClients, guildDelete, scope;

/** Сървър, какъвто го вижда даден бот. `author` — кой е пратил съобщението MSG. */
function guildOf(client, { author = client.user.id, canView = true, messageErr = null } = {}) {
  const edit = vi.fn(async () => ({}));
  const msg = { id: MSG, author: { id: author }, edit, delete: vi.fn(async () => ({})), embeds: [], components: [], reactions: { cache: new Map() }, react: vi.fn(async () => {}) };
  const guild = { id: SID, name: "Srv", client, iconURL: () => null };
  const channel = {
    id: CH, guildId: SID, guild, client, isTextBased: () => true, isThread: () => false,
    permissionsFor: () => ({ has: () => canView }),
    send: vi.fn(async () => (canView ? { id: "sent" } : Promise.reject(Object.assign(new Error("Missing Access"), { code: 50001 })))),
    messages: { fetch: vi.fn(async () => { if (messageErr) throw Object.assign(new Error(`discord ${messageErr}`), { code: messageErr }); return msg; }) },
  };
  Object.assign(guild, {
    channels: { cache: new Collection([[CH, channel]]), fetch: vi.fn(async (id) => (id ? channel : new Map([[CH, channel]]))), create: vi.fn(async () => channel) },
    roles: { cache: new Map(), fetch: vi.fn(async (id) => (id ? null : new Map())) },
    members: { me: { id: client.user.id, permissions: { has: () => true } }, cache: new Map(), fetch: vi.fn(async (a) => (a ? null : new Map())), search: vi.fn(async () => new Map()) },
  });
  client.guilds.cache.set(SID, guild);
  return { guild, channel, msg, edit };
}
const mkBrand = () => ({
  isWhiteLabel: true, isReady: () => true, user: { id: BRAND, tag: "Brand#1" }, destroy: vi.fn(async () => {}),
  users: { fetch: vi.fn(async () => null) }, guilds: { cache: new Map(), fetch: vi.fn(async () => null) },
  channels: { cache: new Map(), fetch: vi.fn(async () => { throw new Error("глобално търсене"); }) },
});

async function call(path, body, { method = "POST", params = {}, query = {} } = {}) {
  const chain = h.routes.get(`${method} ${path}`);
  if (!chain) throw new Error(`няма маршрут ${path}`);
  const out = { status: 200, body: undefined };
  const res = { status(c) { out.status = c; return res; }, json(b) { out.body = b; return res; } };
  await chain[chain.length - 1]({ body, params, query, headers: {} }, res);
  return out;
}

beforeAll(async () => {
  for (const m of ["log", "warn", "error"]) vi.spyOn(console, m).mockImplementation(() => {});
  process.env.BOT_API_PORT = "0";
  main = (await import("../index.js")).client;
  const manager = await import("../services/clientManager.js");
  customClients = manager.customClients;
  h.api.get = async () => ({ data: [] });
  await manager.bootAllCustomClients(main); // както при ClientReady: списъкът с бранд ботове вече е прочетен
  scope = await import("../services/guildScope.js");
  guildDelete = (await import("../events/guildDelete.js")).default;
}, 60_000);

beforeEach(() => {
  h.api.get = vi.fn(async () => ({ data: {} }));
  h.api.post = vi.fn(async () => ({ data: {} }));
  h.api.patch = vi.fn(async () => ({ data: {} }));
  h.api.delete = vi.fn(async () => ({ data: {} }));
  h.register = vi.fn(async () => ({}));
  h.panel = { id: "p1", serverId: SID, channelId: CH, messageId: MSG, title: "T", description: "D", buttonStyle: "BUTTON", buttons: [{ id: "b1", label: "Open", style: "PRIMARY" }] };
  main.guilds.cache.clear();
  customClients.clear();
  brand = mkBrand();
  customClients.set(SID, brand);
});

describe("Д12.2 — само бранд ботът е в сървъра", () => {
  const poll = { id: "pl1", question: "Q", options: ["a", "b"] };
  const sends = [
    ["/internal/form-spawn", { serverId: SID, channelId: CH, formId: "f1", formName: "F" }],
    ["/internal/poll-spawn", { serverId: SID, channelId: CH, poll }],
    ["/internal/ticket-reply", { serverId: SID, channelId: CH, content: "hi" }],
    ["/internal/ticket-claimed", { serverId: SID, channelId: CH, claimerId: APPLICANT }],
    ["/internal/ticket-assigned", { serverId: SID, channelId: CH, assigneeId: APPLICANT, ticketId: "t1" }],
    ["/internal/scheduled-message-send", { serverId: SID, channelId: CH, content: "hi" }],
    ["/internal/admin-broadcast", { serverId: SID, channelId: CH, message: "hi" }],
    ["/internal/application-discussion-decision", { serverId: SID, channelId: CH, outcome: "APPROVED" }],
    ["/internal/application-transcript", { serverId: SID, channelId: CH, applicationId: "a1", formName: "F", applicantId: APPLICANT, applicantTag: "u", action: "approve", reviewerId: APPLICANT, reviewerTag: "r", transcript: "**Q**\nA" }],
    ["/internal/giveaway-ended", { serverId: SID, channelId: CH, prize: "P", winners: [], giveawayId: "g1" }],
    ["/internal/panel-spawn", { serverId: SID, channelId: CH, panelId: "p1" }],
    ["/internal/game-trivia", { serverId: SID, event: "POST", round: { id: "r1", channelId: CH, question: "Q", options: ["a", "b"], expiresAt: new Date(Date.now() + 6e5).toISOString() } }],
    ["/internal/game-season-end", { serverId: SID, season: { name: "S1" }, top: [], announceChannelId: CH }],
  ];
  it.each(sends)("%s праща през бранд бота", async (path, body) => {
    const b = guildOf(brand);
    const out = await call(path, body);
    expect(out.status).toBe(200);
    expect(b.channel.send).toHaveBeenCalled();
  });

  it("каталогът с канали и роли, имената на членове и търсенето намират сървъра", async () => {
    guildOf(brand);
    expect((await call("/internal/guild/:guildId/directory", null, { method: "GET", params: { guildId: SID } })).status).toBe(200);
    expect((await call("/internal/guild/:guildId/members", null, { method: "GET", params: { guildId: SID }, query: { ids: APPLICANT } })).status).toBe(200);
    expect((await call("/internal/member-search", { guildId: SID, q: "iva" })).status).toBe(200);
    expect((await call("/internal/guild-member-roles", { serverId: SID, userId: APPLICANT })).status).toBe(200);
    expect((await call("/internal/giveaway-members-check", { serverId: SID, userIds: [APPLICANT] })).status).toBe(200);
  });

  it("ЛС с решението идва от бранд бота; ако той не може — от главния", async () => {
    guildOf(brand);
    const viaBrand = vi.fn(async () => ({})), viaMain = vi.fn(async () => ({}));
    brand.users.fetch = vi.fn(async () => ({ send: viaBrand }));
    main.users.fetch = vi.fn(async () => ({ send: viaMain }));
    const body = { serverId: SID, userId: APPLICANT, dmMessage: "ok", action: "approve" };
    expect((await call("/internal/application-apply-outcome", body)).body.dmSent).toBe(true);
    expect(viaBrand).toHaveBeenCalledTimes(1);
    expect(viaMain).not.toHaveBeenCalled();
    viaBrand.mockRejectedValue(Object.assign(new Error("no mutual"), { code: 50278 }));
    expect((await call("/internal/application-apply-outcome", body)).body.dmSent).toBe(true);
    expect(viaMain).toHaveBeenCalledTimes(1);
  });

  it("тикет, отворен от главния бот (скрит за бранд бота), получава отговора през главния", async () => {
    const b = guildOf(brand, { canView: false }), m = guildOf(main);
    expect((await call("/internal/ticket-reply", { serverId: SID, channelId: CH, content: "hi" })).status).toBe(200);
    expect(m.channel.send).toHaveBeenCalledTimes(1);
    expect(b.channel.send).not.toHaveBeenCalled();
  });

  it("чужд канал остава недостъпен и през двата бота", async () => {
    const b = guildOf(brand);
    b.channel.guildId = "999999999999999999";
    expect((await call("/internal/ticket-reply", { serverId: SID, channelId: CH, content: "hi" })).status).toBe(502);
    expect(b.channel.send).not.toHaveBeenCalled();
  });

  it("гейт: маршрутите не питат направо главния клиент", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(join(here, "..", "index.js"), "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    const routes = src.slice(src.indexOf("app.use(requireBotSecret)"), src.indexOf("client.once(Events.ClientReady"));
    const direct = [...routes.matchAll(/(?<!\.)\bclient\.(guilds|channels|users)\b/g)].map((m) => m[0]);
    // Без изключения: и /internal/dm-user минава през списъка с наши ботове (Д18.15).
    expect(direct).toEqual([]);
    for (const f of ["panelHandler.js", "ticketHandler.js", "applicationHandler.js"]) {
      expect(readFileSync(join(here, "..", "internal", f), "utf8")).not.toMatch(/client\.(guilds|channels|users)\b/);
    }
  });
});

describe("Д12.3 — редактира ботът, който е пратил съобщението", () => {
  it("анкета, пратена от главния, се затваря от него, макар бранд ботът да е в сървъра", async () => {
    const b = guildOf(brand, { author: MAIN }), m = guildOf(main, { author: MAIN });
    const out = await call("/internal/poll-update", { serverId: SID, channelId: CH, messageId: MSG, question: "Q", options: [{ label: "a", votes: 1 }, { label: "b", votes: 0 }] });
    expect(out.status).toBe(200);
    expect(m.edit).toHaveBeenCalledTimes(1);
    expect(b.edit).not.toHaveBeenCalled();
  });
  it("панел: същото; а 50001 от единия бот не пречи на другия", async () => {
    const b = guildOf(brand, { messageErr: 50001 }), m = guildOf(main, { author: MAIN });
    expect((await call("/internal/panel-update", { serverId: SID, panelId: "p1" })).body).toEqual({ ok: true });
    expect(m.edit).toHaveBeenCalledTimes(1);
    expect(b.edit).not.toHaveBeenCalled();
  });
  it("решение от таблото оцветява съобщението през автора му", async () => {
    const b = guildOf(brand, { author: MAIN }), m = guildOf(main, { author: MAIN });
    await call("/internal/application-reviewed", { serverId: SID, applicationId: "a1", action: "approve", reviewMessageId: MSG, reviewChannelId: CH, reviewerTag: "r" });
    expect(m.edit).toHaveBeenCalledTimes(1);
    expect(b.edit).not.toHaveBeenCalled();
  });
  it("съобщение на чужд бот → грешка, не „изтрито“ (иначе в Discord остават два панела)", async () => {
    guildOf(brand, { author: "777777777777777777" });
    await expect(scope.ownMessage(SID, CH, MSG, main)).rejects.toThrow(/another bot/);
  });
});

describe("Д18.15 — съобщение на предишния бранд бот (токенът е сменен)", () => {
  const FORMER = "777777777777777777";
  const routes = [
    ["/internal/panel-update", { serverId: SID, panelId: "p1" }],
    ["/internal/reaction-role-update", { serverId: SID, rrmId: "r1" }],
    ["/internal/verification-update", { serverId: SID, panelId: "v1" }],
    ["/internal/poll-update", { serverId: SID, channelId: CH, messageId: MSG, question: "Q", options: [{ label: "a", votes: 1 }] }],
  ];
  for (const [path, body] of routes) {
    it(`${path} → 409 с ясно „публикувай пак“, не вечен 500`, async () => {
      guildOf(brand, { author: FORMER });
      h.api.get = vi.fn(async () => ({ data: { id: "x", serverId: SID, channelId: CH, messageId: MSG, pairs: [], title: "T", type: "BUTTON" } }));
      const out = await call(path, body);
      expect(out.status).toBe(409);
      expect(out.body.error).toMatch(/publish it again/i);
    });
  }
});

describe("Д18.20 — редакция, докато бранд ботът още се свързва", () => {
  it("маршрутите връщат 503 „опитай пак“, не „публикувай пак“", async () => {
    const { expectCustomClients, bootAllCustomClients } = await import("../services/clientManager.js");
    customClients.clear();
    guildOf(main, { author: BRAND });
    h.api.get = vi.fn(async (url) => ({ data: url.endsWith("with-custom-tokens") ? [] : { id: "x", serverId: SID, channelId: CH, messageId: MSG, pairs: [], title: "T", type: "BUTTON" } }));
    expectCustomClients();
    for (const [path, body] of [
      ["/internal/panel-update", { serverId: SID, panelId: "p1" }],
      ["/internal/reaction-role-update", { serverId: SID, rrmId: "r1" }],
      ["/internal/verification-update", { serverId: SID, panelId: "v1" }],
      ["/internal/poll-update", { serverId: SID, channelId: CH, messageId: MSG, question: "Q", options: [{ label: "a", votes: 1 }] }],
    ]) {
      const out = await call(path, body);
      expect(out.status, path).toBe(503);
      expect(out.body.error).toMatch(/try again/i);
    }
    expect((await call("/internal/reaction-role-delete", { serverId: SID, channelId: CH, messageId: MSG })).status).toBe(503);
    await bootAllCustomClients(main);
  });
});

describe("Д18.15 — ЛС от платформата стига и до сървър само с бранд бот", () => {
  const OWNER = "555555555555555555";
  const embed = { title: "Payment failed" };
  const dm = (over = {}) => call("/internal/dm-user", { userId: OWNER, embed, purpose: "PAYMENT_FAILED", serverId: SID, ...over });
  it("главният не може (няма общ сървър) → праща бранд ботът", async () => {
    guildOf(brand);
    main.users.send = vi.fn(async () => { throw Object.assign(new Error("no mutual guilds"), { code: 50278 }); });
    brand.users.send = vi.fn(async () => ({ id: "m" }));
    expect((await dm()).body).toEqual({ ok: true });
    expect(brand.users.send).toHaveBeenCalledWith(OWNER, expect.objectContaining({ embeds: [embed], allowedMentions: { parse: [] } }));
  });
  it("главният може → бранд ботът мълчи; без serverId бранд ботът не се пипа", async () => {
    guildOf(brand);
    main.users.send = vi.fn(async () => ({ id: "m" }));
    brand.users.send = vi.fn(async () => ({ id: "m" }));
    expect((await dm()).body).toEqual({ ok: true });
    main.users.send = vi.fn(async () => { throw Object.assign(new Error("x"), { code: 50007 }); });
    expect((await dm({ serverId: undefined })).body).toEqual({ ok: false, reason: "dm_unreachable" });
    expect(brand.users.send).not.toHaveBeenCalled();
  });
});

describe("Д12.4 — махането на единия бот не гаси другия", () => {
  it("главният е махнат, бранд ботът остава → сървърът не е „напуснат“", async () => {
    const m = guildOf(main); guildOf(brand);
    main.guilds.cache.delete(SID);
    await guildDelete.execute(m.guild);
    expect(h.api.delete).not.toHaveBeenCalled();
    expect(customClients.has(SID)).toBe(true);
  });
  it("бранд ботът е махнат, главният остава → същото, а бранд ботът чака нова покана", async () => {
    guildOf(main); const b = guildOf(brand);
    brand.guilds.cache.delete(SID);
    await guildDelete.execute(b.guild);
    expect(h.api.delete).not.toHaveBeenCalled();
    expect(brand.destroy).not.toHaveBeenCalled();
  });
  it("и двата ги няма → сървърът е „напуснат“", async () => {
    const m = guildOf(main);
    main.guilds.cache.delete(SID);
    await guildDelete.execute(m.guild);
    expect(h.api.delete).toHaveBeenCalledWith(`/bot/server/${SID}`);
  });
  it("бранд бот, който при вдигане вече е в сървъра, го връща в таблото", async () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "services", "clientManager.js"), "utf8");
    const ready = src.slice(src.indexOf("client.once(Events.ClientReady"), src.indexOf("client.on(Events.GuildCreate"));
    expect(ready).toMatch(/registerServer\(/);
  });
});

describe("кешът на членовете е на клиент, не на сървър", () => {
  it("след смяна на токена (нов клиент, същият сървър) запазването на роли продължава да работи", async () => {
    const { createMemberCacheWarmer } = await import("../utils/memberCacheWarm.js");
    const w = createMemberCacheWarmer({ listEnabledIds: async () => [SID], isEnabled: async () => true, pauseMs: 0 });
    const a = guildOf(main).guild, b = guildOf(brand).guild;
    await w.warmGuild(a);
    await w.warmGuild(b);
    expect(a.members.fetch).toHaveBeenCalledTimes(1);
    expect(b.members.fetch).toHaveBeenCalledTimes(1);
  });
});

describe("Д7 — кандидатурата излиза цяла, в лимитите на Discord", () => {
  // Реалистичен текст: 20 въпроса по ~900 знака — старият код режеше на 4000.
  const transcript = Array.from({ length: 20 }, (_, i) => `**Question ${i + 1}**\n${`word${i} `.repeat(130).trim()}`).join("\n\n");
  const chars = (e) => (e.title || "").length + (e.description || "").length + (e.footer?.text || "").length + (e.fields || []).reduce((n, f) => n + f.name.length + f.value.length, 0);
  const check = (channel) => {
    const messages = channel.send.mock.calls.map(([m]) => m).filter((m) => m.embeds?.some((e) => /Question|word/.test(e.description || "")));
    expect(messages.length).toBeGreaterThan(1);
    for (const m of messages) {
      expect(m.embeds.length).toBeLessThanOrEqual(10);
      expect(m.embeds.reduce((n, e) => n + chars(e), 0)).toBeLessThanOrEqual(6000);
      for (const e of m.embeds) expect((e.description || "").length).toBeLessThanOrEqual(4096);
    }
    const words = (x) => x.split(/\s+/).filter(Boolean).join(" ");
    expect(words(messages.flatMap((m) => m.embeds.map((e) => e.description)).join(" "))).toBe(words(transcript));
  };

  it("транскриптът след решение", async () => {
    const { channel } = guildOf(brand);
    const r = await call("/internal/application-transcript", {
      serverId: SID, channelId: CH, applicationId: "a1", formName: "F", applicantId: APPLICANT, applicantTag: "bob",
      action: "approve", reviewerTag: "mod", reviewerId: "5", note: "ok", transcript,
    });
    expect(r.status).toBe(200);
    check(channel);
  });

  it("копието в канала за обсъждане", async () => {
    const { channel } = guildOf(brand);
    const r = await call("/internal/application-discuss", { serverId: SID, applicantId: APPLICANT, applicantTag: "bob", reviewerId: "555555555555555555", applicationId: "app-12345678", formName: "F", ticketId: "t1", transcript });
    expect(r.body).toMatchObject({ ok: true, channelId: CH });
    check(channel);
  });
});

describe("Д10.2 — каналът за обсъждане не остава празен", () => {
  const body = { serverId: SID, applicantId: APPLICANT, applicantTag: "bob", reviewerId: "555555555555555555", applicationId: "app-12345678", formName: "F", ticketId: "t1", transcript: "x" };

  it("приветствието не минава → каналът се трие и бекендът чува провал", async () => {
    const { channel } = guildOf(brand);
    channel.delete = vi.fn(async () => {});
    channel.send.mockRejectedValue(Object.assign(new Error("Missing Permissions"), { code: 50013 }));
    const r = await call("/internal/application-discuss", body);
    expect(r.status).toBe(500);
    expect(r.body.ok).toBe(false);
    expect(channel.delete).toHaveBeenCalledTimes(1);
  });

  it("ревюър извън кеша и изтрита роля не спират канала", async () => {
    const { guild } = guildOf(brand);
    const { PermissionOverwrites, OverwriteType } = await import("discord.js");
    guild.roles.cache.set("666666666666666666", { id: "666666666666666666" });
    guild.roles.resolve = (id) => guild.roles.cache.get(id) || null;
    guild.client.users.resolve = () => null; // никой не е в кеша
    const r = await call("/internal/application-discuss", { ...body, managerRoleIds: ["666666666666666666", "777777777777777777"] });
    expect(r.body.ok).toBe(true);
    const { permissionOverwrites } = guild.channels.create.mock.calls[0][0];
    // Истинската библиотека: без вид и без кеш хвърля InvalidType и канал няма.
    const sent = permissionOverwrites.filter((o) => o.id !== SID).map((o) => PermissionOverwrites.resolve(o, guild));
    expect(sent.map((o) => [o.id, o.type])).toEqual([
      [APPLICANT, OverwriteType.Member], ["555555555555555555", OverwriteType.Member],
      [guild.members.me.id, OverwriteType.Member], // 3.24.0: ботът вижда канала, който създава (Б1)
      ["666666666666666666", OverwriteType.Role],
    ]);
  });
});

describe("Д17.4 — напомнянето не се повтаря", () => {
  const body = { applicationId: "rem1", serverId: SID, channelId: CH, messageId: MSG, roleIds: ["8"], applicantId: APPLICANT, formName: "F", waitingHours: 5, reminder: 1, max: 3 };
  it("бекендът пита пак, докато първото още се праща → един таг; провал при пращането → може пак", async () => {
    const { guild, channel } = guildOf(brand);
    guild.roles.cache.set("8", { id: "8" });
    let finish;
    channel.send.mockImplementationOnce(() => new Promise((r) => { finish = () => r({ id: "x" }); }));
    const first = call("/internal/application-reminder", body);
    await new Promise((r) => setTimeout(r, 5));
    const second = await call("/internal/application-reminder", body);
    expect(second.body).toMatchObject({ ok: true, duplicate: true });
    finish();
    expect((await first).body).toEqual({ ok: true });
    expect(channel.send).toHaveBeenCalledTimes(1);

    channel.send.mockRejectedValueOnce(new Error("socket hang up"));
    const other = { ...body, applicationId: "rem2" };
    expect((await call("/internal/application-reminder", other)).status).toBe(500);
    expect((await call("/internal/application-reminder", other)).body).toEqual({ ok: true });
  });
});
