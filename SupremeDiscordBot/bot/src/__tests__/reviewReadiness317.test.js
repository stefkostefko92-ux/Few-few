// bot/src/__tests__/reviewReadiness317.test.js
// 3.17.0 — готовност за прегледа на привилегированите intents (docs/DISCORD_REVIEW_SPEC.md).
// Тестовете са писани ПРЕДИ кода (ядро: лични данни). Всеки блок носи номера от спецификацията.
//
//   Р1 — броенето не чете текста на съобщение без споменаване на бота; нова команда /count.
//   Р4 — нула непоискани лични съобщения: приветствието е бутон, всяко ЛС е в списък с причина.
//   Р6 — логът на съобщенията не копира тикет каналите (и при „не знам“ не копира).
//   Р8.1 — изтриване извън тикет не стига до бекенда като тикет съобщение.
//   Р1.6 — текстът на съобщение се чете само в изброени файлове.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const apiPost = vi.fn();
const apiGet = vi.fn();
const apiPatch = vi.fn();
const markTicketMessage = vi.fn().mockResolvedValue({});
vi.mock("../utils/api.js", () => ({
  default: { post: (...a) => apiPost(...a), get: (...a) => apiGet(...a), patch: (...a) => apiPatch(...a) },
  markTicketMessage: (...a) => markTicketMessage(...a),
  logTicketMessage: vi.fn().mockResolvedValue({}),
}));
const logServerEvent = vi.fn().mockResolvedValue(undefined);
const isEventCategoryEnabled = vi.fn().mockResolvedValue(true);
vi.mock("../utils/serverEventLog.js", () => ({
  logServerEvent: (...a) => logServerEvent(...a),
  isEventCategoryEnabled: (...a) => isEventCategoryEnabled(...a),
  fetchAuditActor: vi.fn().mockResolvedValue(null),
  AuditLogEvent: { MessageDelete: 72 },
}));

const mg = await import("../utils/minigames.js");
const game = await import("../utils/game.js");
const { ticketChannelCache } = await import("../utils/ticketCaches.js");
const { CMD_DESC_L10N } = await import("../utils/commandLocalizations.js");
const { COMMAND_CATALOG } = await import("../utils/commandsCatalog.js");
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "..");
const read = (p) => readFileSync(join(SRC, p), "utf8");

const SID = "222222222222222222";
const UID = "333333333333333333";
const BOT = "111111111111111111";
const WL = "444444444444444444";
const CH = "500000000000000002";
const settings = (o = {}) => ({ enabled: true, isPremium: false, countingChannelId: CH, ...o });

/** Съобщение, което брои колко пъти е прочетен текстът му. */
function msg(content, { channelId = CH, mentioned = [], me = BOT } = {}) {
  const m = {
    id: `m-${Math.random()}`, guildId: SID, channelId,
    author: { id: UID, bot: false },
    client: { user: { id: me } },
    mentions: { users: new Map(mentioned.map((id) => [id, { id }])) },
    react: vi.fn().mockResolvedValue(true),
    channel: { id: channelId, send: vi.fn().mockResolvedValue({}) },
    reads: 0,
  };
  Object.defineProperty(m, "content", { get() { m.reads++; return content; } });
  return m;
}
const countingCalls = () => apiPost.mock.calls.filter((c) => /\/bot\/game\/counting/.test(c[0]));

beforeEach(() => {
  vi.clearAllMocks();
  game.__test.settingsCache.clear();
  ticketChannelCache.clear();
  isEventCategoryEnabled.mockResolvedValue(true);
  markTicketMessage.mockResolvedValue({});
});

