// backend/src/__tests__/integration/review319.integration.test.js
// 3.19.0 — находките от ревюто на промяната (docs/AUDIT_319_SPEC.md, Д18). Жив Postgres: повечето са
// състезания и условия в базата, които мокът не вижда. Писани ПРЕДИ поправката.
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import express from "express";
import request from "supertest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";

process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

vi.mock("../../middleware/auth.js", () => {
  const pass = (_req, _res, next) => next();
  return {
    requireAuth: (req, _res, next) => { req.user = { id: "u_admin", username: "admin", globalRole: "MAIN_OWNER" }; next(); },
    loadUser: pass, requireServerAdmin: pass, requireBotSecret: pass, requireMainOwner: pass, requireSuperUser: pass,
  };
});
vi.mock("../../middleware/mfa.js", async (orig) => ({ ...(await orig()), requireMfa: (_q, _s, n) => n(), requireFreshMfa: () => (_q, _s, n) => n() }));
vi.mock("../../services/botNotifier.js", () => ({
  notifyBot: vi.fn(async () => ({ ok: true })), notifyBotVerbose: vi.fn(async () => ({ ok: true })),
  sendTicketReply: vi.fn(async () => ({ ok: true })), dmUser: vi.fn(async () => ({ ok: true })), reconcileWhitelabel: vi.fn(async () => undefined),
}));
vi.mock("../../services/webhooks.js", async (orig) => ({ ...(await orig()), fireWebhooks: vi.fn(async () => undefined) }));
vi.mock("../../utils/archive.js", async (orig) => {
  const real = await orig();
  return { ...real, generateHtmlTranscript: vi.fn(real.generateHtmlTranscript) };
});
// Чистенето чете `prisma` от lib/ — следим същия клиент.
const lib = (await import("../../lib/prisma.js")).prisma;
const forms = (await import("../../routes/forms.js")).default;
const applications = (await import("../../routes/applications.js")).default;
const adminManage = (await import("../../routes/adminManage.js")).default;
const { generateHtmlTranscript } = await import("../../utils/archive.js");
const { sealAnswers } = await import("../../lib/textAtRest.js");
const { openTranscript, sealTranscript } = await import("../../lib/transcriptAtRest.js");
const { withTranscriptLock } = await import("../../lib/transcriptLock.js");
const { eraseDiscordUser } = await import("../../lib/dsr.js");
const { runRetentionJob } = await import("../../jobs/dataRetention.js");

const app = () => {
  const a = express().use(express.json());
  a.use((req, _res, next) => { req.user = { id: "u_admin", username: "admin", globalRole: "MAIN_OWNER" }; next(); });
  a.use("/api/forms", forms);
  a.use("/api/applications", applications);
  a.use("/api/admin", adminManage);
  a.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
  return a;
};

const SID = "555555555555555560";
const OTHER = "555555555555555561";
const USER = "666666666666666661";
const DAY = 86400_000;
const ago = (d) => new Date(Date.now() - d * DAY);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.mocked(generateHtmlTranscript).mockReset();
  vi.mocked(generateHtmlTranscript).mockImplementation((await vi.importActual("../../utils/archive.js")).generateHtmlTranscript);
  await resetDb();
  await makeServer({ id: SID });
  await makeUser(USER);
  await makeUser("u_admin");
});
afterAll(async () => { await prisma.$disconnect(); await lib.$disconnect(); });

const makeForm = (n = 1, serverId = SID) => prisma.form.create({
  data: { serverId, name: "Ф", isApplication: true, questions: { create: Array.from({ length: n }, (_, i) => ({ label: `В${i + 1}`, type: "SHORT_TEXT", order: i })) } },
  include: { questions: { orderBy: { order: "asc" } } },
});
async function applied(form, { status = "PENDING", over = {}, serverId = SID } = {}) {
  const a = await prisma.application.create({ data: { serverId, formId: form.id, userId: USER, status, answers: sealAnswers({ [form.questions[0].id]: "ТАЕН ОТГОВОР" }) } });
  const t = await prisma.ticket.create({
    data: { serverId, creatorId: USER, applicationId: a.id, number: Math.floor(Math.random() * 1e6), channelId: `8${Math.random().toString().slice(2, 19)}`, status: "CLOSED", ...over },
  });
  return { a, t };
}

