// 3.19.0 (Д15) — разклоненията и шаблоните през истинските маршрути срещу жив Postgres.
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import express from "express";
import request from "supertest";
import { prisma, resetDb, makeServer } from "./db.js";

vi.mock("../../middleware/auth.js", () => ({
  requireAuth: (req, _res, next) => { req.user = { id: "u_admin" }; next(); },
  loadUser: (_req, _res, next) => next(),
  requireServerAdmin: (_req, _res, next) => next(),
}));
vi.mock("../../services/botNotifier.js", () => ({ notifyBot: vi.fn(), notifyBotVerbose: vi.fn() }));
const forms = (await import("../../routes/forms.js")).default;
const app = express().use(express.json()).use("/api/forms", forms).use((e, _q, r, _n) => r.status(500).json({ error: e.message }));

const SID = "555555555555555550";
const post = (questions) => request(app).post(`/api/forms/${SID}`).send({ name: "Ф", questions });
const put = (f, questions) => request(app).put(`/api/forms/${SID}/${f.id}`).send({ questions });
const sel = (o = {}) => ({ label: "Имаш ли опит?", type: "SELECT", choices: ["Да", "Не"], ...o });
const text = (label, o = {}) => ({ label, type: "SHORT_TEXT", ...o });
const sent = (f) => f.questions.map((q) => ({ id: q.id, label: q.label, type: q.type, choices: q.choices, branches: q.branches, validationRegex: q.validationRegex }));

beforeEach(async () => { await resetDb(); await makeServer({ id: SID, plan: "premium", isPremium: true }); });
afterAll(async () => { await prisma.$disconnect(); });

describe("Д15 — разклонения", () => {
  it("Д15.3: нова форма — разклонение към нов въпрос се записва с истинското му ID", async () => {
    const r = await post([sel({ branches: { Не: "t3" } }), text("Къде?"), text("Защо не?", { tempId: "t3" })]);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.questions[0].branches).toEqual({ Не: r.body.questions[2].id });
  });
  it("Д15.3: редакция — към току-що добавен въпрос", async () => {
    const f = (await post([sel(), text("Къде?")])).body;
    const [a, b] = sent(f);
    const r = await put(f, [{ ...a, branches: { Да: b.id, Не: "нов" } }, b, text("Защо не?", { tempId: "нов" })]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.questions[0].branches).toEqual({ Да: b.id, Не: r.body.questions[2].id });
  });
  it("Д15.2: нагоре → 400 с номера на въпроса; нищо не е записано", async () => {
    const f = (await post([sel(), text("Къде?")])).body;
    const [a, b] = sent(f);
    const r = await put(f, [b, { ...a, label: "Сменен", branches: { Да: b.id } }]);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "INVALID_BRANCH", question: 1 });
    expect((await prisma.formQuestion.findUnique({ where: { id: a.id } })).label).toBe("Имаш ли опит?");
  });
  it("Д15.4: изтрит въпрос и махната опция не оставят висящо разклонение", async () => {
    const f = (await post([sel({ branches: { Да: "x", Не: "y" } }), text("Х", { tempId: "x" }), text("Y", { tempId: "y" })])).body;
    const [a, x] = sent(f);
    const r = await put(f, [{ ...a, choices: ["Да", "Може би"] }, x]);
    expect(r.body.questions[0].branches).toEqual({ Да: x.id });
  });
  it("Д15.2: въпрос от чужда форма не става цел", async () => {
    const other = (await post([text("Чужд")])).body;
    const f = (await post([sel(), text("Къде?")])).body;
    const [a, b] = sent(f);
    const r = await put(f, [{ ...a, branches: { Да: other.questions[0].id } }, b]);
    expect(r.status).toBe(200);
    expect(r.body.questions[0].branches).toEqual({});
  });
  it("Д15.7: форма без промяна по разклоненията ги пази", async () => {
    const f = (await post([sel({ branches: { Не: "t3" } }), text("Къде?"), text("Защо не?", { tempId: "t3" })])).body;
    const r = await put(f, sent(f));
    expect(r.body.questions.map((q) => q.branches)).toEqual(f.questions.map((q) => q.branches));
    expect(r.body.questions[0].branches).toEqual({ Не: f.questions[2].id });
  });
});

describe("Д15.5 — шаблон за проверка", () => {
  it.each([["счупен", "(", "INVALID_REGEX"], ["опасен", "(a+)+$", "UNSAFE_REGEX"]])("%s → 400 с номера на въпроса", async (_n, validationRegex, code) => {
    const r = await post([text("Име"), text("Код", { validationRegex })]);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code, question: 1 });
  });
  it("заварен счупен шаблон, който не е пипан, не спира записа", async () => {
    const f = (await post([text("Код")])).body;
    await prisma.formQuestion.update({ where: { id: f.questions[0].id }, data: { validationRegex: "(a+)+$" } });
    const r = await put(f, [{ id: f.questions[0].id, label: "Нов", type: "SHORT_TEXT", validationRegex: "(a+)+$" }]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  });
});