// ─── Р1 — броене без четене на съдържание ──────────────────────────────────────
describe("Р1 — броенето чете текста само при споменаване на бота", () => {
  it("Р1.3: голо „12“ без споменаване — нула заявки, текстът НЕ се чете", async () => {
    const m = msg("12");
    expect(await mg.onCounting(m, settings())).toBeNull();
    expect(m.reads, "без споменаване текстът не се докосва").toBe(0);
    expect(countingCalls()).toHaveLength(0);
    expect(m.react).not.toHaveBeenCalled();
  });

  it("Р1.2: „<@BOT> 12“ и „<@!BOT> 7“ и „12 <@BOT>“ се броят", async () => {
    apiPost.mockResolvedValue({ data: { ok: true, number: 1, record: false, milestone: false, xp: 0 } });
    await mg.onCounting(msg(`<@${BOT}> 12`, { mentioned: [BOT] }), settings());
    await mg.onCounting(msg(`<@!${BOT}> 7`, { mentioned: [BOT] }), settings());
    await mg.onCounting(msg(`12 <@${BOT}>`, { mentioned: [BOT] }), settings());
    expect(countingCalls().map((c) => c[1])).toEqual([
      { serverId: SID, userId: UID, number: 12 },
      { serverId: SID, userId: UID, number: 7 },
      { serverId: SID, userId: UID, number: 12 },
    ]);
  });

  it("Р1.2: white-label — брои само споменаване на СОБСТВЕНИЯ клиент", async () => {
    const m = msg(`<@${BOT}> 5`, { mentioned: [BOT], me: WL });
    expect(await mg.onCounting(m, settings())).toBeNull();
    expect(m.reads).toBe(0);
    apiPost.mockResolvedValue({ data: { ok: true, number: 5, record: false, milestone: false, xp: 0 } });
    await mg.onCounting(msg(`<@${WL}> 5`, { mentioned: [WL], me: WL }), settings());
    expect(countingCalls()).toHaveLength(1);
  });

  it("Р1.2: споменаване + текст, който не е само число → не се брои", async () => {
    expect(await mg.onCounting(msg(`<@${BOT}> hello`, { mentioned: [BOT] }), settings())).toBeNull();
    expect(await mg.onCounting(msg(`<@${BOT}> <@${UID}> 5`, { mentioned: [BOT, UID] }), settings())).toBeNull();
    expect(countingCalls()).toHaveLength(0);
  });

  it("Р1.2: извън обявения канал дори споменаването не чете текста", async () => {
    const m = msg(`<@${BOT}> 5`, { channelId: "999", mentioned: [BOT] });
    expect(await mg.onCounting(m, settings())).toBeNull();
    expect(m.reads).toBe(0);
  });

  it("Р1.2: parseMentionCount маха само споменаването на бота", () => {
    expect(mg.parseMentionCount(`<@${BOT}> 12`, BOT)).toBe(12);
    expect(mg.parseMentionCount(`<@!${BOT}>   3 `, BOT)).toBe(3);
    expect(mg.parseMentionCount(`<@${UID}> 3`, BOT)).toBeNull();
    expect(mg.parseMentionCount(`<@${BOT}> 0`, BOT)).toBeNull();
    expect(mg.parseMentionCount(`<@${BOT}> 1234567890`, BOT)).toBeNull();
  });

  it("Р1.4: споменаванията и /count минават през ЕДНА опашка по сървър", async () => {
    const order = [];
    let release;
    apiPost
      .mockImplementationOnce(async (_u, b) => { order.push(`start ${b.number}`); await new Promise((r) => { release = r; }); order.push(`end ${b.number}`); return { data: { ok: true, number: 5 } }; })
      .mockImplementationOnce(async (_u, b) => { order.push(`start ${b.number}`); return { data: { ok: true, number: 6 } }; });
    const a = mg.onCounting(msg(`<@${BOT}> 5`, { mentioned: [BOT] }), settings());
    const b = mg.countFromCommand(SID, UID, 6);
    await vi.waitFor(() => expect(order).toContain("start 5"));
    await new Promise((r) => setTimeout(r, 100));
    expect(order).toEqual(["start 5"]);
    release();
    await Promise.all([a, b]);
    expect(order).toEqual(["start 5", "end 5", "start 6"]);
  });
});

describe("Р1.1 — /count number:<1–999 999 999>", () => {
  const countCmd = async () => (await import("../commands/count.js")).default;
  const mkI = (o = {}) => ({
    guildId: SID, channelId: CH, locale: "en", user: { id: UID, username: "u" },
    client: { user: { id: BOT } },
    options: { getInteger: () => 12 },
    deferReply: vi.fn().mockResolvedValue(), editReply: vi.fn().mockResolvedValue(),
    deleteReply: vi.fn().mockResolvedValue(), followUp: vi.fn().mockResolvedValue(), reply: vi.fn().mockResolvedValue(),
    ...o,
  });

  it("дефиниция: име, задължително цяло число 1–999 999 999, без ЛС, локализирано описание", async () => {
    const json = (await countCmd()).data.toJSON();
    expect(json.name).toBe("count");
    expect(json.dm_permission).toBe(false);
    const opt = json.options.find((o) => o.name === "number");
    expect(opt).toMatchObject({ type: 4, required: true, min_value: 1, max_value: 999_999_999 });
    expect(Object.keys(CMD_DESC_L10N.count).sort()).toEqual(["bg", "de", "es-ES", "fr", "it", "nl", "pl"]);
  });

  it("извън обявения канал: лична бележка с причината, нула заявки за броене", async () => {
    apiGet.mockResolvedValueOnce({ data: settings() });
    const i = mkI({ channelId: "999" });
    await (await countCmd()).execute(i);
    expect(countingCalls()).toHaveLength(0);
    expect(i.deleteReply).toHaveBeenCalled();
    const note = i.followUp.mock.calls[0][0];
    expect(note.flags).toBeTruthy();
    expect(note.content).toContain(`<#${CH}>`);
  });

  it("изключена игра или без канал за броене → лична бележка, нула заявки", async () => {
    apiGet.mockResolvedValueOnce({ data: settings({ countingChannelId: null }) });
    const i = mkI();
    await (await countCmd()).execute(i);
    expect(countingCalls()).toHaveLength(0);
    expect(i.followUp.mock.calls[0][0].flags).toBeTruthy();
  });

  it("в обявения канал: {serverId, userId, number} към бекенда (Р1.5) и публичен отговор", async () => {
    apiGet.mockResolvedValueOnce({ data: settings() });
    apiPost.mockResolvedValueOnce({ data: { ok: true, number: 12, record: true, milestone: false, xp: 0 } });
    const i = mkI();
    await (await countCmd()).execute(i);
    expect(countingCalls()[0][1]).toEqual({ serverId: SID, userId: UID, number: 12 });
    expect(i.deferReply).toHaveBeenCalled();
    expect(i.deferReply.mock.calls[0][0]?.flags).toBeFalsy();
    const out = i.editReply.mock.calls.at(-1)[0];
    expect(JSON.stringify(out)).toContain("12");
  });

  it("грешно число → публично обяснение с очакваното и рекорда", async () => {
    apiGet.mockResolvedValueOnce({ data: settings() });
    apiPost.mockRejectedValueOnce({ response: { data: { error: "WRONG_NUMBER", reached: 11, expected: 12, high: 40 } } });
    const i = mkI({ options: { getInteger: () => 13 } });
    await (await countCmd()).execute(i);
    const text = JSON.stringify(i.editReply.mock.calls.at(-1)[0]);
    expect(text).toContain("12");
    expect(text).toContain("40");
  });

  it("каталогът (трите копия) обявява /count под Game", () => {
    const cat = COMMAND_CATALOG.find((c) => c.category === "Game");
    expect(cat.commands.map((c) => c.name)).toContain("/count");
    const botCopy = read("utils/commandsCatalog.js");
    expect(readFileSync(join(SRC, "../../frontend/src/data/commandsCatalog.js"), "utf8")).toBe(botCopy);
    for (const lang of ["bg", "de", "es", "fr", "it", "nl", "pl"]) {
      expect(read(`utils/commandsCatalogL10n/${lang}.js`), lang).toContain("\"/count\"");
    }
  });
});

