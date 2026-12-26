// backend/src/__tests__/integration/audit319.integration.test.js
// 3.19.0 — поправките от одита (docs/AUDIT_319_SPEC.md). Жив Postgres, истинските маршрути; мокнати са
// само входът и мостът към бота. Писани ПРЕДИ поправката.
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
  sendTicketReply: vi.fn(async () => ({ ok: true })),
  dmUser: vi.fn(async () => ({ ok: true })),
}));
vi.mock("../../services/webhooks.js", async (orig) => ({ ...(await orig()), fireWebhooks: vi.fn(async () => undefined) }));

const forms = (await import("../../routes/forms.js")).default;
const bot = (await import("../../routes/bot.js")).default;
const tickets = (await import("../../routes/tickets.js")).default;
const applications = (await import("../../routes/applications.js")).default;
const archive = (await import("../../routes/archive.js")).default;
const { notifyBot } = await import("../../services/botNotifier.js");
const { sealAnswers, sealText, openText } = await import("../../lib/textAtRest.js");
const { openTranscript, sealTranscript } = await import("../../lib/transcriptAtRest.js");
const { eraseDiscordUser } = await import("../../lib/dsr.js");
const { restoreLostPremiumTranscripts } = await import("../../lib/transcriptRestore.js");

const app = () => {
  const a = express();
  a.use(express.json());
  a.use("/api/forms", forms);
  a.use("/api/bot", bot);
  a.use("/api/tickets", tickets);
  a.use("/api/applications", applications);
  a.use("/archive", archive);
  a.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
  return a;
};

const SID = "555555555555555540";
const FREE = "555555555555555541";
const USER = "666666666666666641";
const STAFF = "666666666666666642";

// Всичко, което един ред в users може да издаде. Търси се в ЦЕЛИЯ отговор като текст.
const SECRETS = {
  email: "taen.imeil@example.test",
  adminNote: "БЕЛЕЖКА-САМО-ЗА-ЕКИПА",
  blacklistReason: "ПРИЧИНА-ЧЕРЕН-СПИСЪК",
  mfaSecret: "MFA-TAINA-XYZ",
  mfaBackupCodes: "MFA-KODOVE-XYZ",
};

async function secretUser(id) {
  await prisma.user.upsert({ where: { id }, create: { id, username: `name_${id.slice(-2)}`, ...SECRETS }, update: SECRETS });
}

beforeEach(async () => {
  await resetDb();
  vi.mocked(notifyBot).mockReset();
  vi.mocked(notifyBot).mockResolvedValue({ ok: true });
  await makeServer({ id: SID, plan: "premium", isPremium: true, archiveRetentionDays: null });
  await makeServer({ id: FREE });
  await secretUser(USER);
  await secretUser(STAFF);
  await makeUser("u_admin");
});
afterAll(async () => { await prisma.$disconnect(); });

const QUESTIONS = [
  { label: "Как се казваш?", type: "SHORT_TEXT", required: true },
  { label: "На колко години си?", type: "SHORT_TEXT", required: true },
];
const ANSWERS = ["Иван Петров", "двадесет и четири"];