describe("Д18.1 — изтриване, докато архивът се прави в същия момент", () => {
  const HTML = "<html>ТАЕН ОТГОВОР</html>";
  /** Път, който вече е прочел отговорите и записва архива чак след като изтриването е тръгнало. */
  function archivingNow(ticketId) {
    let started;
    const ready = new Promise((r) => { started = r; });
    const done = withTranscriptLock(async (tx) => {
      started();
      await sleep(500);
      await tx.ticket.updateMany({ where: { id: ticketId, archiveHtml: null }, data: { archiveHtml: sealTranscript(HTML) } });
    });
    return { ready, done };
  }
  const clean = async (id) => {
    const row = await prisma.ticket.findUnique({ where: { id } });
    expect(row.applicationId).toBeNull();
    expect(row.archiveHtml && openTranscript(row.archiveHtml)).toBeNull();
  };

  it.each([
    ["кандидатура", (a) => request(app()).delete(`/api/applications/${SID}/${a.id}`)],
    ["масово", () => request(app()).post(`/api/applications/${SID}/bulk-delete`).send({ status: "PENDING" })],
    ["форма", (a) => request(app()).delete(`/api/forms/${SID}/${a.formId}?force=true`)],
  ])("%s: архивът не остава с отговорите", async (_n, remove) => {
    const { a, t } = await applied(await makeForm());
    const { ready, done } = archivingNow(t.id);
    await ready;
    const [r] = await Promise.all([remove(a), done]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    await clean(t.id);
  });

  it("отказано изтриване на форма (409) не пипа нито връзките, нито архивите", async () => {
    const f = await makeForm();
    const { a, t } = await applied(f, { over: { archiveHtml: sealTranscript(HTML) } });
    for (const refuse of [
      () => request(app()).delete(`/api/forms/${SID}/${f.id}`),
      () => request(app()).delete(`/api/admin/support/forms/${f.id}?confirm=true`).send({ reason: "по заявка" }),
    ]) {
      expect((await refuse()).status).toBe(409);
      const row = await prisma.ticket.findUnique({ where: { id: t.id } });
      expect(row.applicationId).toBe(a.id);
      expect(openTranscript(row.archiveHtml)).toBe(HTML);
    }
  });

  it("статусът се сменя по време на масово изтриване → или е изтрита с чист архив, или е недокосната", async () => {
    const f = await makeForm();
    await applied(f, { status: "DENIED" });
    const late = await applied(f, { over: { archiveHtml: sealTranscript(HTML) } });
    const real = lib.$transaction.bind(lib);
    // Друг проверяващ отказва втората кандидатура точно преди самото триене.
    vi.spyOn(lib, "$transaction").mockImplementationOnce((fn, opts) => real((tx) => fn(new Proxy(tx, {
      get: (target, key) => (key !== "application" ? target[key] : new Proxy(target.application, {
        get: (model, op) => (op !== "deleteMany" ? model[op] : async (args) => {
          await prisma.application.update({ where: { id: late.a.id }, data: { status: "DENIED" } });
          return model.deleteMany(args);
        }),
      })),
    })), opts));
    const r = await request(app()).post(`/api/applications/${SID}/bulk-delete`).send({ status: "DENIED" });
    expect(r.body).toEqual({ deleted: 1 });
    const row = await prisma.ticket.findUnique({ where: { id: late.t.id } });
    expect(row.applicationId).toBe(late.a.id);
    expect(openTranscript(row.archiveHtml)).toBe(HTML);
  });

  it("заключалката е заета твърде дълго → 503 и нищо не е изтрито", async () => {
    const { a } = await applied(await makeForm());
    let release;
    const held = withTranscriptLock(() => new Promise((r) => { release = r; }));
    await sleep(100);
    const r = await request(app()).delete(`/api/applications/${SID}/${a.id}`);
    release();
    await held;
    expect(r.status).toBe(503);
    expect(r.body.code).toBe("BUSY");
    expect(await prisma.application.count()).toBe(1);
  }, 15_000);
});

describe("Д18.2 — /privacy delete не оставя стар архив и казва какво не е успяло", () => {
  it("провал при правенето наново → архивът се маха и се брои", async () => {
    const { t } = await applied(await makeForm(), { over: { archiveHtml: sealTranscript("ТАЕН ОТГОВОР") } });
    vi.mocked(generateHtmlTranscript).mockImplementation(() => { throw new Error("срив"); });
    const r = await eraseDiscordUser(USER, { scope: "full", via: "test" });
    expect(r.ok).toBe(true);
    expect(r.counts).toMatchObject({ transcriptsRegenerated: 0, transcriptsCleared: 1, transcriptsFailed: 0 });
    expect((await prisma.ticket.findUnique({ where: { id: t.id } })).archiveHtml).toBeNull();
  });
});

describe("Д18.3 — бележките на екипа и блокирането след /privacy delete", () => {
  const NOTE = { adminNote: "Бележка за човека", isBlacklisted: true, blacklistReason: "Спам", blacklistedAt: ago(5) };
  const erase = async (data) => {
    await prisma.user.update({ where: { id: USER }, data });
    expect((await eraseDiscordUser(USER, { scope: "identity", via: "test" })).ok).toBe(true);
    return prisma.user.findUnique({ where: { id: USER } });
  };
  it("бележката се трие винаги; активното блокиране остава с причината си", async () => {
    expect(await erase(NOTE)).toMatchObject({ adminNote: null, isBlacklisted: true, blacklistReason: "Спам" });
    expect(await erase({ ...NOTE, blacklistedUntil: new Date(Date.now() + DAY) })).toMatchObject({ isBlacklisted: true, blacklistReason: "Спам" });
  });
  it("изтекло блокиране се маха цялото — и при искане, и от нощната задача", async () => {
    const off = { isBlacklisted: false, blacklistReason: null, blacklistedAt: null, blacklistedUntil: null };
    expect(await erase({ ...NOTE, blacklistedUntil: ago(1) })).toMatchObject(off);
    await prisma.user.update({ where: { id: USER }, data: { ...NOTE, blacklistedUntil: ago(1) } });
    await runRetentionJob();
    expect(await prisma.user.findUnique({ where: { id: USER } })).toMatchObject(off);
  });
});

describe("Д18.4 — чистенето проверява сървъра пак, точно преди да трие", () => {
  const gone = { botRemovedAt: ago(40) };
  beforeEach(async () => {
    await prisma.server.update({ where: { id: SID }, data: gone });
    await makeServer({ id: OTHER, ...gone });
    await makeForm(1, SID);
    await makeForm(1, OTHER);
  });
  const formsLeft = async () => (await prisma.form.findMany({ select: { serverId: true } })).map((f) => f.serverId).sort();
  /** Нещо става точно преди първата транзакция на чистенето. */
  const beforeFirst = (fn) => {
    const real = lib.$transaction.bind(lib);
    let first = true;
    vi.spyOn(lib, "$transaction").mockImplementation(async (...args) => {
      if (first) { first = false; await fn(); }
      return real(...args);
    });
  };

  it("клиентът връща бота или плаща междувременно → данните му остават", async () => {
    beforeFirst(async () => {
      await prisma.server.update({ where: { id: SID }, data: { botRemovedAt: null } });
      await prisma.server.update({ where: { id: OTHER }, data: { plan: "premium", isPremium: true } });
    });
    await runRetentionJob();
    expect(await formsLeft()).toEqual([SID, OTHER]);
  });
  it("грешка при един сървър не спира останалите", async () => {
    beforeFirst(async () => { throw new Error("срив"); });
    await runRetentionJob();
    expect(await formsLeft()).toHaveLength(1);
  });
  it("без промяна и двата се чистят", async () => {
    await runRetentionJob();
    expect(await formsLeft()).toEqual([]);
  });
});

describe("Д18.4 — и чистенето на тикети проверява плана пак", () => {
  it("клиентът плаща, докато чистенето върви → транскриптът и съобщенията остават", async () => {
    const t = await prisma.ticket.create({ data: { serverId: SID, creatorId: USER, number: 7, channelId: "888888888888888877", status: "CLOSED", closedAt: ago(40), archiveHtml: sealTranscript("<html>x</html>") } });
    await prisma.ticketMessage.create({ data: { ticketId: t.id, authorId: USER, authorTag: "u", content: "x", messageId: "888888888888888878" } });
    const real = lib.ticket.findMany.bind(lib.ticket);
    vi.spyOn(lib.ticket, "findMany").mockImplementation(async (args) => {
      const rows = await real(args);
      if (rows.some((r) => r.id === t.id)) await prisma.server.update({ where: { id: SID }, data: { isPremium: true, plan: "premium", planSource: "discord" } });
      return rows;
    });
    await runRetentionJob();
    expect(await prisma.ticketMessage.count()).toBe(1);
    expect(openTranscript((await prisma.ticket.findUnique({ where: { id: t.id } })).archiveHtml)).toBe("<html>x</html>");
  });
});

describe("Д18.5 — масовото изтриване не гадае", () => {
  it.each([{ status: "REJECTED" }, { olderThanDays: "abc" }, { olderThanDays: -1 }, { olderThanDays: 0 }, { formId: { not: "x" } }, {}, { status: "DENIED", olderThanDays: "много" }, { status: "PENDING", formID: "x" }])("%j → 400 и нищо не е изтрито", async (body) => {
    await applied(await makeForm());
    const r = await request(app()).post(`/api/applications/${SID}/bulk-delete`).send(body);
    expect(r.status).toBe(400);
    expect(await prisma.application.count()).toBe(1);
  });
  it("валиден филтър трие само каквото покрива", async () => {
    const form = await makeForm();
    await applied(form);
    await applied(form, { status: "DENIED" });
    const r = await request(app()).post(`/api/applications/${SID}/bulk-delete`).send({ status: "DENIED", olderThanDays: null });
    expect(r.body).toEqual({ deleted: 1 });
    expect((await prisma.application.findMany()).map((a) => a.status)).toEqual(["PENDING"]);
  });
});

describe("Д18.6 — форма над лимита на свален сървър", () => {
  const body = (qs) => qs.map((q) => ({ id: q.id, label: q.label, type: q.type }));
  it("8 въпроса се записват, 9-и не се добавя", async () => {
    const f = await makeForm(8);
    const same = await request(app()).put(`/api/forms/${SID}/${f.id}`).send({ name: "Нова", questions: body(f.questions) });
    expect(same.status, JSON.stringify(same.body)).toBe(200);
    const more = await request(app()).put(`/api/forms/${SID}/${f.id}`).send({ questions: [...body(f.questions), { label: "Нов", type: "SHORT_TEXT" }] });
    expect(more.status).toBe(403);
    expect(more.body.code).toBe("LIMIT_REACHED");
  });
});

describe("Д18.7 — админ конзолата трие само каквото е потвърдено", () => {
  it("тикет, отворен наново междувременно, не се трие", async () => {
    const t = await prisma.ticket.create({ data: { serverId: SID, creatorId: USER, number: 1, channelId: "888888888888888861", status: "CLOSED" } });
    const real = lib.ticket.findUnique.bind(lib.ticket);
    vi.spyOn(lib.ticket, "findUnique").mockImplementation(async (args) => {
      const row = await real(args);
      await prisma.ticket.update({ where: { id: t.id }, data: { status: "OPEN" } });
      return row;
    });
    const r = await request(app()).delete(`/api/admin/support/tickets/${t.id}?confirm=true`).send({ reason: "по заявка" });
    expect(r.status).toBe(409);
    expect(await prisma.ticket.count()).toBe(1);
  });
  it("кандидатура, подадена между проверката и изтриването, спира изтриването на формата", async () => {
    const f = await makeForm();
    const real = lib.$transaction.bind(lib);
    vi.spyOn(lib, "$transaction").mockImplementation(async (...args) => { await applied(f); return real(...args); });
    const r = await request(app()).delete(`/api/admin/support/forms/${f.id}?confirm=true`).send({ reason: "по заявка" });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "FORM_HAS_APPLICATIONS", applicationCount: 1 });
    expect(await prisma.application.count()).toBe(1);
  });
});