describe("Р1 — messageCreate", () => {
  it("голо число в канала за броене не стига до бекенда, споменаване — да (веднъж за два клиента)", async () => {
    vi.resetModules();
    const post = vi.fn().mockResolvedValue({ data: { ok: true, number: 5, high: 5, record: false, milestone: false, xp: 0 } });
    vi.doMock("../utils/api.js", () => ({ default: { post, get: vi.fn().mockResolvedValue({ data: null }), patch: vi.fn() }, logTicketMessage: vi.fn() }));
    vi.doMock("../utils/game.js", async (orig) => ({
      ...(await orig()),
      getGameSettings: vi.fn().mockResolvedValue(settings()),
      onMessageForXp: vi.fn().mockResolvedValue(undefined),
    }));
    vi.doMock("../utils/bait.js", () => ({ onBaitMessage: vi.fn().mockResolvedValue(false) }));
    const mc = (await import("../events/messageCreate.js")).default;
    const bare = msg("5");
    bare.channel.messages = { fetch: vi.fn() };
    await mc.execute(bare);
    await new Promise((r) => setTimeout(r, 30));
    expect(post.mock.calls.filter((c) => /counting/.test(c[0]))).toHaveLength(0);

    const mentioned = msg(`<@${BOT}> 5`, { mentioned: [BOT] });
    mentioned.channel.messages = { fetch: vi.fn() };
    await mc.execute(mentioned);
    await mc.execute(mentioned);
    await new Promise((r) => setTimeout(r, 30));
    expect(post.mock.calls.filter((c) => /counting/.test(c[0]))).toHaveLength(1);
    // Връщаме общия макет на api.js (doUnmock би махнал и горния vi.mock —
    // следващите тестове щяха да внесат истинския api.js).
    vi.doMock("../utils/api.js", () => ({
      default: { post: (...a) => apiPost(...a), get: (...a) => apiGet(...a), patch: (...a) => apiPatch(...a) },
      markTicketMessage: (...a) => markTicketMessage(...a),
      logTicketMessage: vi.fn().mockResolvedValue({}),
    }));
    vi.doUnmock("../utils/game.js");
    vi.doUnmock("../utils/bait.js");
    vi.resetModules();
  });

  // RB1 (финално ревю, Разбивача): главният и white-label ботът в един сървър получават
  // едно и също съобщение (различни обекти, едно id). Ключът срещу двойно броене се
  // заявяваше ПРЕДИ проверката „споменат ли съм“ — първият (неспоменат) клиент го
  // взимаше и споменатият вече не броеше. Сега ключът го взима само клиентът, който брои.
  it.each([
    ["главният първи, споменат е white-label", [BOT, WL], [WL]],
    ["white-label първи, споменат е главният", [WL, BOT], [BOT]],
    ["и двата споменати (Изпитателят: тук пази firstSeen)", [BOT, WL], [BOT, WL]],
  ])("RB1: %s → броенето стига до бекенда веднъж", async (_label, order, mentioned) => {
    vi.resetModules();
    const post = vi.fn().mockResolvedValue({ data: { ok: true, number: 5, high: 5, record: false, milestone: false, xp: 0 } });
    vi.doMock("../utils/api.js", () => ({ default: { post, get: vi.fn().mockResolvedValue({ data: null }), patch: vi.fn() }, logTicketMessage: vi.fn() }));
    vi.doMock("../utils/game.js", async (orig) => ({
      ...(await orig()),
      getGameSettings: vi.fn().mockResolvedValue(settings()),
      onMessageForXp: vi.fn().mockResolvedValue(undefined),
    }));
    vi.doMock("../utils/bait.js", () => ({ onBaitMessage: vi.fn().mockResolvedValue(false) }));
    try {
      const mc = (await import("../events/messageCreate.js")).default;
      const id = `rb1-${order.join("-")}-${mentioned.length}`;
      const text = mentioned.map((u) => `<@${u}>`).join(" ") + " 5";
      for (const me of order) {
        // Текстът започва със споменаването на клиента, който го чете (parseMentionCount маха само своето).
        const own = mentioned.includes(me) ? `<@${me}> 5` : text;
        const m = msg(own, { mentioned, me });
        m.id = id;
        m.channel.messages = { fetch: vi.fn() };
        await mc.execute(m);
      }
      const counted = () => post.mock.calls.filter((c) => /counting/.test(c[0]));
      await vi.waitFor(() => expect(counted()).toHaveLength(1)); // без фиксирано чакане за положителния случай
      await new Promise((r) => setTimeout(r, 20)); // и нищо повече след това
      expect(counted()).toHaveLength(1);
    } finally {
      vi.doMock("../utils/api.js", () => ({
        default: { post: (...a) => apiPost(...a), get: (...a) => apiGet(...a), patch: (...a) => apiPatch(...a) },
        markTicketMessage: (...a) => markTicketMessage(...a),
        logTicketMessage: vi.fn().mockResolvedValue({}),
      }));
      vi.doUnmock("../utils/game.js");
      vi.doUnmock("../utils/bait.js");
      vi.resetModules();
    }
  });
});

