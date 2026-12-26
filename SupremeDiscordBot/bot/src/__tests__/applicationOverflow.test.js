// bot/src/__tests__/applicationOverflow.test.js
// 3.15.0 — твърде дълга кандидатура: embed-ът е без отговорите и казва, че е твърде дълга, а пълните
// отговори се публикуват в нишката на кандидатурата (docs/APPLICATION_REVIEW_SPEC.md, А20–А25).
// Собственикът: „ако апликацията е твърде дълга да можем да я отваряме в ниша и да изписваме, че е
// твърде дълга без да показваме отговорите на въпросите в ембеда“.
import { describe, it, expect, vi, beforeEach } from "vitest";

process.env.API_SECRET = "test-secret";
process.env.DASHBOARD_URL = "https://dash.example";
const get = vi.fn(), post = vi.fn(), patch = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: (...a) => get(...a), post: (...a) => post(...a), patch: (...a) => patch(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { t } = await import("../i18n/index.js");
const { buildReviewEmbed } = await import("../utils/embed.js");
const { fullAnswersMessages, postFullAnswers, decidedReviewMessage } = await import("../utils/applicationReview.js");
const { submitFormAnswers } = await import("../utils/formSession.js");
const { PermissionFlagsBits } = await import("discord.js");

const GUILD = "111111111111111111", USER = "222222222222222222";
const LANGS = ["bg", "de", "en", "es", "fr", "it", "nl", "pl"];
beforeEach(() => { vi.clearAllMocks(); });

const user = { id: USER, username: "vonkata6", createdTimestamp: Date.UTC(2020, 0, 1), displayAvatarURL: () => null };
const json = (x) => JSON.parse(JSON.stringify(typeof x?.toJSON === "function" ? x.toJSON() : x));
const Q = (n) => Array.from({ length: n }, (_, i) => ({ id: `q${i}`, label: `Въпрос ${i + 1}` }));
// Всеки отговор носи уникален маркер — така се вижда дали някой е стигнал до embed-а.
const fill = (qs, len) => Object.fromEntries(qs.map((q, i) => [q.id, `МАРКЕР-${i}-`.padEnd(len, "а")]));
const build = (qs, answers, lang = "en") => buildReviewEmbed({ id: "app1", answers }, "Модератори", user, qs,
  { guildId: GUILD, member: { joinedTimestamp: Date.UTC(2026, 0, 1) }, startedAt: 1_000, submittedAt: 61_000, lang });
const answerFields = (e) => (json(e).fields || []).filter((f) => f.name !== "Applicant" && f.name !== "Submission stats");
const size = (d) => (d.title?.length || 0) + (d.description?.length || 0) + (d.footer?.text?.length || 0)
  + (d.author?.name?.length || 0) + (d.fields || []).reduce((s, f) => s + f.name.length + f.value.length, 0);
const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("А20 — кога кандидатурата е твърде дълга", () => {
  it("кратки отговори → всички в embed-а, цели; не е твърде дълга", () => {
    const qs = Q(4);
    const answers = { q0: "Да", q1: "Модератор съм от 2 години.", q2: "2–3 часа", q3: "Изслушвам двете страни." };
    const b = build(qs, answers);
    expect(b.tooLong).toBe(false);
    expect(answerFields(b.embeds[0]).map((f) => [f.name, f.value])).toEqual(qs.map((q) => [q.label, answers[q.id]]));
  });
  it("отговор от точно 1024 знака се побира цял", () => {
    const b = build(Q(1), fill(Q(1), 1024));
    expect(b.tooLong).toBe(false);
    expect(answerFields(b.embeds[0])[0].value).toHaveLength(1024);
  });
  it("отговор от 1025 знака → твърде дълга: нито един отговор в embed-а, нищо отрязано", () => {
    const qs = Q(3);
    const answers = { ...fill(qs, 20), q1: "МАРКЕР-дълъг-".padEnd(1025, "б") };
    const b = build(qs, answers);
    expect(b.tooLong).toBe(true);
    expect(JSON.stringify(json(b.embeds[0]))).not.toMatch(/МАРКЕР/);
  });
  it("23 кратки отговора се побират (с Applicant и Submission stats = 25 полета); 24 → твърде дълга", () => {
    const fits = build(Q(23), fill(Q(23), 10));
    expect(fits.tooLong).toBe(false);
    expect(json(fits.embeds[0]).fields).toHaveLength(25);
    expect(build(Q(24), fill(Q(24), 10)).tooLong).toBe(true);
  });
  it("точно 5600 знака се побират; 5601 → твърде дълга (ревю на Дискорджията)", () => {
    const qs = Q(6);
    const at = (len) => ({ ...fill(Q(5), 1000), q5: "x".repeat(len) });
    const extra = 5600 - size(json(build(qs, at(1)).embeds[0]));
    expect(extra + 1).toBeLessThanOrEqual(1024);
    const exact = build(qs, at(1 + extra));
    expect(exact.tooLong).toBe(false);
    expect(size(json(exact.embeds[0]))).toBe(5600);
    expect(build(qs, at(2 + extra)).tooLong).toBe(true);
  });
  it("кандидат без id (няма поле „Applicant“) → до 24 отговора", () => {
    const anon = (n) => buildReviewEmbed({ id: "app1", answers: fill(Q(n), 10) }, "F", { username: "x" }, Q(n), { guildId: GUILD, lang: "en" });
    expect(anon(24).tooLong).toBe(false);
    expect(json(anon(24).embeds[0]).fields).toHaveLength(25);
    expect(anon(25).tooLong).toBe(true);
  });
  it("името на въпроса се реже до 256 без разполовено емоджи; празно → „—“ (ревю на Дискорджията)", () => {
    const qs = [{ id: "q0", label: "a" + "😀".repeat(200) }, { id: "q1", label: "   " }];
    const [f0, f1] = answerFields(build(qs, { q0: "ок", q1: "ок" }).embeds[0]);
    expect(f0.name.length).toBeLessThanOrEqual(256);
    expect(f0.name).not.toMatch(LONE);
    expect(f1.name).toBe("—");
  });
  it("5 × 1000 знака се побират; 6 × 1000 → твърде дълга (сборът над 5600)", () => {
    const five = build(Q(5), fill(Q(5), 1000));
    expect(five.tooLong).toBe(false);
    expect(size(json(five.embeds[0]))).toBeLessThanOrEqual(5600);
    expect(build(Q(6), fill(Q(6), 1000)).tooLong).toBe(true);
  });
});

describe("А21 — embed-ът на твърде дълга кандидатура", () => {
  const qs = Q(12), answers = fill(Q(12), 1500);
  it("без нито един отговор; заглавие, автор, Applicant, Submission stats и бутони — същите", () => {
    const long = build(qs, answers), short = build(Q(1), { q0: "ок" });
    const e = json(long.embeds[0]), s = json(short.embeds[0]);
    expect(JSON.stringify(e)).not.toMatch(/МАРКЕР/);
    expect(e.title).toBe(s.title);
    expect(e.author).toEqual(s.author);
    expect(e.color).toBe(s.color);
    expect(e.fields.slice(0, 2)).toEqual(s.fields.slice(0, 2)); // Applicant, Submission stats
    expect(long.components.map((r) => json(r))).toEqual(short.components.map((r) => json(r)));
  });
  it("вместо отговорите — една бележка; полето „⚠️ Truncated“ го няма", () => {
    const fields = answerFields(build(qs, answers).embeds[0]);
    expect(fields).toHaveLength(1);
    expect(fields[0].name).toBe(t("app.review.tooLongName", "en"));
    expect(fields[0].value).toBe(t("app.review.tooLongValue", "en", { count: 12 }));
    expect(JSON.stringify(json(build(qs, answers).embeds[0]))).not.toMatch(/Truncated/);
  });
  it("бележката е на езика на сървъра: казва, че е твърде дълга, и броя на отговорите", () => {
    const bg = answerFields(build(qs, answers, "bg").embeds[0])[0];
    expect(bg.name).toBe(t("app.review.tooLongName", "bg"));
    expect(bg.value).toMatch(/твърде дълга/);
    expect(bg.value).toMatch(/12/);
    expect(answerFields(build(qs, answers, "en").embeds[0])[0].value).toMatch(/too long/i);
  });
  it("ключовете ги има и на 8-те езика (не падат към английски)", async () => {
    for (const lang of LANGS) {
      const loc = (await import(`../i18n/${lang}.js`)).default;
      for (const key of ["app.review.tooLongName", "app.review.tooLongValue", "app.review.fullAnswersHeader", "app.review.noAnswer"]) {
        expect(loc[key], `${lang}: ${key}`).toBeTruthy();
      }
      expect(loc["app.review.tooLongValue"]).toMatch(/\{\{count\}\}/);
      expect(loc["app.review.fullAnswersHeader"]).toMatch(/\{\{form\}\}/);
      expect(loc["app.review.fullAnswersHeader"]).toMatch(/\{\{user\}\}/);
    }
  });
  it("50 въпроса × 4000 знака → пак ≤25 полета и ≤6000 знака", () => {
    const e = json(build(Q(50), fill(Q(50), 4000)).embeds[0]);
    expect(e.fields.length).toBeLessThanOrEqual(25);
    expect(size(e)).toBeLessThanOrEqual(6000);
  });
});

describe("А22 — пълните отговори като съобщения", () => {
  const all = (msgs) => msgs.flatMap((m) => m.embeds);
  it("всички отговори, цели и по реда; заглавие „<номер>. <въпрос>“", () => {
    const qs = Q(12), answers = fill(qs, 1500);
    const embeds = all(fullAnswersMessages(qs, answers, { lang: "en", formName: "Модератори" }));
    expect(embeds.map((e) => e.title)).toEqual(qs.map((q, i) => `${i + 1}. ${q.label}`));
    expect(embeds.map((e) => e.description)).toEqual(qs.map((q) => answers[q.id]));
  });
  it("всяко съобщение спазва лимитите на Discord (25 въпроса × 4000 знака)", () => {
    const qs = Q(25);
    const msgs = fullAnswersMessages(qs, fill(qs, 4000), { lang: "en", formName: "F" });
    expect(msgs.length).toBeGreaterThan(1);
    for (const m of msgs) {
      expect(m.embeds.length).toBeLessThanOrEqual(10);
      expect(m.embeds.reduce((s, e) => s + size(e), 0)).toBeLessThanOrEqual(6000);
      for (const e of m.embeds) {
        expect(e.title.length).toBeLessThanOrEqual(256);
        expect(e.description.length).toBeLessThanOrEqual(4096);
      }
      expect(m.content?.length || 0).toBeLessThanOrEqual(2000);
    }
  });
  it("първото съобщение има заглавен ред на езика на сървъра — с формата и кандидата; никое не пингва", () => {
    const msgs = fullAnswersMessages(Q(12), fill(Q(12), 1500), { lang: "bg", formName: "Модератори", applicantId: USER });
    expect(msgs[0].content).toBe(t("app.review.fullAnswersHeader", "bg", { form: "Модератори", user: `<@${USER}>` }));
    expect(msgs[0].content).toContain(`<@${USER}>`); // в канала (без нишка) се вижда чии са отговорите
    for (const m of msgs.slice(1)) expect(m.content).toBeUndefined();
    for (const m of msgs) expect(m.allowedMentions).toEqual({ parse: [] });
  });
  it("празен отговор → „Без отговор“ на езика на сървъра", () => {
    const [e] = all(fullAnswersMessages(Q(1), { q0: "   " }, { lang: "bg", formName: "F" }));
    expect(e.description).toBe(`*${t("app.review.noAnswer", "bg")}*`);
  });
  it("отговор над 4096 знака → части (1/3)…(3/3), без разполовено емоджи; сглобени дават целия", () => {
    const answer = "😀".repeat(5000); // 10 000 UTF-16 единици
    const embeds = all(fullAnswersMessages(Q(1), { q0: answer }, { lang: "en", formName: "F" }));
    expect(embeds.map((e) => e.title)).toEqual(["1. Въпрос 1 (1/3)", "1. Въпрос 1 (2/3)", "1. Въпрос 1 (3/3)"]);
    expect(embeds.map((e) => e.description).join("")).toBe(answer);
    for (const e of embeds) {
      expect(e.description.length).toBeLessThanOrEqual(4096);
      expect(e.description).not.toMatch(LONE);
    }
  });
  it("дълъг въпрос → заглавието ≤256 знака, без разполовено емоджи", () => {
    const [e] = all(fullAnswersMessages([{ id: "q0", label: "😀".repeat(200) }], { q0: "ок" }, { lang: "en", formName: "F" }));
    expect(e.title.length).toBeLessThanOrEqual(256);
    expect(e.title).not.toMatch(LONE);
  });
  it("форма в ЛС без отговори и без въпроси → нито едно съобщение", () => {
    expect(fullAnswersMessages([], {}, { lang: "en", formName: "F" })).toEqual([]);
  });
});

describe("А23 — къде отиват пълните отговори", () => {
  const payloads = fullAnswersMessages(Q(12), fill(Q(12), 1500), { lang: "en", formName: "F" });
  const channelWith = (threads) => ({ send: vi.fn(async () => ({})),
    permissionsFor: vi.fn(() => ({ has: (f) => (f === PermissionFlagsBits.SendMessagesInThreads ? threads : true) })) });
  it("има нишка и право → всичко в нишката, по ред; в канала — нищо", async () => {
    const thread = { send: vi.fn(async () => ({})) }, channel = channelWith(true);
    expect(await postFullAnswers({ thread, channel, me: {}, payloads })).toBe("thread");
    expect(thread.send.mock.calls.map((c) => c[0])).toEqual(payloads);
    expect(channel.send).not.toHaveBeenCalled();
  });
  it("няма нишка → в канала за преглед, по ред", async () => {
    const channel = channelWith(true);
    expect(await postFullAnswers({ thread: null, channel, me: {}, payloads })).toBe("channel");
    expect(channel.send.mock.calls.map((c) => c[0])).toEqual(payloads);
  });
  it("без „Send Messages in Threads“ → в канала, без опит в нишката", async () => {
    const thread = { send: vi.fn() }, channel = channelWith(false);
    expect(await postFullAnswers({ thread, channel, me: {}, payloads })).toBe("channel");
    expect(thread.send).not.toHaveBeenCalled();
  });
  it("без бота или без начин да се проверят правата → не опитва нишката (fail-closed)", async () => {
    const thread = { send: vi.fn() }, channel = { send: vi.fn(async () => ({})) };
    expect(await postFullAnswers({ thread, channel, me: null, payloads })).toBe("channel");
    expect(thread.send).not.toHaveBeenCalled();
  });
  it("първото пращане в нишката пада → всичко в канала", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const thread = { send: vi.fn(async () => { throw new Error("Missing Permissions"); }) }, channel = channelWith(true);
    expect(await postFullAnswers({ thread, channel, me: {}, payloads })).toBe("channel");
    expect(channel.send).toHaveBeenCalledTimes(payloads.length);
    warn.mockRestore();
  });
  it("нишката пада по средата → останалото отива в канала, без повторение (ревю на Дискорджията)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let n = 0;
    const thread = { send: vi.fn(async () => { if (++n > 1) throw new Error("Unknown Channel"); return {}; }) };
    const channel = channelWith(true);
    expect(await postFullAnswers({ thread, channel, me: {}, payloads })).toBe("channel");
    expect(thread.send.mock.calls[0][0]).toBe(payloads[0]);
    const inChannel = channel.send.mock.calls.map((c) => c[0]);
    expect(inChannel.map((m) => m.embeds)).toEqual(payloads.slice(1).map((m) => m.embeds));
    expect(inChannel[0].content).toBe(payloads[0].content); // и тук се вижда чии са
    warn.mockRestore();
  });
  it("проверката на правата хвърля → канала, без да хвърля нагоре", async () => {
    const thread = { send: vi.fn() };
    const channel = { send: vi.fn(async () => ({})), permissionsFor: vi.fn(() => { throw new Error("bad member"); }) };
    expect(await postFullAnswers({ thread, channel, me: {}, payloads })).toBe("channel");
    expect(thread.send).not.toHaveBeenCalled();
  });
  it("и каналът пада → null, без да хвърля", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const channel = { ...channelWith(true), send: vi.fn(async () => { throw new Error("Missing Access"); }) };
    await expect(postFullAnswers({ thread: null, channel, me: {}, payloads })).resolves.toBeNull();
    warn.mockRestore();
  });
  it("няма какво да се праща → null, нищо не се вика", async () => {
    const thread = { send: vi.fn() }, channel = channelWith(true);
    expect(await postFullAnswers({ thread, channel, me: {}, payloads: [] })).toBeNull();
    expect(thread.send).not.toHaveBeenCalled();
    expect(channel.send).not.toHaveBeenCalled();
  });
});