async function createForm(serverId = SID, questions = QUESTIONS, over = {}) {
  const r = await request(app()).post(`/api/forms/${serverId}`).send({
    name: "Whitelist", isApplication: true, transcriptChannelId: "777777777777777741", questions, ...over,
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
}
async function submit(form, values = ANSWERS) {
  const answers = Object.fromEntries(form.questions.map((q, i) => [q.id, values[i]]));
  const r = await request(app()).post("/api/bot/application/submit").send({ serverId: form.serverId, formId: form.id, userId: USER, answers });
  expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
  return r.body.application?.id || r.body.id;
}
const save = (form, questions, over = {}) => request(app()).put(`/api/forms/${form.serverId}/${form.id}`).send({ name: form.name, questions, ...over });

async function linkedTicket(applicationId, over = {}) {
  return prisma.ticket.create({
    data: {
      serverId: SID, creatorId: USER, assigneeId: STAFF, applicationId, number: 7, channelId: "888888888888888840",
      messages: { create: [{ authorId: USER, authorTag: "name_41", content: sealText("здравейте") }] },
      ...over,
    },
  });
}
const htmlOf = async (id) => openTranscript((await prisma.ticket.findUnique({ where: { id } })).archiveHtml);
const leaks = (body) => {
  const text = JSON.stringify(body);
  return [
    ...Object.entries(SECRETS).filter(([, v]) => text.includes(v)).map(([k]) => k),
    ...["mfaSecret", "adminNote", "blacklistReason", "email", "archiveHtml", "archiveToken"].filter((k) => text.includes(`"${k}"`)),
  ];
};

describe("Д1 — отговорите на API не носят чужди лични данни", () => {
  it("детайл на тикет: създател и отговорник само с id, username, avatar", async () => {
    const t = await linkedTicket(null, { archiveHtml: sealTranscript("<p>x</p>"), archiveToken: "ТОКЕН-АРХИВ" });
    const r = await request(app()).get(`/api/tickets/${SID}/${t.id}`);
    expect(r.status).toBe(200);
    expect(leaks(r.body)).toEqual([]);
    expect(Object.keys(r.body.creator).sort()).toEqual(["avatar", "id", "username"]);
    expect(Object.keys(r.body.assignee).sort()).toEqual(["avatar", "id", "username"]);
    expect(r.body.messages[0].content).toBe("здравейте"); // съдържанието остава
  });

  it("списък с тикети: без HTML на архива и без токена му", async () => {
    await linkedTicket(null, { archiveHtml: sealTranscript("<p>x</p>"), archiveToken: "ТОКЕН-АРХИВ", archiveUrl: "x", archiveTokenExpiresAt: new Date(Date.now() + 864e5) });
    const r = await request(app()).get(`/api/tickets/${SID}`);
    expect(r.status).toBe(200);
    expect(leaks(r.body)).toEqual([]);
    expect(r.body.tickets[0]).toMatchObject({ number: 7, archiveUrl: expect.stringMatching(/^\/archive\/ticket\/.+\?t=/), creator: { id: USER } });
  });

  it("детайл на кандидатура: кандидатът само с id, username, avatar; тикетът без архива", async () => {
    const id = await submit(await createForm());
    await linkedTicket(id, { archiveHtml: sealTranscript("<p>x</p>"), archiveToken: "ТОКЕН-АРХИВ" });
    const r = await request(app()).get(`/api/applications/${SID}/${id}`);
    expect(r.status).toBe(200);
    expect(leaks(r.body)).toEqual([]);
    expect(Object.keys(r.body.user).sort()).toEqual(["avatar", "id", "username"]);
    expect(r.body.ticket.channelId).toBe("888888888888888840"); // таблото показва канала
  });

  it("маршрутите за бота: кандидатура, поемане, затваряне, приоритет", async () => {
    const id = await submit(await createForm());
    const t = await linkedTicket(id, { archiveToken: "ТОКЕН-АРХИВ", archiveHtml: sealTranscript("<p>x</p>") });
    const got = await request(app()).get(`/api/bot/application/${id}`);
    expect(got.status).toBe(200);
    expect(leaks(got.body)).toEqual([]);
    expect(got.body.user).toMatchObject({ id: USER });
    const pr = await request(app()).patch(`/api/bot/ticket/${t.id}/priority`).send({ priority: "HIGH", serverId: SID });
    expect(pr.status, JSON.stringify(pr.body)).toBe(200);
    expect(leaks(pr.body)).toEqual([]);
    const cl = await request(app()).post(`/api/bot/ticket/${t.id}/close`).send({ closedById: STAFF, serverId: SID });
    expect(cl.status, JSON.stringify(cl.body)).toBe(200);
    expect(leaks(cl.body)).toEqual([]);
    expect(JSON.stringify(cl.body)).not.toContain("Иван Петров"); // отговорите не пътуват към бота
  });
});

describe("Д2 — формата се записва на безплатен сървър", () => {
  // Каквото праща таблото за нова форма със стойностите по подразбиране.
  const DEFAULTS = {
    acceptRoleIds: [], denyRoleIds: [], removeRoleIds: [], managerRoleIds: [], pingRoleIds: [],
    acceptMessage: "", denyMessage: "", cooldownSeconds: 0, maxSubmissions: null, closed: false,
  };
  const q = (over = {}) => [{ label: "Въпрос", type: "SHORT_TEXT", required: true, branches: {}, ...over }];

  it("Д2.1: създаване и обновяване със стойностите по подразбиране", async () => {
    const f = await createForm(FREE, q(), DEFAULTS);
    const r = await save(f, f.questions.map((x) => ({ id: x.id, label: "Нов текст", type: x.type, branches: {} })), DEFAULTS);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.questions[0].label).toBe("Нов текст");
  });

  it.each([
    ["изчакване", { cooldownSeconds: 300 }, q()],
    ["таван", { maxSubmissions: 1 }, q()],
    ["роля при одобрение", { acceptRoleIds: ["1"] }, q()],
    ["regex", {}, q({ validationRegex: "^\\d+$" })],
  ])("Д2.2: истинска премиум стойност (%s) → 403", async (_n, over, questions) => {
    const r = await request(app()).post(`/api/forms/${FREE}`).send({ name: "Ф", questions, ...DEFAULTS, ...over });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("PREMIUM_REQUIRED");
  });

  it("Д2.3: свален от Premium записва формата си; старите стойности остават; нова се отказва", async () => {
    const f = await createForm(SID, q({ validationRegex: "^\\d+$", validationMessage: "Само цифри" }), { ...DEFAULTS, cooldownSeconds: 600, acceptMessage: "Добре дошъл" });
    await prisma.server.update({ where: { id: SID }, data: { plan: "free", isPremium: false } });
    const same = f.questions.map((x) => ({ id: x.id, label: "Сменен", type: x.type, branches: {}, validationRegex: x.validationRegex, validationMessage: x.validationMessage }));
    const ok = await save(f, same, { ...DEFAULTS, cooldownSeconds: 600, acceptMessage: "Добре дошъл" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body).toMatchObject({ cooldownSeconds: 600, acceptMessage: "Добре дошъл" });
    expect(ok.body.questions[0]).toMatchObject({ label: "Сменен", validationRegex: "^\\d+$" });

    const more = await save(f, same, { cooldownSeconds: 900 });
    expect(more.status).toBe(403);
    const rx = await save(f, [{ ...same[0], validationRegex: "^[a-z]+$" }]);
    expect(rx.status).toBe(403);
    // Изключването е позволено винаги.
    const off = await save(f, [{ ...same[0], validationRegex: "", validationMessage: "" }], { ...DEFAULTS, cooldownSeconds: 0 });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(off.body.cooldownSeconds).toBe(0);
    expect(off.body.questions[0].validationRegex).toBeNull();
  });
});

describe("Д4 — /privacy delete в пълен обхват", () => {
  it("чисти коментара към оценката и причината за затваряне, само на този човек", async () => {
    const mine = await linkedTicket(null, { status: "CLOSED", feedbackComment: sealText("МОЯТ-КОМЕНТАР"), closeReason: sealText("МОЯТА-ПРИЧИНА"), feedbackRating: 4 });
    const other = await linkedTicket(null, { creatorId: STAFF, status: "CLOSED", feedbackComment: sealText("ЧУЖД") });
    const r = await eraseDiscordUser(USER, { scope: "full", via: "bot" });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const a = await prisma.ticket.findUnique({ where: { id: mine.id } });
    expect(openText(a.feedbackComment)).toBeNull();
    expect(openText(a.closeReason)).toBeNull();
    expect(a.feedbackRating).toBe(4); // оценката е число без текст — остава за статистиката на сървъра
    expect(openText((await prisma.ticket.findUnique({ where: { id: other.id } })).feedbackComment)).toBe("ЧУЖД");
  });

  it("identity не пипа съдържанието (без промяна)", async () => {
    const t = await linkedTicket(null, { status: "CLOSED", feedbackComment: sealText("МОЯТ-КОМЕНТАР") });
    await eraseDiscordUser(USER, { scope: "identity", via: "bot" });
    expect(openText((await prisma.ticket.findUnique({ where: { id: t.id } })).feedbackComment)).toBe("МОЯТ-КОМЕНТАР");
  });

  it("транскриптът на тикет с моята кандидатура, отворен от друг, също губи отговорите ми", async () => {
    const id = await submit(await createForm());
    const t = await linkedTicket(id, { creatorId: STAFF, messages: { create: [{ authorId: STAFF, authorTag: "s", content: sealText("ок") }] } });
    await request(app()).post(`/api/bot/ticket/${t.id}/close`).send({ closedById: STAFF, serverId: SID });
    expect(await htmlOf(t.id)).toContain("Иван Петров");
    await eraseDiscordUser(USER, { scope: "full", via: "bot" });
    expect(await htmlOf(t.id)).not.toContain("Иван Петров");
  });
});

describe("Д5 — отговорите стоят под въпроса, на който са дадени", () => {
  async function transcriptAfter(change) {
    const form = await createForm();
    const id = await submit(form);
    await change(form, id);
    const r = await request(app()).post(`/api/bot/application/${id}/review`).send({ action: "approve", serverId: SID, reviewerId: STAFF, reviewerTag: "s" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    await new Promise((res) => setTimeout(res, 50));
    const call = vi.mocked(notifyBot).mock.calls.find(([ev]) => ev === "APPLICATION_TRANSCRIPT");
    return { id, transcript: call[1].transcript };
  }
  const asSent = (form) => form.questions.map((x) => ({ id: x.id, label: x.label, type: x.type }));

  it("Д5.1: кандидатурата пази ID, текст и ред на въпросите", async () => {
    const form = await createForm();
    const row = await prisma.application.findUnique({ where: { id: await submit(form) } });
    expect(row.questionSnapshot).toEqual(form.questions.map((x) => ({ id: x.id, label: x.label })));
  });

  it("Д5.2: сменен текст на въпрос не сменя подадената кандидатура", async () => {
    const { id, transcript } = await transcriptAfter(async (form) => {
      const [a, b] = asSent(form);
      expect((await save(form, [{ ...a, label: "Любим цвят?" }, b])).status).toBe(200);
    });
    expect(transcript).toContain("**Как се казваш?**\nИван Петров");
    expect(transcript).not.toContain("Любим цвят?");
    const got = await request(app()).get(`/api/applications/${SID}/${id}`);
    expect(got.body.questionSnapshot[0].label).toBe("Как се казваш?");
  });

  it("Д5.2: изтрит и разместен въпрос — отговорите остават с въпросите си, в реда на подаване", async () => {
    const { transcript } = await transcriptAfter(async (form) => {
      const [, b] = asSent(form);
      expect((await save(form, [{ label: "Съвсем нов" }, b])).status).toBe(200);
    });
    expect(transcript).toBe("**Как се казваш?**\nИван Петров\n\n**На колко години си?**\nдвадесет и четири");
  });

  it("Д5.3: кандидатура без снимка се показва по текущите въпроси, както досега", async () => {
    const { transcript } = await transcriptAfter(async (_f, id) => {
      await prisma.$executeRaw`UPDATE applications SET "questionSnapshot" = NULL WHERE id = ${id}`;
    });
    expect(transcript).toContain("**Как се казваш?**\nИван Петров");
  });
});

describe("Д6/Д12.1 — HTML архивът носи отговорите и бранда по всеки път", () => {
  const paths = {
    "затваряне от бота": async (t) => {
      const r = await request(app()).post(`/api/bot/ticket/${t.id}/close`).send({ closedById: STAFF, serverId: SID });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    },
    "/transcript от бота": async (t) => {
      await prisma.ticket.update({ where: { id: t.id }, data: { status: "CLOSED" } });
      const r = await request(app()).post(`/api/bot/ticket/${t.id}/transcript`).send({ serverId: SID });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    },
    "изтриване от бота": async (t) => {
      const r = await request(app()).post(`/api/bot/ticket/${t.id}/delete`).send({ deleterId: STAFF, serverId: SID });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    },
    "първо отваряне на архива": async (t) => {
      await prisma.ticket.update({ where: { id: t.id }, data: { status: "CLOSED", archiveToken: "a".repeat(48), archiveTokenExpiresAt: new Date(Date.now() + 864e5) } });
      const r = await request(app()).get(`/archive/ticket/${t.id}?t=${"a".repeat(48)}`);
      expect(r.status, r.text.slice(0, 200)).toBe(200);
    },
    "нощното възстановяване": async (t) => {
      await prisma.ticket.update({ where: { id: t.id }, data: { status: "CLOSED" } });
      expect((await restoreLostPremiumTranscripts()).restored).toBe(1);
    },
  };
  it.each(Object.keys(paths))("%s", async (name) => {
    await prisma.server.update({ where: { id: SID }, data: { customBotName: "БРАНД-БОТ" } });
    const t = await linkedTicket(await submit(await createForm()));
    await paths[name](t);
    const html = await htmlOf(t.id);
    expect(html).toContain("Application answers");
    expect(html).toContain("Как се казваш?");
    expect(html).toContain("Иван Петров");
    expect(html).toContain("БРАНД-БОТ");
    expect(html).not.toContain("Generated by <strong");
  });

  it("DSR регенерирането пази чуждата кандидатура", async () => {
    await makeUser("666666666666666643");
    const t = await linkedTicket(await submit(await createForm()), { assigneeId: "666666666666666643", status: "CLOSED", archiveHtml: sealTranscript("<p>стар</p>") });
    await eraseDiscordUser("666666666666666643", { scope: "identity", via: "bot" });
    expect(await htmlOf(t.id)).toContain("Иван Петров");
  });

  it("изтрита кандидатура или форма не оставя отговорите в архива", async () => {
    const form = await createForm();
    const id = await submit(form);
    const t = await linkedTicket(id);
    await paths["затваряне от бота"](t);
    expect(await htmlOf(t.id)).toContain("Иван Петров");
    expect((await request(app()).delete(`/api/applications/${SID}/${id}`)).status).toBe(200);
    const row = await prisma.ticket.findUnique({ where: { id: t.id } });
    expect(row.applicationId).toBeNull();
    expect(row.archiveHtml ? openTranscript(row.archiveHtml) : "").not.toContain("Иван Петров");
    // Архивът се отваря пак — със съобщенията, без отговорите.
    const token = new URL(row.archiveUrl, "http://x").searchParams.get("t");
    const again = await request(app()).get(`/archive/ticket/${t.id}?t=${token}`);
    expect(again.status).toBe(200);
    expect(again.text).toContain("здравейте");
    expect(again.text).not.toContain("Иван Петров");

    const id2 = await submit(form);
    const t2 = await linkedTicket(id2, { channelId: "888888888888888849" });
    await paths["затваряне от бота"](t2);
    expect((await request(app()).delete(`/api/forms/${SID}/${form.id}?force=true`)).status).toBe(200);
    const row2 = await prisma.ticket.findUnique({ where: { id: t2.id } });
    expect(row2.archiveHtml ? openTranscript(row2.archiveHtml) : "").not.toContain("Иван Петров");
  });

  it("изчистен от срока архив не се връща при изтриване на кандидатурата", async () => {
    const { RETENTION_MARKER_PREFIX } = await import("../../lib/transcriptAtRest.js");
    const id = await submit(await createForm());
    const t = await linkedTicket(id, { status: "CLOSED", archiveHtml: `${RETENTION_MARKER_PREFIX} x -->` });
    await request(app()).delete(`/api/applications/${SID}/${id}`);
    expect((await prisma.ticket.findUnique({ where: { id: t.id } })).archiveHtml).toBe(`${RETENTION_MARKER_PREFIX} x -->`);
  });
});

describe("запечатването остава", () => {
  it("отговорите при покой са шифротекст, снимката носи само текста на въпросите", async () => {
    const row = await prisma.application.findUnique({ where: { id: await submit(await createForm()) } });
    expect(String(row.answers)).toMatch(/^enc1:/);
    expect(JSON.stringify(row.questionSnapshot)).not.toContain("Иван");
    expect(sealAnswers({ a: 1 })).toMatch(/^enc1:/);
  });
});

describe("Лимитът на панела при едновременни натискания", () => {
  it("5 заявки наведнъж при таван 1 за панела → един тикет, останалите PANEL_LIMIT_REACHED", async () => {
    const panel = await prisma.panel.create({ data: { serverId: SID, name: "Support", title: "Support", maxOpenPerUser: 10, maxOpenPerUserPanel: 1 } });
    const open = (i) => request(app()).post("/api/bot/ticket/create")
      .send({ serverId: SID, panelId: panel.id, creatorId: USER, channelId: `88888888888888884${i}` });
    const all = await Promise.all([0, 1, 2, 3, 4].map(open));
    expect(all.filter((r) => r.status === 200)).toHaveLength(1);
    for (const r of all.filter((x) => x.status !== 200)) {
      expect(r.status).toBe(429);
      expect(r.body).toMatchObject({ code: "PANEL_LIMIT_REACHED", max: 1 });
    }
    expect(await prisma.ticket.count({ where: { serverId: SID, creatorId: USER } })).toBe(1);
  });
});