// ─── Р1.6 — текстът на съобщение се чете само в изброени файлове ───────────────
function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === "__tests__" || name === "node_modules") continue;
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (p.endsWith(".js")) out.push(p);
  }
  return out;
}
const CONTENT_READ = /\b(?:message|newMessage|oldMessage|msg|target)\??\.content\b/g;
/** Файл → защо там текстът е позволен. Нов файл, който чете текст → червено, докато не влезе тук с причина. */
const CONTENT_ALLOWED = {
  "events/messageCreate.js": "транскрипт — само в тикет канал (resolveTicketId преди текста)",
  "events/messageUpdate.js": "редакция в тикет (resolveTicketId) и логът на съобщенията извън тикетите",
  "events/messageDelete.js": "логът на съобщенията извън тикетите",
  "events/interactionCreate.js": "контекстно меню „тикет от съобщение“ — Discord дава текста на целта",
  "utils/minigames.js": "броене — само след споменаване на бота",
  "utils/formSession.js": "формуляр в ЛС — Discord дава текста в ЛС",
};

describe("Р1.6 — текстът на съобщение се чете само в разрешения списък", () => {
  it("нито един друг файл в bot/src не чете message.content", () => {
    const offenders = [];
    for (const f of walk(SRC)) {
      const rel = relative(SRC, f).replaceAll("\\", "/");
      const src = readFileSync(f, "utf8").replace(/^\s*\/\/.*$/gm, "");
      if (CONTENT_READ.test(src) && !CONTENT_ALLOWED[rel]) offenders.push(rel);
      CONTENT_READ.lastIndex = 0;
    }
    expect(offenders).toEqual([]);
  });

  it("countNumberForMe (поведение): без споменаване или в друг канал текстът НЕ се чете; със споменаване — веднъж", async () => {
    const { countNumberForMe } = await import("../utils/minigames.js");
    const s = settings();
    const bare = msg("5");
    expect(countNumberForMe(bare, s)).toBeNull();
    expect(bare.reads).toBe(0);
    const elsewhere = msg(`<@${BOT}> 5`, { channelId: "444444444444444499", mentioned: [BOT] });
    expect(countNumberForMe(elsewhere, s)).toBeNull();
    expect(elsewhere.reads).toBe(0);
    const off = msg(`<@${BOT}> 5`, { mentioned: [BOT] });
    expect(countNumberForMe(off, { ...s, enabled: false })).toBeNull();
    expect(off.reads).toBe(0);
    const ok = msg(`<@${BOT}> 5`, { mentioned: [BOT] });
    expect(countNumberForMe(ok, s)).toBe(5);
    expect(ok.reads).toBe(1);
  });

  it("в onCounting проверката за споменаване стои ПРЕДИ четенето на текста (RB1: през countNumberForMe)", () => {
    const src = read("utils/minigames.js");
    const fnOf = (name) => { const b = src.slice(src.indexOf(`export function ${name}`)); return b.slice(0, b.indexOf("\n}\n")); };
    const on = fnOf("onCounting");
    expect(on).toContain("countNumberForMe(message, settings)");
    expect(on).not.toContain(".content");
    const fn = fnOf("countNumberForMe");
    expect(fn.indexOf("mentionsMe(")).toBeGreaterThan(-1);
    expect(fn.indexOf("mentionsMe(")).toBeLessThan(fn.indexOf(".content"));
  });
});

