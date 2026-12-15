// bot/src/__tests__/applicationReviewMessage.test.js
// Съобщението за преглед на кандидатура като в Appy — цвят по решение, история, статистика,
// бутони и напомняне (docs/APPLICATION_REVIEW_SPEC.md, А1–А6, А11).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

process.env.API_SECRET = "test-secret";
process.env.DASHBOARD_URL = "https://dash.example";
const get = vi.fn(), post = vi.fn(), patch = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: (...a) => patch(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { t } = await import("../i18n/index.js");
const { buildReviewEmbed } = await import("../utils/embed.js");
const { decidedReviewMessage, historyEmbed, reminderMessage, formatDuration, markReviewMessageDecided, createReminderLedger } = await import("../utils/applicationReview.js");
const { SUCCESS, DANGER, WARNING } = await import("../utils/colors.js");
const handler = (await import("../events/interactionCreate.js")).default;
const { handleApplicationReviewed } = await import("../internal/applicationHandler.js");

const GUILD = "111111111111111111", USER = "222222222222222222", MGR = "333333333333333333", ROLE = "444444444444444444";
beforeEach(() => { vi.clearAllMocks(); });

const user = { id: USER, username: "vonkata6", createdTimestamp: Date.UTC(2020, 0, 1), displayAvatarURL: () => null, avatarURL: () => null };
const app = { id: "app1", answers: { q1: "Окей съм" } };
const questions = [{ id: "q1", label: "Как си" }];
const built = (opts = {}) => buildReviewEmbed(app, "Whitelist", user, questions, {
  guildId: GUILD, member: { joinedTimestamp: Date.UTC(2026, 7, 1) }, startedAt: 1_000_000, submittedAt: 1_000_000 + 1548_000, ...opts,
});
const json = (x) => (typeof x?.toJSON === "function" ? x.toJSON() : x);

describe("А3 — бутоните като в Appy", () => {
  it("ред 1: Approve, Deny, с причина ×2; ред 2: History, Open a ticket, линк към таблото", () => {
    const { components } = built();
    const rows = components.map((r) => json(r).components);
    expect(rows[0].map((c) => c.custom_id)).toEqual(["app_review:app1:quick_approve", "app_review:app1:quick_deny", "app_review:app1:approve", "app_review:app1:deny"]);
    expect(rows[1].slice(0, 2).map((c) => c.custom_id)).toEqual(["app_review:app1:history", "app_review:app1:discuss"]);
    expect(rows[1][2]).toMatchObject({ style: 5, url: `https://dash.example/dashboard/${GUILD}/applications` });
    expect(rows[0].map((c) => c.label)).toEqual(["Approve", "Deny", "Approve with reason", "Deny with reason"]);
  });
  it("без guildId (стар викащ) → без линк, бутоните пак работят", () => {
    const rows = built({ guildId: undefined }).components.map((r) => json(r).components);
    expect(rows[1].every((c) => c.style !== 5)).toBe(true);
  });
});

describe("А5 — „Submission stats“", () => {
  it("User ID, Username, в сървъра от, акаунт от, време за попълване, подадена", () => {
    const e = json(built().embeds[0]);
    const stats = e.fields.find((f) => f.name === "Submission stats");
    expect(stats.value).toContain(USER);
    expect(stats.value).toContain("vonkata6");
    expect(stats.value).toContain(`<t:${Math.floor(Date.UTC(2026, 7, 1) / 1000)}:R>`);
    expect(stats.value).toContain(`<t:${Math.floor(Date.UTC(2020, 0, 1) / 1000)}:R>`);
    expect(stats.value).toContain("25m 48s");
    expect(e.color).toBe(WARNING);
  });
  it("без начало на сесията (модал) → без ред за времето; без член → без „в сървъра от“", () => {
    const stats = json(built({ startedAt: undefined, member: null }).embeds[0]).fields.find((f) => f.name === "Submission stats");
    expect(stats.value).not.toMatch(/Duration/);
    expect(stats.value).not.toMatch(/Joined server/);
  });
  it("50 въпроса → пак ≤25 полета и ≤6000 знака", () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ id: `q${i}`, label: `Въпрос ${i}`.repeat(4) }));
    const answers = Object.fromEntries(many.map((q) => [q.id, "x".repeat(400)]));
    const e = json(buildReviewEmbed({ id: "a", answers }, "F", user, many, { guildId: GUILD, startedAt: 1, submittedAt: 2 }).embeds[0]);
    expect(e.fields.length).toBeLessThanOrEqual(25);
    const n = (e.title?.length || 0) + (e.author?.name?.length || 0) + (e.footer?.text?.length || 0)
      + e.fields.reduce((s, f) => s + f.name.length + f.value.length, 0);
    expect(n).toBeLessThanOrEqual(6000);
  });
  it("formatDuration", () => {
    expect(formatDuration(1548_000)).toBe("25m 48s");
    expect(formatDuration(42_000)).toBe("42s");
    expect(formatDuration(2 * 3600_000 + 60_000)).toBe("2h 1m");
  });
});

