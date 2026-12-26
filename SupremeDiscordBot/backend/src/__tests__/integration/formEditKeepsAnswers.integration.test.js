// backend/src/__tests__/integration/formEditKeepsAnswers.integration.test.js
// 3.18.5 — „транскриптите на кандидатурите вече не показват отговорите“ (собственикът, 17.12.2026,
// снимка: всеки въпрос с „No answer“). Жив Postgres, истинските маршрути.
//
// Първопричина (доказана тук, не предположена): отговорите се пазят по ID на въпроса
// (`answers[question.id]`), а всяко „Запази“ на формата в таблото (PUT /api/forms/:sid/:fid) ТРИЕШЕ
// всички въпроси и ги създаваше наново с НОВИ ID-та — дори при смяна само на настройка (канал за
// транскрипти, роли, напомняне). Таблото праща въпросите при всеки запис. Всяка кандидатура, подадена
// преди записа, губеше връзката между отговор и въпрос: транскриптът, таблото и PDF-ът казваха
// „No answer“. Разклоненията (`branches` → ID на следващия въпрос) също сочеха към изтрити ID-та.
//
// Критерии (писани ПРЕДИ поправката):
//  Ф1. Без редакция на формата подаване → решение дава транскрипт с отговорите (шифроването при покой
//      не е причината — контролен тест).
//  Ф2. Запис на формата със същите въпроси (с техните id, както ги праща таблото) НЕ сменя ID-тата;
//      транскриптът на по-рано подадена кандидатура показва отговорите.
//  Ф3. Редакция: сменен текст на въпрос → същото ID, нов текст; махнат въпрос → изтрит; нов въпрос →
//      създаден; ред — по подадения ред.
//  Ф4. ID на въпрос от ЧУЖДА форма в payload-а не пипа онзи въпрос (създава се нов в тази форма).
//  Ф5. Разклоненията сочат към съществуващи въпроси след запис.
//  Ф6. Вече повредена кандидатура (отговори по ID-та, които ги няма) показва отговорите си в отделен
//      раздел, вместо да ги скрива — без да гадае към кой въпрос са били.
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import express from "express";
import request from "supertest";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";

process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

vi.mock("../../middleware/auth.js", () => ({
  requireAuth: (req, _res, next) => { req.user = { id: "u_admin", username: "admin" }; next(); },
  loadUser: (_req, _res, next) => next(),
  requireServerAdmin: (_req, _res, next) => next(),
  requireBotSecret: (_req, _res, next) => next(),
}));
vi.mock("../../services/botNotifier.js", () => ({
  notifyBot: vi.fn(async () => ({ ok: true })),
  notifyBotVerbose: vi.fn(async () => ({ ok: true })),
  dmUser: vi.fn(async () => ({ ok: true })),
}));
vi.mock("../../services/webhooks.js", async (orig) => ({ ...(await orig()), fireWebhooks: vi.fn(async () => undefined) }));

const forms = (await import("../../routes/forms.js")).default;
const bot = (await import("../../routes/bot.js")).default;
const { notifyBot } = await import("../../services/botNotifier.js");
const { sealAnswers } = await import("../../lib/textAtRest.js");

const app = () => {
  const a = express();
  a.use(express.json());
  a.use("/api/forms", forms);
  a.use("/api/bot", bot);
  a.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
  return a;
};

const SID = "555555555555555530";
const OTHER = "555555555555555539";
const USER = "666666666666666631";
const STAFF = "666666666666666632";
const TRANSCRIPTS = "777777777777777730";

beforeEach(async () => {
  await resetDb();
  vi.mocked(notifyBot).mockReset();
  vi.mocked(notifyBot).mockResolvedValue({ ok: true });
  await makeServer({ id: SID, plan: "premium", isPremium: true });
  await makeServer({ id: OTHER });
  await makeUser(USER);
  await makeUser(STAFF);
});
afterAll(async () => { await prisma.$disconnect(); });