// ─── Р4 — нула непоискани ЛС ─────────────────────────────────────────────────
const { PermissionsBitField } = await import("discord.js");
describe("Р4.1 — приветствието: бутон в канала вместо ЛС", () => {
  const ALL = new PermissionsBitField([
    PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.EmbedLinks,
  ]);
  function member(send) {
    const guild = {
      id: "g1", name: "T19C", memberCount: 42, members: { me: { id: "bot" } },
      roles: { cache: new Map(), fetch: async () => null },
      iconURL: () => null,
      channels: { async fetch(id) { if (id !== "c1") throw new Error("Unknown Channel"); return { id: "c1", name: "welcome", send, permissionsFor: () => ALL }; } },
    };
    const userSend = vi.fn().mockResolvedValue({});
    const createDM = vi.fn();
    return { id: "u1", guild, roles: { add: async () => {} }, user: { id: "u1", username: "ivan", tag: "ivan", bot: false, displayAvatarURL: () => "x", send: userSend, createDM } };
  }
  const CONFIG = { welcomerEnabled: true, welcomerChannelId: "c1", welcomerMessage: "Hi {user}", welcomerEmbedColor: "#8fe600" };

  it("ЛС-то е включено: приветствието в канала носи бутон welcome_rules:<guild>, ЛС не тръгва", async () => {
    const handler = (await import("../events/guildMemberAdd.js")).default;
    const send = vi.fn().mockResolvedValue({});
    const m = member(send);
    apiGet.mockResolvedValue({ data: { ...CONFIG, welcomerDmEnabled: true, welcomerDmMessage: "Rules for {user}" } });
    await handler.execute(m);
    expect(m.user.send).not.toHaveBeenCalled();
    expect(m.user.createDM).not.toHaveBeenCalled();
    const payload = send.mock.calls[0][0];
    const ids = JSON.stringify(payload.components?.map((r) => (r.toJSON ? r.toJSON() : r)));
    expect(ids).toContain("welcome_rules:g1");
  });

  it("приветствието в канала е изключено → няма бутон и няма ЛС", async () => {
    const handler = (await import("../events/guildMemberAdd.js")).default;
    const send = vi.fn().mockResolvedValue({});
    const m = member(send);
    apiGet.mockResolvedValue({ data: { ...CONFIG, welcomerEnabled: false, welcomerDmEnabled: true, welcomerDmMessage: "Rules" } });
    await handler.execute(m);
    expect(send).not.toHaveBeenCalled();
    expect(m.user.send).not.toHaveBeenCalled();
  });

  it("ЛС-то е изключено → приветствие без бутон", async () => {
    const handler = (await import("../events/guildMemberAdd.js")).default;
    const send = vi.fn().mockResolvedValue({});
    apiGet.mockResolvedValue({ data: { ...CONFIG, welcomerDmEnabled: false, welcomerDmMessage: "Rules" } });
    await handler.execute(member(send));
    expect(send.mock.calls[0][0].components ?? []).toHaveLength(0);
  });
});

describe("Р4.2 — бутонът „Send me the rules“", () => {
  let wr;
  const mkI = (o = {}) => {
    const userSend = vi.fn().mockResolvedValue({});
    return {
      customId: "welcome_rules:g1", guildId: "g1", locale: "en",
      guild: { id: "g1", name: "T19C", memberCount: 42, iconURL: () => null },
      user: { id: "u1", username: "ivan", tag: "ivan", send: userSend },
      member: { id: "u1" },
      reply: vi.fn().mockResolvedValue(), deferReply: vi.fn().mockResolvedValue(), editReply: vi.fn().mockResolvedValue(),
      ...o,
    };
  };
  const answered = (i) => [...i.reply.mock.calls, ...i.editReply.mock.calls].map((c) => c[0]);
  // Лично ли е: или самият отговор носи flags, или е отложен лично (deferReply с flags) и после редактиран.
  const privately = (i) => Boolean(answered(i).at(-1)?.flags || (i.editReply.mock.calls.length && i.deferReply.mock.calls[0]?.[0]?.flags));
  beforeEach(async () => { wr = await import("../utils/welcomeRules.js"); wr.__test.recent.clear(); });

  it("праща текста в ЛС на НАТИСНАЛИЯ и отговаря лично „Sent — check your DMs“", async () => {
    apiGet.mockResolvedValue({ data: { welcomerDmEnabled: true, welcomerDmMessage: "Rules for {user}", welcomerEmbedColor: "#8fe600" } });
    const i = mkI();
    await wr.handleWelcomeRules(i);
    expect(i.user.send).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(i.user.send.mock.calls[0][0])).toContain("Rules for <@u1>");
    const a = answered(i).at(-1);
    expect(a.content).toMatch(/Sent — check your DMs/);
    expect(privately(i)).toBe(true);
  });

  it("дросел: второ натискане до 60 s не праща второ ЛС", async () => {
    apiGet.mockResolvedValue({ data: { welcomerDmEnabled: true, welcomerDmMessage: "Rules" } });
    const i1 = mkI();
    await wr.handleWelcomeRules(i1);
    const i2 = mkI({ user: i1.user });
    await wr.handleWelcomeRules(i2);
    expect(i1.user.send).toHaveBeenCalledTimes(1);
    expect(privately(i2)).toBe(true);
  });

  it("затворени ЛС → „Your DMs are closed for this server“", async () => {
    apiGet.mockResolvedValue({ data: { welcomerDmEnabled: true, welcomerDmMessage: "Rules" } });
    const i = mkI();
    i.user.send.mockRejectedValueOnce(Object.assign(new Error("Cannot send messages to this user"), { code: 50007 }));
    await wr.handleWelcomeRules(i);
    expect(answered(i).at(-1).content).toMatch(/Your DMs are closed for this server/);
  });

  it("3.18.2: няма общ сървър (Discord 50278) → също „DMs are closed“, не общата грешка", async () => {
    apiGet.mockResolvedValue({ data: { welcomerDmEnabled: true, welcomerDmMessage: "Rules" } });
    const i = mkI();
    i.user.send.mockRejectedValueOnce(Object.assign(new Error("Cannot send messages to this user"), { code: 50278 }));
    await wr.handleWelcomeRules(i);
    expect(answered(i).at(-1).content).toMatch(/Your DMs are closed for this server/);
  });

  it("бутон от друг сървър или изключено ЛС → нищо не се праща", async () => {
    apiGet.mockResolvedValue({ data: { welcomerDmEnabled: true, welcomerDmMessage: "Rules" } });
    const foreign = mkI({ customId: "welcome_rules:g2" });
    await wr.handleWelcomeRules(foreign);
    expect(foreign.user.send).not.toHaveBeenCalled();
    apiGet.mockResolvedValue({ data: { welcomerDmEnabled: false, welcomerDmMessage: "Rules" } });
    const off = mkI();
    await wr.handleWelcomeRules(off);
    expect(off.user.send).not.toHaveBeenCalled();
    expect(privately(off)).toBe(true);
  });

  it("interactionCreate насочва welcome_rules: към обработчика", () => {
    const src = read("events/interactionCreate.js");
    expect(src).toMatch(/customId\.startsWith\("welcome_rules:"\)/);
    expect(src).toContain("handleWelcomeRules");
  });
});

