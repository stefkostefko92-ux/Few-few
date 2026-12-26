// bot/src/__tests__/applicationReviewMessage.test.js
// Съобщението за преглед на кандидатура като в Appy — цвят по решение, история, статистика,
// бутони и напомняне (docs/APPLICATION_REVIEW_SPEC.md, А1–А6, А11); 3.14.0 — решението в същия
// embed, два бутона, нишка към всяка кандидатура, време за попълване и при модал (А3, А4, А12–А19).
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
const { decidedReviewMessage, historyEmbed, reminderMessage, formatDuration, markReviewMessageDecided, createReminderLedger,
  startApplicationThread, createModalClock } = await import("../utils/applicationReview.js");
const { submitFormAnswers } = await import("../utils/formSession.js");
const { PermissionFlagsBits } = await import("discord.js");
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

describe("А3 — бутоните (3.14.0: само Approve и Deny)", () => {
  it("ред 1: Approve, Deny (двата с модал); ред 2: History, Open a ticket, линк към таблото", () => {
    const { components } = built();
    const rows = components.map((r) => json(r).components);
    expect(rows[0].map((c) => c.custom_id)).toEqual(["app_review:app1:approve", "app_review:app1:deny"]);
    expect(rows[0].map((c) => c.label)).toEqual(["Approve", "Deny"]);
    expect(rows[0].map((c) => c.style)).toEqual([3, 4]); // Success, Danger
    expect(rows[1].slice(0, 2).map((c) => c.custom_id)).toEqual(["app_review:app1:history", "app_review:app1:discuss"]);
    expect(rows[1][2]).toMatchObject({ style: 5, url: `https://dash.example/dashboard/${GUILD}/applications` });
    expect(JSON.stringify(components.map(json))).not.toMatch(/quick_|with reason/);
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
  it("без начало на сесията → без ред за времето; без член → без „в сървъра от“", () => {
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
    const client = { guilds: { cache: new Map([[GUILD, { channels: { cache: new Map([["rc", { guildId: GUILD, messages: { fetch: vi.fn(async () => msg) } }]]), fetch: vi.fn() } }]]) } };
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

describe("А4 — старите бутони с един клик (3.13.0) вече отварят модала", () => {
  it("quick_approve от старо съобщение → модал за одобрение, нищо не се записва без причина", async () => {
    const i = button("app_review:app1:quick_approve", member([], ["ManageGuild"]));
    await handler.execute(i);
    expect(post).not.toHaveBeenCalled();
    expect(i.showModal).toHaveBeenCalledTimes(1);
    expect(json(i.showModal.mock.calls[0][0]).custom_id).toBe("app_review_modal:app1:approve");
  });
  it("quick_deny → модал за отказ", async () => {
    const i = button("app_review:app1:quick_deny", member([], ["ManageGuild"]));
    await handler.execute(i);
    expect(json(i.showModal.mock.calls[0][0]).custom_id).toBe("app_review_modal:app1:deny");
  });
  it("не-ревюър → отказ, без модал и без запис", async () => {
    get.mockResolvedValue({ data: { managerRoleIds: [MGR] } });
    const i = button("app_review:app1:quick_deny", member());
    await handler.execute(i);
    expect(i.showModal).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(JSON.stringify(i.reply.mock.calls)).toContain(t("app.review.noPermission", "en").slice(0, 20));
  });
  it("„Approve“ отваря модала", async () => {
    const i = button("app_review:app1:approve", member([], ["ManageGuild"]));
    await handler.execute(i);
    expect(i.showModal).toHaveBeenCalled();
  });
});

// Модалът за причина, изпратен от бутон под съобщението за преглед.
const modalSubmit = (customId, reason, m = member([], ["ManageGuild"]), message = discordMessage()) => ({
  ...button(customId, m, message),
  isButton: () => false, isMessageComponent: () => false, isModalSubmit: () => true,
  fields: { getTextInputValue: () => reason },
});

describe("А12 — решението влиза в същия embed, без отделно съобщение", () => {
  it("модал „Approve“ → зелено, „кой“, кога и причината в описанието; reply няма", async () => {
    post.mockResolvedValue({ data: { ok: true } });
    const i = modalSubmit("app_review_modal:app1:approve", "Добър кандидат");
    await handler.execute(i);
    expect(post).toHaveBeenCalledWith("/bot/application/app1/review", expect.objectContaining({ action: "approve", note: "Добър кандидат", serverId: GUILD }));
    const e = i.message.edit.mock.calls[0][0].embeds[0];
    expect(e.color).toBe(SUCCESS);
    expect(e.description).toContain(t("app.review.approvedTitle", "en"));
    expect(e.description).toContain(t("app.review.approvedBy", "en", { user: "mod" }));
    expect(e.description).toContain(t("app.review.reasonLine", "en", { note: "Добър кандидат" }));
    expect(e.description).toMatch(/<t:\d+:R>/);
    expect(e.fields.find((f) => f.name === "Как си")).toBeTruthy(); // отговорите остават
    expect(i.message.reply).not.toHaveBeenCalled();
  });
  it("модал „Deny“ → червено, „отказана от“; reply няма", async () => {
    post.mockResolvedValue({ data: { ok: true } });
    const i = modalSubmit("app_review_modal:app1:deny", "Не сега");
    await handler.execute(i);
    const e = i.message.edit.mock.calls[0][0].embeds[0];
    expect(e.color).toBe(DANGER);
    expect(e.description).toContain(t("app.review.deniedBy", "en", { user: "mod" }));
    expect(i.message.reply).not.toHaveBeenCalled();
  });
  it("409 (вече решена) → ясно съобщение, съобщението не се пипа", async () => {
    post.mockRejectedValue({ response: { status: 409 } });
    const i = modalSubmit("app_review_modal:app1:deny", "x");
    await handler.execute(i);
    expect(i.message.edit).not.toHaveBeenCalled();
    expect(JSON.stringify(i.editReply.mock.calls)).toContain(t("app.review.alreadyReviewed", "en").slice(0, 20));
  });
  it("таблото: решението влиза в embed-а, отговор под съобщението няма", async () => {
    const msg = discordMessage();
    const client = { guilds: { cache: new Map([[GUILD, { channels: { cache: new Map([["rc", { guildId: GUILD, messages: { fetch: vi.fn(async () => msg) } }]]), fetch: vi.fn() } }]]) } };
    await handleApplicationReviewed(client, { serverId: GUILD, applicationId: "app1", action: "deny", reviewMessageId: "m1", reviewChannelId: "rc", reviewerTag: "boss", note: "Липсва опит" });
    const e = msg.edit.mock.calls[0][0].embeds[0];
    expect(e.color).toBe(DANGER);
    expect(e.description).toContain(t("app.review.deniedBy", "en", { user: "boss" }));
    expect(e.description).toContain("Липсва опит");
    expect(msg.reply).not.toHaveBeenCalled();
  });
  it("`/form review`: помощникът слага кой и причината", async () => {
    const msg = { embeds: [{ data: { title: "📋 New Application", color: WARNING } }], components: [], edit: vi.fn(async () => ({})) };
    const guild = { channels: { fetch: vi.fn(async () => ({ messages: { fetch: vi.fn(async () => msg) } })) } };
    await markReviewMessageDecided(guild, { reviewChannelId: "c1", reviewMessageId: "m1" }, "approve", { by: "mod", note: "ок" });
    const e = msg.edit.mock.calls[0][0].embeds[0];
    expect(e.description).toContain(t("app.review.approvedBy", "en", { user: "mod" }));
    expect(e.description).toContain("ок");
  });
  it("името на ревюъра се екранира за Markdown", () => {
    const out = decidedReviewMessage(discordMessage(), "approve", { by: "zero_fucks*given" });
    expect(out.embeds[0].description).toContain("zero\\_fucks\\*given");
  });
  it("без данни за решението (стар викащ) → само цветът, описанието не се пипа", () => {
    const out = decidedReviewMessage(discordMessage(), "approve");
    expect(out.embeds[0].color).toBe(SUCCESS);
    expect(out.embeds[0].description).toBeUndefined();
  });
  it("на езика на сървъра", () => {
    const out = decidedReviewMessage(discordMessage(), "deny", { by: "mod", lang: "bg" });
    expect(out.embeds[0].description).toContain(t("app.review.deniedBy", "bg", { user: "mod" }));
  });
});

describe("А13 — лимитите на Discord и след решението", () => {
  const count = (embeds) => embeds.reduce((n, d) => n + (d.title?.length || 0) + (d.description?.length || 0)
    + (d.footer?.text?.length || 0) + (d.author?.name?.length || 0)
    + (d.fields || []).reduce((s2, f) => s2 + f.name.length + f.value.length, 0), 0);
  it("пълен embed (до тавана) + дълга причина → ≤6000 знака общо, причината отрязана с „…“", () => {
    // 3.15.0: пълен embed, който още се побира (5 × 1000 знака — А20); 50 отговора вече са „твърде дълга“.
    const many = Array.from({ length: 5 }, (_, i) => ({ id: `q${i}`, label: `Въпрос ${i}`.repeat(4) }));
    const answers = Object.fromEntries(many.map((q) => [q.id, "x".repeat(1000)]));
    const b = buildReviewEmbed({ id: "a", answers }, "F", user, many, { guildId: GUILD, startedAt: 1, submittedAt: 2 });
    expect(b.tooLong).toBe(false);
    const message = { embeds: b.embeds.map((e) => ({ toJSON: () => json(e) })), components: b.components.map((r) => ({ toJSON: () => json(r) })) };
    const before = json(b.embeds[0]).fields.length;
    const out = decidedReviewMessage(message, "deny", { by: "mod", note: "п".repeat(1000) });
    expect(count(out.embeds)).toBeLessThanOrEqual(6000);
    expect(out.embeds[0].description.length).toBeLessThanOrEqual(4096);
    expect(out.embeds[0].description).toContain(t("app.review.deniedBy", "en", { user: "mod" }));
    expect(out.embeds[0].description).toMatch(/…/);
    expect(out.embeds[0].fields.length).toBe(before);
  });
  it("отрязаната причина не разполовява емоджи", () => {
    // 3.15.0: пълен embed, който още се побира (5 × 1000 знака — А20); 50 отговора вече са „твърде дълга“.
    const many = Array.from({ length: 5 }, (_, i) => ({ id: `q${i}`, label: `Въпрос ${i}`.repeat(4) }));
    const answers = Object.fromEntries(many.map((q) => [q.id, "x".repeat(1000)]));
    const b = buildReviewEmbed({ id: "a", answers }, "F", user, many, { guildId: GUILD, startedAt: 1, submittedAt: 2 });
    expect(b.tooLong).toBe(false);
    const message = { embeds: b.embeds.map((e) => ({ toJSON: () => json(e) })), components: [] };
    for (const pad of ["", "a"]) {
      const d = decidedReviewMessage(message, "deny", { by: "mod", note: pad + "😀".repeat(600) }).embeds[0].description;
      expect(d).toMatch(/…/);
      expect(d).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    }
  });
  it("къса причина в малък embed → цялата", () => {
    const out = decidedReviewMessage(discordMessage(), "approve", { by: "mod", note: "Добре дошъл" });
    expect(out.embeds[0].description).toContain("Добре дошъл");
    expect(out.embeds[0].description).not.toMatch(/…/);
  });
});

describe("А14 — таблото пипа съобщението само в същия сървър", () => {
  it("канал от чужд сървър → нищо", async () => {
    const msg = discordMessage();
    const client = { guilds: { cache: new Map([[GUILD, { channels: { cache: new Map([["rc", { guildId: "999999999999999999", messages: { fetch: vi.fn(async () => msg) } }]]), fetch: vi.fn() } }]]) } };
    await handleApplicationReviewed(client, { serverId: GUILD, applicationId: "app1", action: "approve", reviewMessageId: "m1", reviewChannelId: "rc", reviewerTag: "x" });
    expect(msg.edit).not.toHaveBeenCalled();
  });
});

describe("А15/А16 — нишка към всяка кандидатура", () => {
  const perms = (ok) => ({ permissionsFor: vi.fn(() => ({ has: (f) => (f === PermissionFlagsBits.CreatePublicThreads ? ok : true) })) });
  it("отваря публична нишка от съобщението: „<потребител> — <форма>“, архив след седмица", async () => {
    const msg = { startThread: vi.fn(async (o) => ({ id: "th1", ...o })) };
    const th = await startApplicationThread(msg, { channel: perms(true), me: {}, username: "vonkata6", formName: "Whitelist" });
    expect(th?.id).toBe("th1");
    expect(msg.startThread).toHaveBeenCalledWith(expect.objectContaining({ name: "vonkata6 — Whitelist", autoArchiveDuration: 10080 }));
  });
  it("името е ≤100 знака и без нови редове", async () => {
    const msg = { startThread: vi.fn(async (o) => o) };
    await startApplicationThread(msg, { channel: perms(true), me: {}, username: "a\nb", formName: "Ф".repeat(300) });
    const { name } = msg.startThread.mock.calls[0][0];
    expect(name.length).toBeLessThanOrEqual(100);
    expect(name).not.toMatch(/\n/);
  });
  it("без „Create Public Threads“ → не опитва (без 403 към Discord), връща null", async () => {
    const msg = { startThread: vi.fn() };
    expect(await startApplicationThread(msg, { channel: perms(false), me: {}, username: "u", formName: "F" })).toBeNull();
    expect(msg.startThread).not.toHaveBeenCalled();
  });
  it("грешка от Discord или канал без нишки → null, без хвърляне", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await startApplicationThread({ startThread: vi.fn(async () => { throw new Error("Missing Access"); }) }, { channel: perms(true), me: {}, username: "u", formName: "F" })).toBeNull();
    expect(await startApplicationThread({}, { channel: perms(true), me: {}, username: "u", formName: "F" })).toBeNull();
    expect(await startApplicationThread(null, {})).toBeNull();
    warn.mockRestore();
  });
  it("студен кеш (`me` липсва): взима се с fetchMe; не се намери → не опитва (fail-closed, ревю на Дискорджията)", async () => {
    const msg = { startThread: vi.fn(async () => ({ id: "th1" })) };
    const cold = { members: { me: null, fetchMe: vi.fn(async () => null) } };
    expect(await startApplicationThread(msg, { channel: perms(true), guild: cold, username: "u", formName: "F" })).toBeNull();
    expect(msg.startThread).not.toHaveBeenCalled();
    const warm = { members: { me: null, fetchMe: vi.fn(async () => ({ id: "bot" })) } };
    expect(await startApplicationThread(msg, { channel: perms(true), guild: warm, username: "u", formName: "F" })).toMatchObject({ id: "th1" });
    // канал без permissionsFor (не можем да проверим) → не опитва
    expect(await startApplicationThread({ startThread: vi.fn() }, { channel: {}, me: {}, username: "u", formName: "F" })).toBeNull();
  });
  it("канал, който не поддържа нишки от съобщение (не текстов/обявления) → не опитва, без лог", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const msg = { startThread: vi.fn() };
    expect(await startApplicationThread(msg, { channel: { ...perms(true), type: 2 }, me: {}, username: "u", formName: "F" })).toBeNull();
    expect(msg.startThread).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    const ok = { startThread: vi.fn(async () => ({ id: "t" })) };
    expect(await startApplicationThread(ok, { channel: { ...perms(true), type: 5 }, me: {}, username: "u", formName: "F" })).toMatchObject({ id: "t" });
    warn.mockRestore();
  });
  it("името не разполовява емоджи", async () => {
    const msg = { startThread: vi.fn(async (o) => o) };
    await startApplicationThread(msg, { channel: perms(true), me: {}, username: "u", formName: "😀".repeat(80) });
    const { name } = msg.startThread.mock.calls[0][0];
    expect(name.length).toBeLessThanOrEqual(100);
    expect(name).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/); // без висящ суроген
  });
  it("потвърждението до кандидата не чака нишката (ревю на Дискорджията)", async () => {
    post.mockResolvedValue({ data: { id: "a1", pingRoleIds: [] } });
    patch.mockResolvedValue({ data: {} });
    const reviewMsg = { id: "m1", startThread: vi.fn(() => new Promise(() => {})) }; // Discord „виси“ (429)
    const review = { id: "rc", send: vi.fn(async () => reviewMsg), ...perms(true) };
    const guild = { id: GUILD, channels: { fetch: vi.fn(async () => review) }, roles: { cache: new Map() }, members: { me: {}, fetch: vi.fn(async () => null) } };
    const client = { guilds: { cache: new Map([[GUILD, guild]]) }, users: { fetch: vi.fn(async () => ({ id: USER, username: "u", displayAvatarURL: () => null })) } };
    const r = await submitFormAnswers(client, { guildId: GUILD, userId: USER, lang: "en", panel: null,
      form: { id: "f1", name: "W", isApplication: true, reviewChannelId: "rc" }, questions, answers: { q1: "ок" } });
    expect(r.ok).toBe(true);
    expect(reviewMsg.startThread).toHaveBeenCalled();
  });
  it("подаването публикува съобщението и отваря нишка от него", async () => {
    post.mockResolvedValue({ data: { id: "a1", pingRoleIds: [] } });
    patch.mockResolvedValue({ data: {} });
    const reviewMsg = { id: "m1", startThread: vi.fn(async () => ({ id: "th1" })) };
    const review = { id: "rc", send: vi.fn(async () => reviewMsg), ...perms(true) };
    const guild = { id: GUILD, channels: { fetch: vi.fn(async () => review) }, roles: { cache: new Map() },
      members: { me: {}, fetch: vi.fn(async () => null) } };
    const client = { guilds: { cache: new Map([[GUILD, guild]]) }, users: { fetch: vi.fn(async () => ({ id: USER, username: "vonkata6", displayAvatarURL: () => null })) } };
    const r = await submitFormAnswers(client, {
      guildId: GUILD, userId: USER, lang: "en", panel: null,
      form: { id: "f1", name: "Whitelist", isApplication: true, reviewChannelId: "rc" },
      questions, answers: { q1: "ок" },
    });
    expect(r.ok).toBe(true);
    expect(reviewMsg.startThread).toHaveBeenCalledWith(expect.objectContaining({ name: "vonkata6 — Whitelist" }));
  });
  it("нишката пада → подаването пак е успешно", async () => {
    post.mockResolvedValue({ data: { id: "a1", pingRoleIds: [] } });
    patch.mockResolvedValue({ data: {} });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const reviewMsg = { id: "m1", startThread: vi.fn(async () => { throw new Error("boom"); }) };
    const review = { id: "rc", send: vi.fn(async () => reviewMsg), ...perms(true) };
    const guild = { id: GUILD, channels: { fetch: vi.fn(async () => review) }, roles: { cache: new Map() }, members: { me: {}, fetch: vi.fn(async () => null) } };
    const client = { guilds: { cache: new Map([[GUILD, guild]]) }, users: { fetch: vi.fn(async () => ({ id: USER, username: "u", displayAvatarURL: () => null })) } };
    const r = await submitFormAnswers(client, { guildId: GUILD, userId: USER, lang: "en", panel: null,
      form: { id: "f1", name: "W", isApplication: true, reviewChannelId: "rc" }, questions, answers: { q1: "ок" } });
    expect(r.ok).toBe(true);
    expect(patch).toHaveBeenCalled(); // reviewMessageId е записан
    warn.mockRestore();
  });
});

describe("А18 — „Duration“ и при модал", () => {
  it("помни отварянето по потребител и форма; взимането го изтрива", () => {
    let now = 1_000;
    const clock = createModalClock({ now: () => now });
    clock.open(USER, "f1");
    now = 61_000;
    expect(clock.take(USER, "f1")).toBe(1_000);
    expect(clock.take(USER, "f1")).toBeUndefined();
    expect(clock.take(USER, "f2")).toBeUndefined();
  });
  it("TTL и таван", () => {
    let now = 0;
    const clock = createModalClock({ ttlMs: 1000, max: 2, now: () => now });
    clock.open("a", "f"); now = 2000;
    expect(clock.take("a", "f")).toBeUndefined();
    clock.open("b", "f"); clock.open("c", "f"); clock.open("d", "f");
    expect(clock.size()).toBeLessThanOrEqual(2);
  });
  it("бутонът записва отварянето преди модала; подаването слага startedAt в сесията", () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "events", "interactionCreate.js"), "utf-8");
    const open = src.indexOf("modalClock.open(interaction.user.id, button.form.id)");
    expect(open).toBeGreaterThan(-1);
    expect(src.indexOf("showModal(buildFormModal(", open)).toBeGreaterThan(open);
    const sub = src.slice(src.indexOf("async function handleFormModalSubmit"));
    expect(sub).toMatch(/startedAt: modalClock\.take\(interaction\.user\.id, formId\)/);
  });
});