// Съобщение „от Discord“: компоненти и embed-и с toJSON, като истинските.
const discordMessage = () => {
  const { embeds, components } = built();
  return {
    embeds: embeds.map((e) => ({ toJSON: () => json(e) })),
    components: components.map((r) => ({ toJSON: () => json(r) })),
    edit: vi.fn(async () => {}), reply: vi.fn(async () => {}),
  };
};

describe("А1/А2 — решението оцветява и изключва", () => {
  it("одобрена → зелено; история и линк остават активни, останалото — изключено", () => {
    const out = decidedReviewMessage(discordMessage(), "approve");
    expect(out.embeds[0].color).toBe(SUCCESS);
    expect(out.embeds[0].fields.find((f) => f.name === "Как си")).toBeTruthy();
    const all = out.components.flatMap((r) => r.components);
    for (const c of all) {
      const keep = c.style === 5 || c.custom_id?.endsWith(":history");
      expect(Boolean(c.disabled), c.custom_id || c.url).toBe(!keep);
    }
  });
  it("отказана → червено", () => {
    expect(decidedReviewMessage(discordMessage(), "deny").embeds[0].color).toBe(DANGER);
  });
  it("таблото (APPLICATION_REVIEWED) също оцветява съобщението", async () => {
    const msg = discordMessage();
    const client = { channels: { cache: new Map([["rc", { messages: { fetch: vi.fn(async () => msg) } }]]), fetch: vi.fn() } };
    await handleApplicationReviewed(client, { serverId: GUILD, applicationId: "app1", action: "deny", reviewMessageId: "m1", reviewChannelId: "rc", reviewerTag: "mod" });
    expect(msg.edit).toHaveBeenCalledWith(expect.objectContaining({ embeds: [expect.objectContaining({ color: DANGER })] }));
  });
});

const member = (roleIds = [], perms = []) => ({
  roles: { cache: new Map(roleIds.map((r) => [r, { id: r }])) }, permissions: { has: (p) => perms.includes(p) },
});
const button = (customId, m, message = discordMessage()) => ({
  customId, guildId: GUILD, channelId: "rc", locale: "en", id: `i${Math.random()}`,
  user: { id: "555555555555555555", username: "mod", tag: "mod" }, member: m, message,
  guild: { id: GUILD, roles: { cache: new Map() } }, client: {},
  isChatInputCommand: () => false, isContextMenuCommand: () => false, isAutocomplete: () => false,
  isButton: () => true, isStringSelectMenu: () => false, isRoleSelectMenu: () => false, isChannelSelectMenu: () => false,
  isModalSubmit: () => false, isMessageComponent: () => true, deferred: false, replied: false,
  reply: vi.fn(async () => {}), deferReply: vi.fn(async function () { this.deferred = true; }), editReply: vi.fn(async () => {}),
  showModal: vi.fn(async () => {}), update: vi.fn(async () => {}),
});

describe("А4 — „Approve“/„Deny“ решават с един клик", () => {
  it("ревюър → решение без модал и без причина; съобщението става зелено", async () => {
    post.mockResolvedValue({ data: { ok: true } });
    const i = button("app_review:app1:quick_approve", member([], ["ManageGuild"]));
    await handler.execute(i);
    expect(i.showModal).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledWith("/bot/application/app1/review", expect.objectContaining({ action: "approve", note: null, serverId: GUILD }));
    expect(i.message.edit).toHaveBeenCalledWith(expect.objectContaining({ embeds: [expect.objectContaining({ color: SUCCESS })] }));
  });
  it("не-ревюър → отказ, нищо не се записва", async () => {
    get.mockResolvedValue({ data: { managerRoleIds: [MGR] } });
    const i = button("app_review:app1:quick_deny", member());
    await handler.execute(i);
    expect(post).not.toHaveBeenCalled();
    expect(JSON.stringify(i.editReply.mock.calls)).toContain(t("app.review.noPermission", "en").slice(0, 20));
  });
  it("409 (вече решена) → ясно съобщение, съобщението не се пипа", async () => {
    post.mockRejectedValue({ response: { status: 409 } });
    const i = button("app_review:app1:quick_deny", member([], ["ManageGuild"]));
    await handler.execute(i);
    expect(i.message.edit).not.toHaveBeenCalled();
    expect(JSON.stringify(i.editReply.mock.calls)).toContain(t("app.review.alreadyReviewed", "en").slice(0, 20));
  });
  it("„с причина“ пак отваря модала", async () => {
    const i = button("app_review:app1:approve", member([], ["ManageGuild"]));
    await handler.execute(i);
    expect(i.showModal).toHaveBeenCalled();
  });
});