// Р4.4 — всяко лично съобщение е в списък с причина. Ново ЛС без запис → червено.
// DC1 (финално ревю, Дискорджията): `user?.send(` и `owner.send?.(` минаваха покрай двата
// регекса — изходният код се нормализира преди броенето (`?.` → `.`, `.send?.(` → `.send(`).
const normalizeSends = (src) => src
  .replace(/^\s*\/\/.*$/gm, "")
  .replace(/\s*\n\s*\./g, ".")
  .replace(/\.send\?\.\(/g, ".send(")
  .replace(/\?\.(?=[\w$])/g, ".");
// `dmFor(serverId, userId, …)` е ЛС през бранд бота (services/guildScope.js) — брои се при викащия.
const DM_CALL = /\b(?:[\w]+\.)*(?:user|users|owner|creator|assignee)\.send\(|createDM\(|(?<!function )\bdmFor\(/g;
const DM_ALLOWED = {
  "utils/welcomeRules.js": { n: 1, why: "членът натисна „Send me the rules“" },
  "utils/bait.js": { n: 1, why: "изборно от оператора, изключено по подразбиране (v64); предупреждава преди действието в капана" },
  "events/interactionCreate.js": { n: 2, why: "изборно ЛС на панела при отваряне на тикет (членът натисна бутона или екипът го отвори от негово име) и при успешна проверка (членът натисна бутона)" },
  "utils/ticketLifecycle.js": { n: 2, why: "изборни ЛС на панела при затваряне и за оценка — към човека, за когото е тикетът (сам го е отворил или екипът от негово име)" },
  "utils/formSession.js": { n: 2, why: "формуляр в ЛС — членът натисна бутона" },
  "index.js": { n: 3, why: "назначен тикет към екипа; решение по кандидатура към кандидата; служебни известия на бекенда към собственика/екипа" },
  "services/guildScope.js": { n: 1, why: "dmFor — общият път за горните две на index.js; само с получател от маршрута" },
  "events/guildCreate.js": { n: 1, why: "резервен път към собственика, който току-що добави бота (няма канал за писане)" },
};

describe("Р4.4 — всяко лично съобщение е в разрешения списък с причина", () => {
  it("guildMemberAdd не праща ЛС, а броят ЛС пътища по файл е точно изброеният", () => {
    const found = {};
    for (const f of walk(SRC)) {
      const rel = relative(SRC, f).replaceAll("\\", "/");
      const src = normalizeSends(readFileSync(f, "utf8"));
      const n = (src.match(DM_CALL) || []).length;
      if (n) found[rel] = n;
    }
    expect(found["events/guildMemberAdd.js"], "приветствието не праща ЛС").toBeUndefined();
    expect(found).toEqual(Object.fromEntries(Object.entries(DM_ALLOWED).map(([k, v]) => [k, v.n])));
  });

  // KD4 (финално ревю, Дискорджията): DM_CALL хваща само изброени имена — ново
  // `member.send(` или `message.author.send(` минаваше зелено. Тук всяко `.send(` е или
  // към известен канал, или към получател, когото DM_CALL брои. Нов получател → червено.
  // Групата 1 е точката пред получателя: `x.dmChannel.send(` е ЛС покрай createDM (DC1);
  // локалната променлива `dmChannel` във formSession идва от createDM, което е броено горе.
  const SEND_CALL = /(\.?)([\w$\])]+)\.send\(/g;
  const CHANNEL_RECEIVERS = new Set(["channel", "ch", "tch", "logCh", "logChannel", "reviewChannel", "thread", "dmChannel" /* formSession: каналът от createDM, броен горе */]);
  const DM_RECEIVERS = new Set(["user", "users", "owner", "creator", "assignee"]);
  const PROPERTY_DM_CHANNELS = new Set(["dmChannel"]);
  const unknownSends = (src, rel) => [...normalizeSends(src).matchAll(SEND_CALL)]
    .filter(([, dot, r]) => (dot && PROPERTY_DM_CHANNELS.has(r)) || (!CHANNEL_RECEIVERS.has(r) && !DM_RECEIVERS.has(r)))
    .map(([, , r]) => `${rel}: ${r}.send(`);

  it("KD4: всяко .send( е към канал или към получател от списъка с ЛС", () => {
    const unknown = [];
    for (const f of walk(SRC)) {
      const rel = relative(SRC, f).replaceAll("\\", "/");
      unknown.push(...unknownSends(readFileSync(f, "utf8"), rel));
    }
    expect(unknown).toEqual([]);
  });

  it("KD4: гейтът хваща member/author/target и (await …).send(", () => {
    const sample = "await member.send(x); message.author.send(y); target?.send(z); (await client.users.fetch(id)).send(w);";
    expect(unknownSends(sample, "s")).toEqual(["s: member.send(", "s: author.send(", "s: target.send(", "s: id)).send("]);
  });

  it("DC1: `user?.send(` и `owner.send?.(` се броят като ЛС; `x.dmChannel.send(` е непознат получател", () => {
    const sample = "await interaction.user?.send(a); owner.send?.(b); creator?.send(c); const dmChannel = x; dmChannel.send(d);";
    expect((normalizeSends(sample).match(DM_CALL) || []).length).toBe(3);
    expect(unknownSends(sample, "s")).toEqual([]);
    expect(unknownSends("await user.dmChannel.send(x); member?.send(y);", "s")).toEqual(["s: dmChannel.send(", "s: member.send("]);
  });
});

// ─── Р6 — логът на съобщенията не копира тикетите ─────────────────────────────
describe("Р6 — категорията „messages“ прескача тикет каналите", () => {
  const TICKET_CH = "700000000000000001";
  const PLAIN_CH = "700000000000000002";
  const BROKEN_CH = "700000000000000003";
  const CLOSED_CH = "700000000000000004";
  const ch = (url) => url.split("?")[0].split("/").pop();
  beforeEach(() => {
    apiGet.mockImplementation(async (url) => {
      if (ch(url) === TICKET_CH) return { data: { id: "t1" } };
      if (ch(url) === CLOSED_CH) return { data: { id: "t9", closed: true } };
      if (ch(url) === PLAIN_CH) throw { response: { status: 404 } };
      if (ch(url) === BROKEN_CH) throw { response: { status: 500 } };
      return { data: null };
    });
  });
  const author = { id: UID, username: "ivan", discriminator: "0", bot: false };
  const guild = { id: SID };
  const delMsg = (channelId) => ({ id: "d1", guild, guildId: SID, channelId, author, partial: false, content: "secret", attachments: new Map(), client: {} });

  it("изтриване: тикет → без лог; обикновен канал → лог; „не знам“ → без лог (fail closed)", async () => {
    const del = (await import("../events/messageDelete.js")).default;
    await del.execute(delMsg(TICKET_CH));
    expect(logServerEvent).not.toHaveBeenCalled();
    await del.execute(delMsg(BROKEN_CH));
    expect(logServerEvent).not.toHaveBeenCalled();
    await del.execute(delMsg(PLAIN_CH));
    expect(logServerEvent).toHaveBeenCalledTimes(1);
  });

  it("редакция: тикет → без лог; обикновен канал → лог", async () => {
    const upd = (await import("../events/messageUpdate.js")).default;
    const mk = (channelId) => ({ id: "e1", guild, guildId: SID, channelId, author, partial: false, content: "new", url: "u", client: {} });
    await upd.execute({ partial: false, content: "old" }, mk(TICKET_CH));
    expect(logServerEvent).not.toHaveBeenCalled();
    await upd.execute({ partial: false, content: "old" }, mk(PLAIN_CH));
    expect(logServerEvent).toHaveBeenCalledTimes(1);
  });

  it("масово изтриване: тикет → без лог; обикновен канал → лог", async () => {
    const bulk = (await import("../events/messageDeleteBulk.js")).default;
    const messages = new Map([["a", { author }], ["b", { author }]]);
    const chan = (id) => ({ id, guild: { id: SID, fetchAuditLogs: vi.fn().mockRejectedValue(new Error("no")) }, client: {} });
    await bulk.execute(messages, chan(TICKET_CH));
    expect(logServerEvent).not.toHaveBeenCalled();
    await bulk.execute(messages, chan(PLAIN_CH));
    expect(logServerEvent).toHaveBeenCalledTimes(1);
  });

  it("ревю на Дискорджията: затворен тикет канал — без лог и без текст към бекенда", async () => {
    const { ticketChannelState, resolveTicketId } = await import("../utils/ticketChannel.js");
    expect(await ticketChannelState(CLOSED_CH)).toBe("closed");
    expect(await resolveTicketId(CLOSED_CH)).toBeNull(); // messageCreate не записва в затворен тикет
    expect(apiGet.mock.calls.some(([u]) => u.includes(`/by-channel/${CLOSED_CH}?includeClosed=1`))).toBe(true);
    const del = (await import("../events/messageDelete.js")).default;
    const upd = (await import("../events/messageUpdate.js")).default;
    await del.execute(delMsg(CLOSED_CH));
    await upd.execute({ partial: false, content: "old" }, { id: "e9", guild, guildId: SID, channelId: CLOSED_CH, author, partial: false, content: "new", url: "u", client: {} });
    await new Promise((r) => setTimeout(r, 10));
    expect(logServerEvent).not.toHaveBeenCalled();
    expect(markTicketMessage).not.toHaveBeenCalled();
  });

  it("Р6.2: определението „тикет ли е“ е едно — utils/ticketChannel.js и в трите", () => {
    for (const f of ["events/messageDelete.js", "events/messageUpdate.js", "events/messageDeleteBulk.js"]) {
      expect(read(f), f).toContain("../utils/ticketChannel.js");
    }
  });

  // Р8.1 — изтриване извън тикет не тръгва към бекенда като тикет съобщение.
  it("Р8.1: markTicketMessage само за тикет канал", async () => {
    const del = (await import("../events/messageDelete.js")).default;
    await del.execute(delMsg(PLAIN_CH));
    await new Promise((r) => setTimeout(r, 10));
    expect(markTicketMessage).not.toHaveBeenCalled();
    await del.execute(delMsg(TICKET_CH));
    await vi.waitFor(() => expect(markTicketMessage).toHaveBeenCalledWith("d1", "delete"));
  });
});

// ─── Р2.1 — /privacy delete: втори бутон за текста на собствените съобщения ────
describe("Р2.1 — /privacy delete с „Also erase the text of my ticket messages“", () => {
  // Различен потребител за всеки тест: /privacy delete има охлаждане 10 min по потребител.
  function fakeInteraction(pickLabel, userId = "123456789012345678") {
    const i = {
      id: "int1", guildId: "g1", user: { id: userId },
      options: { getSubcommand: () => "delete" },
      deferReply: vi.fn(async () => {}),
      editReply: vi.fn(async () => ({
        awaitMessageComponent: vi.fn(async ({ filter }) => {
          const rows = i.editReply.mock.calls[0][0].components.map((r) => (r.toJSON ? r.toJSON() : r));
          const btn = rows.flatMap((r) => r.components).find((b) => b.label === pickLabel);
          const click = { user: i.user, customId: btn.custom_id, update: vi.fn(async (b) => b), deferUpdate: vi.fn(async () => {}) };
          if (!filter(click)) throw new Error("filtered");
          return click;
        }),
      })),
    };
    return i;
  }

  it("потвърждението има три бутона: identity, full и отказ", async () => {
    const privacy = (await import("../commands/privacy.js")).default;
    apiPost.mockResolvedValue({ data: { ok: true, scope: "identity", counts: {}, registered: true } });
    const i = fakeInteraction("Yes, delete my data");
    await privacy.execute(i);
    const labels = i.editReply.mock.calls[0][0].components.flatMap((r) => (r.toJSON ? r.toJSON() : r).components).map((b) => b.label);
    expect(labels).toEqual(["Yes, delete my data", "Also erase the text of my ticket messages", "Cancel"]);
    expect(apiPost).toHaveBeenCalledWith("/bot/dsr/erase", { userId: i.user.id, guildId: "g1", scope: "identity" });
  });

  it("вторият бутон пуска scope: full само за натисналия", async () => {
    const privacy = (await import("../commands/privacy.js")).default;
    apiPost.mockResolvedValue({ data: { ok: true, scope: "full", counts: { messageContent: 4 }, registered: true } });
    const i = fakeInteraction("Also erase the text of my ticket messages", "123456789012345679");
    await privacy.execute(i);
    expect(apiPost).toHaveBeenCalledWith("/bot/dsr/erase", { userId: i.user.id, guildId: "g1", scope: "full" });
    expect(JSON.stringify(i.editReply.mock.calls.at(-1)[0])).toMatch(/message text: 4/);
  });

  it("текстът вече не праща към имейл за пълно изтриване", () => {
    expect(read("commands/privacy.js")).not.toMatch(/to have it erased too, email/);
  });
});

// ─── Р7.2 — Add Reactions в препоръчителните права ───────────────────────────
describe("Р7.2 — препоръчителните права включват Add Reactions (1<<6)", () => {
  it("числото е 2252195219238096 навсякъде, старото го няма", async () => {
    const { PermissionFlagsBits } = await import("discord.js");
    const permCheck = await import("../utils/permissionCheck.js");
    expect(BigInt(permCheck.INVITE_PERMISSIONS_INT) & PermissionFlagsBits.AddReactions).toBe(PermissionFlagsBits.AddReactions);
    expect(permCheck.INVITE_PERMISSIONS_INT).toBe(2252195219238096);
    expect(2252195219238096 - 2252195219238032).toBe(64);
    for (const f of ["../../frontend/src/lib/invite.js", "../../README.md", "../../docs/DISCORD_VERIFICATION.md"]) {
      const src = readFileSync(join(SRC, f), "utf8");
      expect(src, f).toContain("2252195219238096");
      expect(src, f).not.toContain("2252195219238032");
    }
  });
});