const QUESTIONS = [
  { label: "Как се казваш?", type: "SHORT_TEXT", required: true },
  { label: "На колко години си?", type: "SHORT_TEXT", required: true },
  { label: "Защо искаш да влезеш?", type: "PARAGRAPH", required: true },
];

async function createForm(serverId = SID, questions = QUESTIONS) {
  const r = await request(app()).post(`/api/forms/${serverId}`).send({
    name: "Whitelist", isApplication: true, reviewChannelId: "777777777777777731", transcriptChannelId: TRANSCRIPTS, questions,
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
}

/** Каквото праща таблото при „Запази“ (FormsPage.jsx handleSubmit): целият formular, въпросите с id. */
const dashboardSave = (form, over = {}) => request(app()).put(`/api/forms/${form.serverId}/${form.id}`).send({
  name: form.name, isApplication: true, reviewChannelId: form.reviewChannelId, transcriptChannelId: form.transcriptChannelId,
  questions: form.questions.map((q) => ({ id: q.id, label: q.label, type: q.type, required: q.required, branches: q.branches || {} })),
  ...over,
});

async function submit(form, answersByIndex) {
  const answers = Object.fromEntries(form.questions.map((q, i) => [q.id, answersByIndex[i]]));
  const r = await request(app()).post("/api/bot/application/submit").send({ serverId: form.serverId, formId: form.id, userId: USER, answers });
  expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
  return r.body.application?.id || r.body.id;
}

/** Решение с бутона в Discord → транскриптът, който отива към канала (APPLICATION_TRANSCRIPT). */
async function approveAndGetTranscript(appId) {
  const r = await request(app()).post(`/api/bot/application/${appId}/review`)
    .send({ action: "approve", serverId: SID, reviewerId: STAFF, reviewerTag: "staff" });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  await new Promise((res) => setTimeout(res, 50)); // notifyBot е в динамичен import().then
  const call = vi.mocked(notifyBot).mock.calls.find(([ev]) => ev === "APPLICATION_TRANSCRIPT");
  expect(call, "няма APPLICATION_TRANSCRIPT").toBeTruthy();
  return call[1].transcript;
}

const ANSWERS = ["Иван", "24", "Обичам RP"];

describe("Ф1 — без редакция: транскриптът носи отговорите (шифроването не е причината)", () => {
  it("подаване → решение → отговорите са в транскрипта", async () => {
    const form = await createForm();
    const id = await submit(form, ANSWERS);
    const row = await prisma.application.findUnique({ where: { id } });
    expect(String(row.answers)).toMatch(/^enc1:/); // при покой — запечатани
    const tr = await approveAndGetTranscript(id);
    for (const a of ANSWERS) expect(tr).toContain(a);
    expect(tr).not.toContain("No answer");
  });
});

describe("Ф2 — запис на формата от таблото не губи отговорите", () => {
  it("смяна само на настройка: ID-тата на въпросите остават", async () => {
    const form = await createForm();
    const before = form.questions.map((q) => q.id);
    const r = await dashboardSave(form, { pingRoleIds: ["111111111111111131"] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.questions.map((q) => q.id)).toEqual(before);
  });

  it("кандидатура отпреди записа: транскриптът показва отговорите", async () => {
    const form = await createForm();
    const id = await submit(form, ANSWERS);
    expect((await dashboardSave(form, { pingRoleIds: ["111111111111111131"] })).status).toBe(200);
    const tr = await approveAndGetTranscript(id);
    for (const a of ANSWERS) expect(tr).toContain(a);
    expect(tr).not.toContain("No answer");
  });
});

describe("Ф3 — редакция на въпросите пази идентичността", () => {
  it("сменен текст → същото ID; махнат → изтрит; нов → създаден; редът — както е подаден", async () => {
    const form = await createForm();
    const [q1, q2, q3] = form.questions;
    const r = await request(app()).put(`/api/forms/${SID}/${form.id}`).send({
      questions: [
        { id: q3.id, label: q3.label, type: q3.type },
        { id: q1.id, label: "Как се казваш в играта?", type: q1.type },
        { label: "Откъде си?", type: "SHORT_TEXT" },
      ],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const qs = r.body.questions;
    expect(qs.map((q) => q.id).slice(0, 2)).toEqual([q3.id, q1.id]);
    expect(qs[1].label).toBe("Как се казваш в играта?");
    expect(qs[2].id).not.toBe(q2.id);
    expect(qs[2].label).toBe("Откъде си?");
    expect(qs.map((q) => q.order)).toEqual([0, 1, 2]);
    expect(await prisma.formQuestion.findUnique({ where: { id: q2.id } })).toBeNull();
  });

  it("кандидатура отпреди редакцията: отговорът е под въпроса, на който е даден (3.19.0, Д5)", async () => {
    const form = await createForm();
    const id = await submit(form, ANSWERS);
    const [q1, , q3] = form.questions;
    await request(app()).put(`/api/forms/${SID}/${form.id}`).send({
      questions: [{ id: q1.id, label: "Как се казваш в играта?", type: "SHORT_TEXT" }, { id: q3.id, label: q3.label, type: q3.type }],
    });
    const tr = await approveAndGetTranscript(id);
    expect(tr).toMatch(/\*\*Как се казваш\?\*\*\nИван/);
    expect(tr).not.toContain("Как се казваш в играта?");
    expect(tr).toContain("Обичам RP");
    // Отговорът на махнатия въпрос не изчезва (Ф6).
    expect(tr).toContain("24");
  });
});

describe("Ф4 — чуждо ID на въпрос не пипа чужда форма", () => {
  it("ID от формата на друг сървър → онзи въпрос е непокътнат, тук се създава нов", async () => {
    const foreign = await createForm(OTHER, [{ label: "Чужд въпрос", type: "SHORT_TEXT" }]);
    const fq = foreign.questions[0];
    const mine = await createForm();
    const r = await request(app()).put(`/api/forms/${SID}/${mine.id}`).send({
      questions: [{ id: fq.id, label: "Опит за кражба", type: "SHORT_TEXT" }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const still = await prisma.formQuestion.findUnique({ where: { id: fq.id } });
    expect(still).toMatchObject({ formId: foreign.id, label: "Чужд въпрос" });
    expect(r.body.questions).toHaveLength(1);
    expect(r.body.questions[0].id).not.toBe(fq.id);
    expect(r.body.questions[0].label).toBe("Опит за кражба");
  });
});

describe("Ф5 — разклоненията оцеляват при запис", () => {
  it("branches сочат към съществуващ въпрос и след „Запази“", async () => {
    const form = await createForm();
    const [q1, , q3] = form.questions;
    await prisma.formQuestion.update({ where: { id: q1.id }, data: { branches: { "Иван": q3.id } } });
    const fresh = (await request(app()).get(`/api/forms/${SID}/${form.id}`)).body;
    const saved = await dashboardSave(fresh);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const target = saved.body.questions[0].branches["Иван"];
    expect(saved.body.questions.map((q) => q.id)).toContain(target);
  });
});

describe("Ф6 — вече повредена кандидатура показва отговорите си", () => {
  it("отговори по несъществуващи ID-та → в раздел за променени въпроси, не „No answer“ навсякъде", async () => {
    const form = await createForm();
    const row = await prisma.application.create({
      data: {
        serverId: SID, formId: form.id, userId: USER, status: "PENDING",
        answers: sealAnswers({ cold_q1: "Иван", cold_q2: "24", cold_q3: "Обичам RP" }),
      },
    });
    const tr = await approveAndGetTranscript(row.id);
    for (const a of ANSWERS) expect(tr).toContain(a);
    expect(tr).toMatch(/Answers to questions that were changed or removed/);
  });
});