describe("Д18.8 — backfill-paid-flag не сваля платен остатък", () => {
  const run = (...args) => promisify(execFile)(process.execPath, [fileURLToPath(new URL("../../../scripts/backfill-paid-flag.mjs", import.meta.url)), ...args], { env: process.env });
  it("отменен, но платен до края: остава; наистина свален: сваля се със срока за архивите", async () => {
    await prisma.server.update({ where: { id: SID }, data: { isPremium: true, accessUntil: new Date(Date.now() + 9 * DAY), gracePlan: "premium" } });
    await makeServer({ id: OTHER, isPremium: true, archiveRetentionDays: null });
    const dry = await run();
    expect(dry.stdout).toMatch(/Разминавания: 1/);
    expect((await prisma.server.findUnique({ where: { id: OTHER } })).isPremium).toBe(true);
    await run("--apply");
    expect((await prisma.server.findUnique({ where: { id: SID } })).isPremium).toBe(true);
    expect(await prisma.server.findUnique({ where: { id: OTHER } })).toMatchObject({ isPremium: false, archiveRetentionDays: 30 });
  });
});

describe("Д18.9 — миграция v71", () => {
  it("индекс по автор на съобщенията (по него търси /privacy delete)", async () => {
    const rows = await prisma.$queryRaw`SELECT indexdef FROM pg_indexes WHERE tablename = 'ticket_messages'`;
    expect(rows.some((r) => /\("authorId"\)/.test(r.indexdef))).toBe(true);
  });
});