describe("А19 — модалът за причина под 3 s", () => {
  it("езикът и правата се проверяват паралелно преди модала", () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "events", "interactionCreate.js"), "utf-8");
    const h = src.slice(src.indexOf("export async function handleAppReview("), src.indexOf("export async function handleAppReviewModalSubmit"));
    expect(h).toMatch(/await Promise\.all\(\[langP, canReviewApplications\(interaction, appId\)\]\)/);
    expect(h.indexOf("Promise.all")).toBeLessThan(h.indexOf("showModal"));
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
  it("3.14.1: една форма → името ѝ веднъж в началото, не на всеки ред (ревю на Кодаджията)", () => {
    const same = { total: 3, counts: { PENDING: 1, APPROVED: 1, DENIED: 1 }, items: history.items.map((i) => ({ ...i, formName: "Whitelist" })) };
    const e = historyEmbed(same, { currentId: "app1", lang: "en", applicantId: USER });
    expect(e.description.split("Whitelist").length - 1).toBe(1);
    expect(e.description.indexOf("Whitelist")).toBeLessThan(e.description.indexOf("⏳"));
  });
  it("полски: обобщението не ползва „podań“ (грешно за 1 и 2–4)", () => {
    for (const total of [1, 2, 5]) expect(t("app.history.summary", "pl", { total, approved: 0, denied: 0, pending: total })).not.toMatch(/podań/);
  });
  it("3.14.1: обобщението казва „в тази форма“, не „в този сървър“ (историята е само по формата)", () => {
    expect(t("app.history.summary", "en", { total: 2, approved: 1, denied: 0, pending: 1 })).toMatch(/this form/);
    expect(t("app.history.summary", "bg", { total: 2, approved: 1, denied: 0, pending: 1 })).toMatch(/тази форма/);
    for (const l of ["bg", "de", "en", "es", "fr", "it", "nl", "pl"]) {
      expect(t("app.history.summary", l, { total: 1, approved: 0, denied: 0, pending: 1 }), l).not.toMatch(/server|сървър|serveur|servidor|serwer/i);
    }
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
    expect(r).toMatch(/markReviewMessageDecided\(interaction\.guild, data, action, \{/);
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
  it("маршрутът пита паметта ПРЕДИ канала; провалено пращане не остава отбелязано", () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "index.js"), "utf-8");
    const start = src.indexOf('app.post("/internal/application-reminder"');
    const r = src.slice(start, src.indexOf("\napp.", start + 10));
    expect(r).toMatch(/applicationId/);
    const seen = r.indexOf("reminderLedger.seen(applicationId, reminder)");
    expect(seen, "няма проверка за вече пратено").toBeGreaterThan(0);
    expect(seen).toBeLessThan(r.indexOf("guildChannel("));
    // 3.19.0: отбелязва се преди пращането (питане, докато то още тече, не тагва втори път), а провалът
    // маха отбелязването — поведението е в whitelabelScope319.test.js, Д17.4.
    expect(r.indexOf("reminderLedger.unmark(applicationId, reminder)")).toBeGreaterThan(r.indexOf("} catch (err) {"));
  });
});