describe("А24/А25 — при подаване", () => {
  // Discord: каналът за преглед с права; `threads` — „Create Public Threads“ и „Send Messages in Threads“.
  // Бекендът връща записаната кандидатура с отговорите (POST /bot/application/submit).
  function setup({ threads = true, threadSend = vi.fn(async () => ({})), guildId = GUILD } = {}) {
    post.mockImplementation(async (_url, body) => ({ data: { id: "a1", pingRoleIds: [], answers: body.answers } }));
    patch.mockResolvedValue({ data: {} });
    const thread = { id: "th1", send: threadSend };
    const reviewMsg = { id: "m1", startThread: vi.fn(async () => thread) };
    const review = { id: "rc", type: 0, send: vi.fn(async () => reviewMsg),
      permissionsFor: vi.fn(() => ({ has: (f) => ([PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.SendMessagesInThreads].includes(f) ? threads : true) })) };
    const guild = { id: guildId, channels: { fetch: vi.fn(async () => review) }, roles: { cache: new Map() }, members: { me: {}, fetch: vi.fn(async () => null) } };
    const client = { guilds: { cache: new Map([[guildId, guild]]) }, users: { fetch: vi.fn(async () => ({ id: USER, username: "vonkata6", displayAvatarURL: () => null })) } };
    const submit = (qs, answers) => submitFormAnswers(client, { guildId, userId: USER, lang: "en", panel: null,
      form: { id: "f1", name: "Модератори", isApplication: true, reviewChannelId: "rc" }, questions: qs, answers });
    return { thread, reviewMsg, review, submit };
  }
  const descriptions = (send) => send.mock.calls.flatMap((c) => (c[0].embeds || []).map((e) => json(e).description));

  it("твърде дълга: съобщението е без отговорите, пълните отговори отиват в нишката", async () => {
    const { thread, review, submit } = setup();
    const qs = Q(5), answers = fill(qs, 1500);
    expect((await submit(qs, answers)).ok).toBe(true);
    const first = review.send.mock.calls[0][0];
    expect(JSON.stringify(first.embeds.map(json))).not.toMatch(/МАРКЕР/);
    await vi.waitFor(() => expect(descriptions(thread.send)).toEqual(qs.map((q) => answers[q.id])));
    expect(review.send).toHaveBeenCalledTimes(1);
  });
  it("потвърждението до кандидата не чака публикуването на отговорите", async () => {
    const { thread, submit } = setup({ threadSend: vi.fn(() => new Promise(() => {})) }); // Discord „виси“ (429)
    expect((await submit(Q(5), fill(Q(5), 1500))).ok).toBe(true);
    await vi.waitFor(() => expect(thread.send).toHaveBeenCalled());
  });
  it("без право за нишки → отговорите в канала, след съобщението на кандидатурата", async () => {
    const { reviewMsg, review, submit } = setup({ threads: false });
    const qs = Q(5), answers = fill(qs, 1500);
    expect((await submit(qs, answers)).ok).toBe(true);
    expect(reviewMsg.startThread).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(descriptions(review.send).filter(Boolean)).toEqual(qs.map((q) => answers[q.id])));
    expect(review.send.mock.calls[0][0].components).toBeTruthy(); // първо съобщението на кандидатурата
    expect(review.send.mock.calls[1][0].content).toContain(`<@${USER}>`); // после отговорите — с кандидата
  });
  it("езикът на сървъра стига до бележката и до заглавния ред (ревю на Дискорджията)", async () => {
    const BG = "555555555555555555"; // отделен сървър — езикът се кешира по сървър
    get.mockImplementation(async (url) => ({ data: String(url).includes(BG) ? { id: BG, language: "bg" } : null }));
    const { thread, review, submit } = setup({ guildId: BG });
    expect((await submit(Q(5), fill(Q(5), 1500))).ok).toBe(true);
    const note = answerFields(review.send.mock.calls[0][0].embeds[0]);
    expect(note.map((f) => f.name)).toEqual([t("app.review.tooLongName", "bg")]);
    await vi.waitFor(() => expect(thread.send).toHaveBeenCalled());
    expect(thread.send.mock.calls[0][0].content).toBe(t("app.review.fullAnswersHeader", "bg", { form: "Модератори", user: `<@${USER}>` }));
  });
  it("побира се → както досега: отговорите в embed-а, нищо допълнително", async () => {
    const { thread, review, submit } = setup();
    const qs = Q(2), answers = { q0: "Да", q1: "Не" };
    expect((await submit(qs, answers)).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(answerFields(review.send.mock.calls[0][0].embeds[0]).map((f) => f.value)).toEqual(["Да", "Не"]);
    expect(thread.send).not.toHaveBeenCalled();
    expect(review.send).toHaveBeenCalledTimes(1);
  });
  it("решение върху твърде дълга кандидатура: цветът и решението, причината — цялата", () => {
    const b = build(Q(12), fill(Q(12), 1500));
    const message = { embeds: b.embeds.map((e) => ({ toJSON: () => json(e) })), components: b.components.map((r) => ({ toJSON: () => json(r) })) };
    const note = "Липсва опит. ".repeat(70).trim(); // ~900 знака
    const out = decidedReviewMessage(message, "deny", { by: "mod", note, lang: "en" });
    expect(out.embeds[0].description).toContain(note);
    expect(out.embeds[0].fields).toEqual(json(b.embeds[0]).fields);
    expect(size(out.embeds[0])).toBeLessThanOrEqual(6000);
  });
});