describe("А6 — „History“", () => {
  const history = {
    total: 3, counts: { PENDING: 1, APPROVED: 1, DENIED: 1 },
    items: [
      { id: "app1", status: "PENDING", createdAt: "2026-12-15T20:00:00.000Z", formName: "Whitelist", reviewerId: null, reviewNote: null },
      { id: "a2", status: "APPROVED", createdAt: "2026-12-10T20:00:00.000Z", formName: "Staff", reviewerId: MGR, reviewNote: null },
      { id: "a3", status: "DENIED", createdAt: "2026-11-10T20:00:00.000Z", formName: "Whitelist", reviewerId: MGR, reviewNote: "Не сега" },
    ],
  };
  it("embed: общо и по статус, редове с форма, кога, ревюър и бележка; текущата отбелязана", () => {
    const e = historyEmbed(history, { currentId: "app1", lang: "en", applicantId: USER });
    const text = JSON.stringify(e);
    expect(text).toContain("Whitelist");
    expect(text).toContain("Staff");
    expect(text).toContain(`<t:${Math.floor(Date.parse("2026-11-10T20:00:00.000Z") / 1000)}:R>`);
    expect(text).toContain(`<@${MGR}>`);
    expect(text).toContain("Не сега");
    expect(text).toContain(t("app.history.thisOne", "en"));
  });
  it("преводите съществуват на 8-те езика", () => {
    for (const lang of ["bg", "en", "de", "es", "fr", "it", "nl", "pl"]) {
      for (const k of ["app.history.title", "app.history.summary", "app.history.thisOne", "app.history.more", "app.reminder.text"]) {
        expect(t(k, lang), `${k} ${lang}`).not.toBe(k);
      }
    }
  });
  it("ревюър → ephemeral история от бекенда, по id И сървър", async () => {
    get.mockResolvedValue({ data: history });
    const i = button("app_review:app1:history", member([], ["ManageGuild"]));
    await handler.execute(i);
    expect(i.deferReply).toHaveBeenCalledWith(expect.objectContaining({ flags: expect.anything() }));
    expect(get).toHaveBeenCalledWith("/bot/application/app1/history", expect.objectContaining({ params: { serverId: GUILD } }));
    expect(JSON.stringify(i.editReply.mock.calls)).toContain("Staff");
  });
  it("не-ревюър → без история (лични данни)", async () => {
    get.mockImplementation(async (url) => (String(url).endsWith("/reviewers") ? { data: { managerRoleIds: [MGR] } } : { data: history }));
    const i = button("app_review:app1:history", member());
    await handler.execute(i);
    expect(get).not.toHaveBeenCalledWith("/bot/application/app1/history", expect.anything());
    expect(JSON.stringify(i.editReply.mock.calls)).not.toContain("Staff");
  });
});

describe("А11 — напомнянето тагва само роли от сървъра", () => {
  it("само валидните роли; кандидатът не се пингва; отговор на съобщението", () => {
    const m = reminderMessage({ roleIds: [ROLE, "999999999999999999"], guildRoleIds: new Set([ROLE]), applicantId: USER, formName: "Whitelist", waitingHours: 25, reminder: 1, max: 3, lang: "en", messageId: "m1" });
    expect(m.content.startsWith(`<@&${ROLE}>`)).toBe(true);
    expect(m.content).not.toContain("999999999999999999");
    expect(m.content).toContain(`<@${USER}>`);
    expect(m.allowedMentions).toEqual({ roles: [ROLE] });
    expect(m.reply).toEqual({ messageReference: "m1", failIfNotExists: false });
  });
  it("нито една валидна роля → null (трайна пречка)", () => {
    expect(reminderMessage({ roleIds: ["999999999999999999"], guildRoleIds: new Set([ROLE]), applicantId: USER, formName: "F", waitingHours: 1, reminder: 1, max: 3, lang: "en" })).toBeNull();
  });
  it("/internal/application-reminder: каналът в същия сървър, ролите — от гилдията", () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "index.js"), "utf-8");
    const start = src.indexOf('app.post("/internal/application-reminder"');
    expect(start, "маршрутът липсва").toBeGreaterThan(0);
    const r = src.slice(start, src.indexOf("\napp.", start + 10));
    expect(r).toMatch(/guildChannel\(serverId, channelId\)/);
    expect(r).toMatch(/reminderMessage\(/);
    expect(r).toMatch(/guild\.roles\.cache/);
  });
});

describe("А1 — `/form review` също оцветява съобщението за преглед", () => {
  const reviewMsg = () => ({ embeds: [{ data: { title: "📋 New Application", color: WARNING } }], components: [], edit: vi.fn(async () => ({})) });

  it("каналът се търси САМО в гилдията на командата; съобщението става зелено", async () => {
    const msg = reviewMsg();
    const channel = { messages: { fetch: vi.fn(async () => msg) } };
    const guild = { channels: { fetch: vi.fn(async () => channel) } };
    expect(await markReviewMessageDecided(guild, { reviewChannelId: "c1", reviewMessageId: "m1" }, "approve")).toBe(true);
    expect(guild.channels.fetch).toHaveBeenCalledWith("c1");
    expect(channel.messages.fetch).toHaveBeenCalledWith("m1");
    expect(msg.edit.mock.calls[0][0].embeds[0].color).toBe(SUCCESS);
  });

  it("без запазено съобщение, чужд/изтрит канал или грешка от Discord → тихо false", async () => {
    expect(await markReviewMessageDecided({ channels: { fetch: vi.fn() } }, { reviewChannelId: null, reviewMessageId: "m1" }, "deny")).toBe(false);
    expect(await markReviewMessageDecided({ channels: { fetch: vi.fn(async () => { throw new Error("Unknown Channel"); }) } }, { reviewChannelId: "c1", reviewMessageId: "m1" }, "deny")).toBe(false);
    const broken = { channels: { fetch: vi.fn(async () => ({ messages: { fetch: vi.fn(async () => ({ ...reviewMsg(), edit: vi.fn(async () => { throw new Error("Missing Access"); }) })) } })) } };
    expect(await markReviewMessageDecided(broken, { reviewChannelId: "c1", reviewMessageId: "m1" }, "deny")).toBe(false);
    expect(await markReviewMessageDecided(null, { reviewChannelId: "c1", reviewMessageId: "m1" }, "deny")).toBe(false);
  });

  it("командата вика помощника с отговора на бекенда и гилдията на командата", () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "commands", "form.js"), "utf-8");
    const start = src.indexOf('sub === "review"');
    const r = src.slice(start, start + 1500);
    expect(r).toMatch(/const \{ data \} = await api\.post\(`\/bot\/application\/\$\{appId\}\/review`/);
    expect(r).toMatch(/markReviewMessageDecided\(interaction\.guild, data, action\)/);
  });
});

describe("А10 — късен отговор на бота не носи втори таг (ревю на Кодаджията)", () => {
  it("пратено напомняне се помни по кандидатура и номер", () => {
    let t = 1000;
    const ledger = createReminderLedger({ ttlMs: 60_000, max: 3, now: () => t });
    expect(ledger.seen("app1", 1)).toBe(false);
    ledger.mark("app1", 1);
    expect(ledger.seen("app1", 1)).toBe(true);
    expect(ledger.seen("app1", 2)).toBe(false);
    expect(ledger.seen("app2", 1)).toBe(false);
    t += 60_001;
    expect(ledger.seen("app1", 1), "след TTL се забравя").toBe(false);
  });
  it("без id или номер не помни нищо (стар бекенд) и паметта е с таван", () => {
    const ledger = createReminderLedger({ ttlMs: 60_000, max: 2 });
    ledger.mark(undefined, 1);
    expect(ledger.seen(undefined, 1)).toBe(false);
    ledger.mark("a", 1); ledger.mark("b", 1); ledger.mark("c", 1);
    expect(ledger.size()).toBeLessThanOrEqual(2);
    expect(ledger.seen("c", 1)).toBe(true);
  });
  it("маршрутът пита паметта ПРЕДИ канала и записва СЛЕД успешното пращане", () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "index.js"), "utf-8");
    const start = src.indexOf('app.post("/internal/application-reminder"');
    const r = src.slice(start, src.indexOf("\napp.", start + 10));
    expect(r).toMatch(/applicationId/);
    const seen = r.indexOf("reminderLedger.seen(applicationId, reminder)");
    expect(seen, "няма проверка за вече пратено").toBeGreaterThan(0);
    expect(seen).toBeLessThan(r.indexOf("guildChannel("));
    const mark = r.indexOf("reminderLedger.mark(applicationId, reminder)");
    expect(mark).toBeGreaterThan(r.indexOf("await channel.send(payload)"));
  });
});
