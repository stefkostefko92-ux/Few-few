// backend/src/__tests__/atRestSites.test.js
// К2.2–К2.6 (docs/AGENCY_REMOVAL_SPEC.md, 3.18.0): ВСЕКИ запис на текст от тикети и кандидатури минава
// през seal*, а ВСЯКО четене — през мапъра, преди данните да стигнат до транскрипт, JSON отговор,
// публичния API, v1, износа или бота.
//
// Писано ПЪРВО: `lib/textAtRest.js` още не съществува, затова тестовете падат от липсващ модул/поведение.
// Две части:
//  1. Поведение — маршрутите и услугите се пускат с мокната Prisma; асертира се КАКВО се записва и КАКВО
//     се връща (запис = `enc1:`, отговор = открит текст, стар ред и грешен ключ — по К2.1/К2.6).
//  2. Статичен гейт К2.5 — по целия `backend/src`, с изключени коментари и импорти (изпълнимият код, не
//     обясненията). Хвърля светлина върху места, които маршрутните тестове не достигат (износ, GDPR,
//     транскрипти), и пази от нов маршрут, който забравя мапъра.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import crypto from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const KEY = process.env.ENCRYPTION_KEY;
const OTHER_KEY = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
process.env.API_SECRET = "test-bot-secret";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

vi.mock("../lib/premium.js", async (orig) => ({
  ...(await orig()),
  getServerTier: vi.fn(async () => ({ plan: "premium", isPremium: true })),
  requirePremium: () => (_req, _res, next) => next(),
}));
vi.mock("../middleware/auth.js", () => ({
  requireBotSecret: (_req, _res, next) => next(),
  requireAuth: (_req, _res, next) => next(),
  loadUser: (req, _res, next) => { req.user = { id: "staff1", username: "staff", globalRole: "USER" }; next(); },
  requireServerAdmin: (_req, _res, next) => next(),
}));
vi.mock("../lib/redisClient.js", () => ({ getRedis: () => null }));
vi.mock("../services/botNotifier.js", () => ({
  notifyBot: vi.fn(() => Promise.resolve(null)),
  notifyBotVerbose: vi.fn(() => Promise.resolve({ ok: true })),
  dmUser: vi.fn(),
  sendTicketReply: vi.fn(() => Promise.resolve({ ok: true })),
  reconcileWhitelabel: vi.fn(),
}));
vi.mock("../services/webhooks.js", async (orig) => ({ ...(await orig()), fireWebhooks: vi.fn(() => Promise.resolve()) }));
vi.mock("../services/roundRobin.js", () => ({ pickNextAssignee: vi.fn(async () => null) }));
const generateHtmlTranscript = vi.fn(() => "<html></html>");
vi.mock("../utils/archive.js", () => ({ generateHtmlTranscript: (...a) => generateHtmlTranscript(...a) }));
vi.mock("../lib/archiveToken.js", () => ({
  ensureArchiveToken: vi.fn(async () => "tok"),
  tokenizedArchiveUrl: (id, t) => `/archive/ticket/${id}?t=${t}`,
  archiveTokenMatches: () => true,
}));
vi.mock("../lib/auditLog.js", () => ({ writeAudit: vi.fn(async () => true) }));
vi.mock("../lib/game/xp.js", () => ({ awardTicketSlaXp: vi.fn(() => Promise.resolve()), grantXpOnce: vi.fn(() => Promise.resolve()), XP_REWARDS: {} }));
vi.mock("../lib/transcriptLock.js", () => ({
  withTranscriptLock: (fn) => fn(prismaMock),
  isLockTimeout: () => false,
}));

const SID = "222222222222222222";
const textLib = () => import("../lib/textAtRest.js");
const SEALED = /^enc1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i;
const HEX_LOOKALIKE = "0123456789abcdef01234567:0123456789abcdef0123456789abcdef:deadbeef00";

async function sealed(text) { return (await textLib()).sealText(text); }
async function opened(v) { return (await textLib()).openText(v); }

beforeEach(() => {
  process.env.ENCRYPTION_KEY = KEY;
  vi.clearAllMocks();
  for (const m of [
    prismaMock.ticketMessage.create, prismaMock.ticketMessage.update, prismaMock.ticketMessage.findFirst,
    prismaMock.ticket.findFirst, prismaMock.ticket.findUnique, prismaMock.ticket.findMany, prismaMock.ticket.update,
    prismaMock.ticket.updateMany, prismaMock.ticket.count,
    prismaMock.application.create, prismaMock.application.update, prismaMock.application.updateMany,
    prismaMock.application.findFirst, prismaMock.application.findUnique, prismaMock.application.findMany,
    prismaMock.application.count, prismaMock.apiKey.findUnique, prismaMock.apiKey.update,
  ]) m.mockReset();
});

// ═══════════════════════════════════════════════════════════════════════════
// 1. ЗАПИС — какво отива в базата
// ═══════════════════════════════════════════════════════════════════════════

function botApp() {
  return import("../routes/bot.js").then(({ default: router }) => {
    const a = express();
    a.use(express.json());
    a.use("/api/bot", router);
    a.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
    return a;
  });
}
const botPost = async (url, body) => request(await botApp()).post(`/api/bot${url}`).set("x-bot-secret", "test-bot-secret").send(body);
const botPatch = async (url, body) => request(await botApp()).patch(`/api/bot${url}`).set("x-bot-secret", "test-bot-secret").send(body);
const botGet = async (url) => request(await botApp()).get(`/api/bot${url}`).set("x-bot-secret", "test-bot-secret");

describe("К2.3 записът на съобщение от бота (POST /api/bot/ticket/:id/message)", () => {
  beforeEach(() => {
    prismaMock.ticketMessage.create.mockImplementation(async ({ data }) => ({ id: "m1", createdAt: new Date(), ...data }));
    prismaMock.ticket.findUnique.mockResolvedValue(null);
  });
  const base = { authorId: "333333333333333333", authorTag: "иван#0", messageId: "999" };

  it("content и всеки елемент на attachments се записват запечатани; отговорът към бота е открит текст", async () => {
    const urls = ["https://cdn.discordapp.com/attachments/1/2/сметка.pdf", "https://cdn.discordapp.com/attachments/1/2/снимка.png"];
    const r = await botPost("/ticket/t1/message", { ...base, content: "Здравейте, картата ми е блокирана", attachments: urls });
    expect(r.status).toBe(200);
    const { data } = prismaMock.ticketMessage.create.mock.calls[0][0];
    expect(data.content).toMatch(SEALED);
    expect(await opened(data.content)).toBe("Здравейте, картата ми е блокирана");
    expect(data.attachments).toHaveLength(2);
    for (const [i, a] of data.attachments.entries()) {
      expect(a).toMatch(SEALED);
      expect(await opened(a)).toBe(urls[i]);
    }
    // Ботът не вижда разлика: отговорът не носи шифротекст.
    expect(JSON.stringify(r.body)).not.toContain("enc1:");
    expect(r.body.content).toBe("Здравейте, картата ми е блокирана");
  });

  it("съобщение само с файл (празен content) се записва като \"\", вмъкването не пада", async () => {
    const r = await botPost("/ticket/t1/message", { ...base, attachments: ["https://cdn.discordapp.com/x/y/z.png"] });
    expect(r.status).toBe(200);
    const { data } = prismaMock.ticketMessage.create.mock.calls[0][0];
    expect(data.content).toBe("");
    expect(data.attachments[0]).toMatch(SEALED);
  });

  it("текст, подобен на шифротекст, се запечатва и се връща цял", async () => {
    const r = await botPost("/ticket/t1/message", { ...base, content: HEX_LOOKALIKE });
    const { data } = prismaMock.ticketMessage.create.mock.calls[0][0];
    expect(data.content).toMatch(SEALED);
    expect(r.body.content).toBe(HEX_LOOKALIKE);
  });
});

describe("К2.3 редакция на съобщение (PATCH /api/bot/ticket-message/:id)", () => {
  beforeEach(() => {
    prismaMock.ticketMessage.update.mockImplementation(async ({ where, data }) => ({ id: where.id, ...data }));
  });
  const edit = (content) => botPatch("/ticket-message/999", { action: "edit", content });

  it("стар ред в открит текст: и originalContent, и content се записват запечатани", async () => {
    prismaMock.ticketMessage.findFirst.mockResolvedValue({ id: "m1", content: "старият текст", originalContent: null, deletedAt: null });
    const r = await edit("новият текст");
    expect(r.status).toBe(200);
    const { data } = prismaMock.ticketMessage.update.mock.calls[0][0];
    expect(data.originalContent).toMatch(SEALED);
    expect(await opened(data.originalContent)).toBe("старият текст");
    expect(data.content).toMatch(SEALED);
    expect(await opened(data.content)).toBe("новият текст");
  });

  it("при редакция originalContent се взима от стария ред — отваря се и пак се запечатва (не се копира шифротекст)", async () => {
    prismaMock.ticketMessage.findFirst.mockResolvedValue({ id: "m1", content: await sealed("версия 1"), originalContent: null, deletedAt: null });
    await edit("версия 2");
    const { data } = prismaMock.ticketMessage.update.mock.calls[0][0];
    expect(data.originalContent).toMatch(SEALED);
    expect(await opened(data.originalContent)).toBe("версия 1");
    // Не е двойно запечатано.
    expect(await opened(data.originalContent)).not.toMatch(SEALED);
  });

  it("втора редакция пази ПЪРВОНАЧАЛНИЯ текст (originalContent не се презаписва със средната версия)", async () => {
    prismaMock.ticketMessage.findFirst.mockResolvedValue({
      id: "m1", content: await sealed("версия 2"), originalContent: await sealed("версия 1"), deletedAt: null,
    });
    await edit("версия 3");
    const { data } = prismaMock.ticketMessage.update.mock.calls[0][0];
    expect(await opened(data.originalContent)).toBe("версия 1");
    expect(await opened(data.content)).toBe("версия 3");
  });

  it("content се реже до 4000 знака ПРЕДИ запечатване (изрязаният шифротекст не би се отворил)", async () => {
    prismaMock.ticketMessage.findFirst.mockResolvedValue({ id: "m1", content: "стар", originalContent: null, deletedAt: null });
    await edit("я".repeat(5000));
    const { data } = prismaMock.ticketMessage.update.mock.calls[0][0];
    expect(data.content).toMatch(SEALED);
    expect(await opened(data.content)).toBe("я".repeat(4000));
  });

  it("изтриване: не записва нищо от текста", async () => {
    prismaMock.ticketMessage.findFirst.mockResolvedValue({ id: "m1", content: await sealed("не пипай"), originalContent: null, deletedAt: null });
    const r = await botPatch("/ticket-message/999", { action: "delete" });
    expect(r.status).toBe(200);
    const { data } = prismaMock.ticketMessage.update.mock.calls[0][0];
    expect(data).not.toHaveProperty("content");
    expect(data).not.toHaveProperty("originalContent");
  });
});

describe("К2.2 коментар за обратна връзка и причина за затваряне", () => {
  it("POST /api/bot/ticket/:id/feedback записва feedbackComment запечатан; отговорът е открит", async () => {
    prismaMock.ticket.findUnique.mockResolvedValue({ creatorId: "u1", serverId: SID });
    prismaMock.ticket.update.mockImplementation(async ({ where, data }) => ({ id: where.id, ...data }));
    const r = await botPost("/ticket/t1/feedback", { rating: 4, comment: "Бърза помощ, благодаря!", userId: "u1" });
    expect(r.status).toBe(200);
    const { data } = prismaMock.ticket.update.mock.calls[0][0];
    expect(data.feedbackComment).toMatch(SEALED);
    expect(await opened(data.feedbackComment)).toBe("Бърза помощ, благодаря!");
    expect(r.body.feedbackComment).toBe("Бърза помощ, благодаря!");
    expect(JSON.stringify(r.body)).not.toContain("enc1:");
  });

  it("feedback без коментар остава null", async () => {
    prismaMock.ticket.findUnique.mockResolvedValue({ creatorId: "u1", serverId: SID });
    prismaMock.ticket.update.mockImplementation(async ({ where, data }) => ({ id: where.id, ...data }));
    await botPost("/ticket/t1/feedback", { rating: 5, userId: "u1" });
    expect(prismaMock.ticket.update.mock.calls[0][0].data.feedbackComment).toBeNull();
  });

  it("QT2: GET /user/:userId/open-tickets/:guildId избира само нужните полета — без closeReason/feedbackComment/archiveHtml", async () => {
    prismaMock.ticket.findMany.mockResolvedValue([{ id: "t1", channelId: "c1", formId: null, panel: { autoCloseOnLeave: true, counterPadding: 4 } }]);
    const r = await botGet("/user/u1/open-tickets/" + SID);
    expect(r.status).toBe(200);
    const arg = prismaMock.ticket.findMany.mock.calls[0][0];
    expect(arg.include).toBeUndefined();
    expect(arg.where.serverId).toBe(SID);
    expect(Object.keys(arg.select).sort()).toEqual(["channelId", "form", "formId", "id", "panel"]);
  });

  describe("затваряне на тикет (lib/ticketClose.js)", () => {
    const row = async (over = {}) => ({
      id: "t1", serverId: SID, number: 7, creatorId: "u1", assigneeId: null, formId: null, status: "CLOSED",
      closeReason: await sealed("решено по телефона"), archiveToken: null,
      messages: [
        { id: "m1", content: await sealed("запечатано"), originalContent: null, attachments: [await sealed("https://cdn.discordapp.com/a/b.png")], authorTag: "а#0", createdAt: new Date(1) },
        { id: "m2", content: "стар открит текст", originalContent: null, attachments: [], authorTag: "б#0", createdAt: new Date(2) },
      ],
      panel: null, server: { archiveChannelId: null, name: "S" }, creator: null, assignee: null, form: null,
      ...over,
    });
    beforeEach(() => {
      prismaMock.ticket.updateMany.mockResolvedValue({ count: 1 });
      prismaMock.ticket.update.mockResolvedValue({});
    });

    it("причината се записва запечатана", async () => {
      prismaMock.ticket.findUnique.mockResolvedValue(await row());
      const { closeTicketIfOpen } = await import("../lib/ticketClose.js");
      await closeTicketIfOpen("t1", { serverId: SID, reason: "решено по телефона", closedById: "staff1" });
      const { data } = prismaMock.ticket.updateMany.mock.calls[0][0];
      expect(data.closeReason).toMatch(SEALED);
      expect(await opened(data.closeReason)).toBe("решено по телефона");
    });

    // KA: одитът не държи открито копие на текста, който в източника е запечатан.
    const auditMeta = async () => {
      const { writeAudit: w } = await import("../lib/auditLog.js");
      return w.mock.calls.map(([e]) => e);
    };
    for (const [source, action, extra] of [
      ["manual", "TICKET_CLOSED", { closedById: "staff1" }],
      ["inactivity", "TICKET_AUTO_CLOSED", { inactiveBefore: new Date() }],
    ]) {
      it(`${action}: одитът не съдържа текста на причината — само hasReason`, async () => {
        prismaMock.ticket.findUnique.mockResolvedValue(await row({ status: "OPEN" }));
        const { closeTicketIfOpen } = await import("../lib/ticketClose.js");
        const r = await closeTicketIfOpen("t1", { serverId: SID, reason: "решено по телефона", source, ...extra });
        expect(r.ok).toBe(true);
        const entries = await auditMeta();
        const e = entries.find((x) => x.action === action);
        expect(e, `няма одитен запис ${action}`).toBeTruthy();
        expect(JSON.stringify(entries)).not.toContain("решено по телефона");
        expect(e.metadata).toEqual({ hasReason: true, source });
        expect(e.metadata).not.toHaveProperty("reason");
      });
    }

    it("без причина closeReason остава null", async () => {
      prismaMock.ticket.findUnique.mockResolvedValue(await row({ closeReason: null }));
      const { closeTicketIfOpen } = await import("../lib/ticketClose.js");
      await closeTicketIfOpen("t1", { serverId: SID, closedById: "staff1" });
      expect(prismaMock.ticket.updateMany.mock.calls[0][0].data.closeReason).toBeNull();
    });

    it("транскриптът получава ОТКРИТ текст (запечатани и стари редове), не шифротекст", async () => {
      prismaMock.ticket.findUnique.mockResolvedValue(await row());
      const { closeTicketIfOpen } = await import("../lib/ticketClose.js");
      const r = await closeTicketIfOpen("t1", { serverId: SID, reason: "решено по телефона", closedById: "staff1" });
      expect(r.ok).toBe(true);
      expect(generateHtmlTranscript).toHaveBeenCalledTimes(1);
      const arg = generateHtmlTranscript.mock.calls[0][0];
      expect(arg.messages.map((m) => m.content)).toEqual(["запечатано", "стар открит текст"]);
      expect(arg.messages[0].attachments).toEqual(["https://cdn.discordapp.com/a/b.png"]);
      expect(arg.closeReason).toBe("решено по телефона");
      expect(JSON.stringify(arg)).not.toContain("enc1:");
      // Върнатият тикет (към бота/таблото) също е открит.
      expect(JSON.stringify(r.ticket)).not.toContain("enc1:");
    });
  });
});

describe("К2.2/К2.3 кандидатури", () => {
  it("submitApplication записва answers като `enc1:` низ; върнатата кандидатура носи подадения обект", async () => {
    prismaMock.form.findUnique.mockResolvedValue({ id: "f1", serverId: "s1", closedAt: null, cooldownSeconds: 0, maxSubmissions: null, pingRoleIds: [] });
    prismaMock.formCooldown.findUnique.mockResolvedValue(null);
    prismaMock.formCooldown.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.formCooldown.create.mockResolvedValue({});
    prismaMock.user.upsert.mockResolvedValue({});
    prismaMock.application.create.mockImplementation(async ({ data }) => ({ id: "a1", ...data }));
    const answers = { q1: "Иван Петров", q2: "работя като сисадмин" };
    const { submitApplication } = await import("../services/applicationSubmit.js");
    const r = await submitApplication({ serverId: "s1", formId: "f1", userId: "u1", answers });
    expect(r.ok).toBe(true);
    const { data } = prismaMock.application.create.mock.calls[0][0];
    expect(typeof data.answers).toBe("string");
    expect(data.answers).toMatch(SEALED);
    expect(data.answers).not.toContain("Иван");
    const { openAnswers } = await textLib();
    expect(openAnswers(data.answers)).toEqual(answers);
    // Ботът ползва application.answers (formSession.js) — получава обекта, не низа.
    expect(r.application.answers).toEqual(answers);
  });

  it("решение по кандидатура: reviewNote се записва запечатан, празната бележка е null", async () => {
    prismaMock.application.updateMany.mockResolvedValue({ count: 1 });
    const { claimApplicationReview } = await import("../lib/applicationReview.js");
    await claimApplicationReview({ id: "a1", serverId: SID, status: "APPROVED", reviewerId: "r1", note: "силен кандидат, одобрявам" });
    const first = prismaMock.application.updateMany.mock.calls[0][0].data;
    expect(first.reviewNote).toMatch(SEALED);
    expect(await opened(first.reviewNote)).toBe("силен кандидат, одобрявам");
    await claimApplicationReview({ id: "a2", serverId: SID, status: "DENIED", reviewerId: "r1", note: "" });
    expect(prismaMock.application.updateMany.mock.calls[1][0].data.reviewNote).toBeNull();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 2. ЧЕТЕНЕ — какво излиза от API-тата
// ═══════════════════════════════════════════════════════════════════════════

async function sealedTicketRow() {
  const { sealText, sealAnswers } = await textLib();
  return {
    id: "t1", serverId: SID, number: 7, status: "CLOSED", creatorId: "u1", archiveHtml: null, archiveToken: null,
    feedbackComment: sealText("Благодаря за помощта"),
    closeReason: sealText("решено"),
    creator: { id: "u1", username: "иван" },
    messages: [
      { id: "m1", authorTag: "иван#0", content: sealText("запечатано съобщение"), originalContent: sealText("първа версия"), attachments: [sealText("https://cdn.discordapp.com/a/файл.png")], createdAt: new Date(1) },
      { id: "m2", authorTag: "мария#0", content: "стар ред в открит текст", originalContent: null, attachments: ["https://cdn.discordapp.com/b/стар.png"], createdAt: new Date(2) },
      { id: "m3", authorTag: "ана#0", content: HEX_LOOKALIKE, originalContent: null, attachments: [], createdAt: new Date(3) },
    ],
    application: { id: "a1", answers: sealAnswers({ q1: "отговор" }), reviewNote: sealText("силен кандидат"), form: { questions: [] } },
  };
}
function expectPlainTicket(t) {
  expect(t.feedbackComment).toBe("Благодаря за помощта");
  expect(t.closeReason).toBe("решено");
  expect(t.messages.map((m) => m.content)).toEqual(["запечатано съобщение", "стар ред в открит текст", HEX_LOOKALIKE]);
  expect(t.messages[0].originalContent).toBe("първа версия");
  expect(t.messages[0].attachments).toEqual(["https://cdn.discordapp.com/a/файл.png"]);
  expect(t.messages[1].attachments).toEqual(["https://cdn.discordapp.com/b/стар.png"]);
}

function dashApp() {
  return Promise.all([import("../routes/tickets.js"), import("../routes/applications.js")]).then(([t, a]) => {
    const app = express();
    app.use(express.json());
    app.use("/api/tickets", t.default);
    app.use("/api/applications", a.default);
    app.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
    return app;
  });
}

describe("К2.4 четене: таблото", () => {
  it("GET /api/tickets/:serverId/:ticketId — открит текст и за запечатани, и за стари редове", async () => {
    prismaMock.ticket.findFirst.mockResolvedValue(await sealedTicketRow());
    const r = await request(await dashApp()).get(`/api/tickets/${SID}/t1`);
    expect(r.status).toBe(200);
    expectPlainTicket(r.body);
    expect(r.body.application.answers).toEqual({ q1: "отговор" });
    expect(r.body.application.reviewNote).toBe("силен кандидат");
    expect(JSON.stringify(r.body)).not.toContain("enc1:");
  });

  it("К2.6: грешен ключ → текстът е null, шифротекстът не излиза в отговора", async () => {
    const row = await sealedTicketRow();
    process.env.ENCRYPTION_KEY = OTHER_KEY;
    prismaMock.ticket.findFirst.mockResolvedValue(row);
    const r = await request(await dashApp()).get(`/api/tickets/${SID}/t1`);
    expect(r.status).toBe(200);
    expect(r.body.messages[0].content).toBeNull();
    expect(r.body.feedbackComment).toBeNull();
    expect(r.body.application.answers).toBeNull();
    expect(r.body.messages[1].content).toBe("стар ред в открит текст");
    expect(JSON.stringify(r.body)).not.toContain("enc1:");
  });

  it("GET /api/applications/:serverId/:appId — answers е обект, reviewNote и бележките в историята са открити", async () => {
    const { sealAnswers, sealText } = await textLib();
    prismaMock.application.findFirst.mockResolvedValue({
      id: "a-cur", serverId: SID, userId: "u1", status: "PENDING",
      answers: sealAnswers({ q1: "отговор" }), reviewNote: sealText("за преглед"), form: { questions: [] }, user: {}, ticket: null,
    });
    prismaMock.application.findMany.mockResolvedValue([
      { id: "a-old", status: "DENIED", createdAt: new Date(1), updatedAt: new Date(2), reviewerId: "r1", reviewNote: sealText("липсва опит"), form: { id: "f", name: "Ф" } },
    ]);
    const r = await request(await dashApp()).get(`/api/applications/${SID}/a-cur`);
    expect(r.status).toBe(200);
    expect(r.body.answers).toEqual({ q1: "отговор" });
    expect(r.body.reviewNote).toBe("за преглед");
    expect(r.body.history[0].reviewNote).toBe("липсва опит");
    expect(JSON.stringify(r.body)).not.toContain("enc1:");
  });

  it("стар обект в answers и маркерът ERASED излизат непроменени", async () => {
    prismaMock.application.findFirst.mockResolvedValueOnce({ id: "a1", serverId: SID, userId: "u1", answers: { q1: "стар" }, reviewNote: null, form: { questions: [] }, user: {}, ticket: null });
    prismaMock.application.findMany.mockResolvedValue([]);
    const r1 = await request(await dashApp()).get(`/api/applications/${SID}/a1`);
    expect(r1.body.answers).toEqual({ q1: "стар" });
    prismaMock.application.findFirst.mockResolvedValueOnce({ id: "a2", serverId: SID, userId: "u1", answers: { "[erased]": true }, reviewNote: null, form: { questions: [] }, user: {}, ticket: null });
    const r2 = await request(await dashApp()).get(`/api/applications/${SID}/a2`);
    expect(r2.body.answers).toEqual({ "[erased]": true });
  });
});

describe("К2.4 четене: ботът", () => {
  it("GET /api/bot/application/:id връща answers като обект („Ботът не вижда разлика“)", async () => {
    const { sealAnswers, sealText } = await textLib();
    prismaMock.application.findUnique.mockResolvedValue({
      id: "a1", serverId: SID, answers: sealAnswers({ q1: "отговор" }), reviewNote: sealText("бележка"),
      form: { questions: [] }, user: { id: "u1" },
    });
    const r = await botGet("/application/a1");
    expect(r.status).toBe(200);
    expect(r.body.answers).toEqual({ q1: "отговор" });
    expect(r.body.reviewNote).toBe("бележка");
    expect(JSON.stringify(r.body)).not.toContain("enc1:");
  });

  it("PATCH /api/bot/application/:id (reviewMessageId) връща отворена кандидатура, не низ `enc1:`", async () => {
    const { sealAnswers } = await textLib();
    prismaMock.application.update.mockResolvedValue({ id: "a1", answers: sealAnswers({ q1: "отговор" }), reviewNote: null, reviewMessageId: "m", reviewChannelId: "c" });
    const r = await botPatch("/application/a1", { reviewMessageId: "m", reviewChannelId: "c" });
    expect(r.status).toBe(200);
    expect(r.body.answers).toEqual({ q1: "отговор" });
  });

  it("К2.6: грешен ключ → answers е null, не шифротекст", async () => {
    const { sealAnswers } = await textLib();
    const row = { id: "a1", serverId: SID, answers: sealAnswers({ q1: "отговор" }), reviewNote: null, form: { questions: [] }, user: {} };
    process.env.ENCRYPTION_KEY = OTHER_KEY;
    prismaMock.application.findUnique.mockResolvedValue(row);
    const r = await botGet("/application/a1");
    expect(r.body.answers).toBeNull();
    expect(JSON.stringify(r.body)).not.toContain("enc1:");
  });
});

describe("К2.4 четене: публичният API и v1", () => {
  const APIKEY = "bpk_live_" + "b".repeat(48);
  const HASH = crypto.createHash("sha256").update(APIKEY).digest("hex");
  const keyRow = { id: "k1", serverId: SID, scopes: ["tickets:read", "applications:read"], revokedAt: null, expiresAt: null, keyHash: HASH };
  beforeEach(() => {
    prismaMock.apiKey.findUnique.mockImplementation(async ({ where }) => (where.keyHash === HASH ? keyRow : null));
    prismaMock.apiKey.update.mockResolvedValue({});
  });
  async function apiApp() {
    const [{ default: publicApi }, { default: v1 }] = await Promise.all([import("../routes/publicApi.js"), import("../routes/v1.js")]);
    const a = express();
    a.set("trust proxy", true);
    a.use(express.json());
    a.use("/public/v1", publicApi);
    a.use("/api/v1", v1);
    a.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
    return a;
  }
  let n = 0;
  const get = async (url) => request(await apiApp()).get(url).set("Authorization", `Bearer ${APIKEY}`).set("X-Forwarded-For", `198.51.100.${20 + (n++ % 200)}`);

  it("GET /api/v1/tickets/:id — съобщенията са в открит текст", async () => {
    prismaMock.ticket.findFirst.mockResolvedValue(await sealedTicketRow());
    const r = await get("/api/v1/tickets/t1");
    expect(r.status).toBe(200);
    expectPlainTicket(r.body);
    expect(JSON.stringify(r.body)).not.toContain("enc1:");
  });

  it("GET /api/v1/tickets (списък) — feedbackComment и closeReason са в открит текст", async () => {
    prismaMock.ticket.findMany.mockResolvedValue([await sealedTicketRow()]);
    prismaMock.ticket.count.mockResolvedValue(1);
    const r = await get("/api/v1/tickets");
    expect(r.status).toBe(200);
    expect(r.body.data[0].feedbackComment).toBe("Благодаря за помощта");
    expect(r.body.data[0].closeReason).toBe("решено");
    expect(JSON.stringify(r.body)).not.toContain("enc1:");
  });

  it("GET /api/v1/applications и /public/v1/applications — answers е обект", async () => {
    const { sealAnswers, sealText } = await textLib();
    const mk = () => [{ id: "a1", serverId: SID, status: "PENDING", answers: sealAnswers({ q1: "отговор" }), reviewNote: sealText("бележка") }];
    for (const url of ["/api/v1/applications", "/public/v1/applications"]) {
      prismaMock.application.findMany.mockResolvedValue(mk());
      prismaMock.application.count.mockResolvedValue(1);
      const r = await get(url);
      expect(r.status, url).toBe(200);
      const first = r.body.data[0];
      expect(first.answers, url).toEqual({ q1: "отговор" });
      expect(first.reviewNote, url).toBe("бележка");
      expect(JSON.stringify(r.body), url).not.toContain("enc1:");
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 3. СТАТИЧЕН ГЕЙТ К2.5 — по целия backend/src
// ═══════════════════════════════════════════════════════════════════════════

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === "__tests__" || name === "node_modules") continue;
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else if (name.endsWith(".js")) out.push(p);
  }
  return out;
}
// Коментарите и импортите се махат — гейтът чете изпълнимия код, не обясненията (иначе „sealText“ в
// коментар би го заблудил). Позицията в низа се запазва само в рамките на преработения текст.
function executable(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\'"`])\/\/.*$/gm, "$1")
    .replace(/^import[\s\S]*?from\s+["'][^"']+["'];?/gm, "")
    .replace(/^import\s+["'][^"']+["'];?/gm, "");
}
const FILES = listFiles(SRC).map((f) => {
  const raw = readFileSync(f, "utf8");
  return { rel: relative(SRC, f).replaceAll("\\", "/"), raw, code: executable(raw) };
});
// Самите модули на К2 пишат/четат шифротекст по дефиниция; тестовият им контрол е другаде.
const OWN = new Set(["lib/textAtRest.js", "lib/atRestBackfill.js"]);
const CHECKED = FILES.filter((f) => !OWN.has(f.rel));

function balanced(src, i) {
  const open = src[i];
  const close = { "(": ")", "{": "}", "[": "]" }[open];
  let depth = 0;
  let q = null;
  for (let k = i; k < src.length; k++) {
    const c = src[k];
    if (q) { if (c === "\\") { k++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; continue; }
    if (c === open) depth++;
    else if (c === close) { depth--; if (depth === 0) return src.slice(i, k + 1); }
  }
  return src.slice(i);
}
function calls(code, re) {
  const out = [];
  for (const m of code.matchAll(re)) {
    const open = m.index + m[0].length - 1;
    const args = balanced(code, open);
    out.push({ idx: m.index, args, end: open + args.length });
  }
  return out;
}
// Само ключовете на най-външния обект на извикването (без вложените `include: { x: { select } }`).
function topLevel(args) {
  let depth = 0;
  let q = null;
  let out = "";
  for (let k = 0; k < args.length; k++) {
    const c = args[k];
    if (q) { if (c === "\\") { k++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; continue; }
    if (c === "{") { depth++; continue; }
    if (c === "}") { depth--; continue; }
    if (depth === 1) out += c;
  }
  return out;
}
// Маха под-блокове, които не са данни за запис (`where: {…}`, `select: {…}`, `include: {…}`).
function withoutBlocks(text) {
  let t = text;
  for (;;) {
    const m = /\b(where|select|include|orderBy)\s*:\s*\{/.exec(t);
    if (!m) return t;
    const open = m.index + m[0].length - 1;
    t = t.slice(0, m.index) + t.slice(open + balanced(t, open).length);
  }
}
function valueOf(text, from) {
  let depth = 0;
  let q = null;
  let k = from;
  for (; k < text.length; k++) {
    const c = text[k];
    if (q) { if (c === "\\") { k++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; continue; }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) { if (depth === 0) break; depth--; }
    else if (c === "," && depth === 0) break;
  }
  return text.slice(from, k).trim();
}
function propViolations(args, key, allowed) {
  const t = withoutBlocks(args);
  const bad = [];
  for (const m of t.matchAll(new RegExp(`(?<![\\w.$])${key}\\s*:\\s*`, "g"))) {
    const v = valueOf(t, m.index + m[0].length);
    if (!allowed.test(v)) bad.push(`${key}: ${v.replace(/\s+/g, " ").slice(0, 80)}`);
  }
  // `{ content, … }` — съкратен запис без seal.
  if (new RegExp(`[{,]\\s*${key}\\s*(?=[,}])`).test(t)) bad.push(`${key} (съкратен запис без seal*)`);
  return bad;
}

const WRITE_RULES = [
  {
    name: "ticketMessage", re: /\.ticketMessage\.(?:create|createMany|update|updateMany|upsert)\(/g,
    keys: {
      content: /^(?:sealText\(|null$|ERASED$|""$)/,
      originalContent: /^(?:sealText\(|null$|ERASED$|""$)/,
      attachments: /^(?:\[\s*\]$|[\s\S]*sealText)/,
    },
  },
  {
    name: "application", re: /\.application\.(?:create|createMany|update|updateMany|upsert)\(/g,
    keys: {
      answers: /^(?:sealAnswers\(|\{\s*\[ERASED\]\s*:\s*true\s*\}$|null$)/,
      reviewNote: /^(?:sealText\(|null$)/,
    },
  },
  {
    name: "ticket", re: /\.ticket\.(?:create|createMany|update|updateMany|upsert)\(/g,
    keys: {
      feedbackComment: /^(?:sealText\(|null$)/,
      closeReason: /^(?:sealText\(|null$)/,
    },
  },
];

describe("К2.5 статичен гейт: записите минават през seal*", () => {
  it("(санити) гейтът вижда записите — иначе минава на празно", () => {
    const seen = { ticketMessage: 0, application: 0, ticket: 0 };
    for (const f of CHECKED) for (const r of WRITE_RULES) seen[r.name] += calls(f.code, r.re).length;
    expect(seen.ticketMessage).toBeGreaterThanOrEqual(4);
    expect(seen.application).toBeGreaterThanOrEqual(3);
    expect(seen.ticket).toBeGreaterThanOrEqual(5);
  });

  for (const rule of WRITE_RULES) {
    it(`всеки запис в ${rule.name}.create/update е запечатан (${Object.keys(rule.keys).join(", ")})`, () => {
      const bad = [];
      for (const f of CHECKED) {
        for (const c of calls(f.code, rule.re)) {
          for (const [key, allowed] of Object.entries(rule.keys)) {
            for (const v of propViolations(c.args, key, allowed)) bad.push(`${f.rel}: ${rule.name} ${v}`);
          }
        }
      }
      expect(bad, "запис на текст без seal*").toEqual([]);
    });
  }

  it("нищо не пише в ticket_messages/applications със суров SQL (би заобиколило seal*)", () => {
    const bad = [];
    for (const f of CHECKED) {
      for (const m of f.code.matchAll(/(?:INSERT\s+INTO|UPDATE)\s+"?(ticket_messages|applications)"?/gi)) bad.push(`${f.rel}: ${m[0]}`);
    }
    expect(bad).toEqual([]);
  });

  it("НЕ се шифроват служебните бележки: adminNote, blacklistReason и VerificationAttempt.answer остават открити", () => {
    const bad = [];
    for (const f of CHECKED) {
      for (const m of f.code.matchAll(/\b(adminNote|blacklistReason)\s*:\s*sealText\(/g)) bad.push(`${f.rel}: ${m[0]}`);
      for (const c of calls(f.code, /\.verificationAttempt\.(?:create|update|updateMany)\(/g)) {
        if (/sealText\(/.test(c.args)) bad.push(`${f.rel}: verificationAttempt със sealText`);
      }
    }
    expect(bad).toEqual([]);
  });
});

// ─── Четене ──────────────────────────────────────────────────────────────────
const MAPPER = /\b(?:openTicket|openTicketMessages|openApplication|openAnswers|openText)\b/;
// Къде излиза текст към потребител, транскрипт, износ или бот.
const SINK = /\bres\.(?:json|send)\(|\bbuildTranscript\(|\bgenerateHtmlTranscript\(|\.text\(|JSON\.stringify\(|\.write\(/;
// `routes/bot_v18.js` връща само id/formName/username на чакащи кандидатури — без текст.
// Играта (`lib/game/*`, `routes/game*`, `routes/bot_game.js`) има свои `messages` — броячи на XP, не тикети.
// `lib/encryptionKeyCheck.js` чете запечатани редове САМО за проверка на ENCRYPTION_KEY при старт —
// връща статус (ok/key_mismatch/no_sealed_rows), никога съдържание.
// `lib/transcriptInclude.js` е само определение на include, без четене; че всеки генератор отваря текста,
// пази audit319Gates.test.js (3.19.0).
const READ_EXEMPT = (rel) =>
  ["routes/bot_v18.js", "utils/archive.js", "lib/appTranscript.js", "routes/bot_game.js", "lib/encryptionKeyCheck.js", "lib/transcriptInclude.js"].includes(rel) ||
  rel.startsWith("lib/game/") || rel.startsWith("routes/game") || rel.startsWith("services/game");

// Началата на „обработчик“: маршрут или функция на най-високо ниво.
const CHUNK_MARK = /^(?:(?:router|api|app)\.(?:get|post|put|patch|delete|all)\(|(?:export\s+)?(?:default\s+)?(?:async\s+)?function\b)/gm;
function chunkAt(code, pos) {
  let start = 0;
  let end = code.length;
  for (const m of code.matchAll(CHUNK_MARK)) {
    if (m.index <= pos) start = m.index;
    else { end = m.index; break; }
  }
  return code.slice(start, end);
}

// publicTicket() е допустим мапер само ако самият той отваря текста.
const publicTicketOpens = /\bopenTicket\b/.test(FILES.find((f) => f.rel === "lib/publicApiQuery.js")?.code || "");

// Името на променливата, в която влиза резултатът от четенето (idx = началото на `.model.find*(`).
// Поддържа `const x = await prisma…` и позиционно `const [a, b, c] = await Promise.all([…, prisma…, …])`.
function varNameFor(code, idx) {
  const before = code.slice(0, idx);
  const decls = [...before.matchAll(/(?:const|let)\s+(\[[^\]]*\]|\{[^}]*\}|\w+)\s*=\s*(?:await\s+)?(Promise\.all\(\s*\[)?/g)];
  const d = decls[decls.length - 1];
  if (!d) return null;
  const declEnd = d.index + d[0].length;
  if (!d[2]) {
    if (idx - declEnd > 200) return null; // далечна декларация — не е тази
    const m = /^\{?\s*(\w+)/.exec(d[1]);
    return m ? m[1] : null;
  }
  const names = d[1].slice(1, -1).split(",").map((x) => x.trim());
  let depth = 0;
  let q = null;
  let n = 0;
  for (let k = declEnd; k < idx; k++) {
    const c = code[k];
    if (q) { if (c === "\\") { k++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; continue; }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) { depth--; if (depth < 0) return null; } // изляхме от Promise.all([
    else if (c === "," && depth === 0) n++;
  }
  return /^\w+$/.test(names[n] || "") ? names[n] : null;
}

function readTriggers(f) {
  const out = [];
  // 1. Включване на съобщенията на тикет (не филтър `messages: { some }`, не `_count`).
  for (const m of f.code.matchAll(/\bmessages\s*:\s*\{(?!\s*(?:some|none|every|increment|decrement|set)\b)/g)) out.push({ kind: "ticket.messages", idx: m.index, always: true });
  // 2. Директно четене на ticketMessage с текст (select само на ключове — не).
  for (const c of calls(f.code, /\.ticketMessage\.(?:findMany|findFirst|findUnique)\(/g)) {
    const sel = /\bselect\s*:/.test(c.args);
    if (!sel || /\b(?:content|originalContent|attachments)\b/.test(c.args)) out.push({ kind: "ticketMessage.find*", idx: c.idx, always: true });
  }
  // 3. Четене на кандидатури: select с answers/reviewNote — винаги; пълен ред — когато обработчикът
  //    ползва текста му (споменава answers/reviewNote) или праща самата променлива към изхода.
  for (const c of calls(f.code, /\.application\.(?:findMany|findFirst|findUnique)\(/g)) {
    const sel = /\bselect\s*:/.test(c.args);
    const textInSelect = /\b(?:answers|reviewNote)\b/.test(c.args);
    if (sel && !textInSelect) continue;
    out.push({ kind: "application.find*", idx: c.idx, end: c.end, always: sel && textInSelect, varName: varNameFor(f.code, c.idx) });
  }
  // 4. Вложена кандидатура в четене на тикет.
  for (const c of calls(f.code, /\.ticket\.(?:findMany|findFirst|findUnique)\(/g)) {
    if (/\bapplication\s*:\s*(?:true|\{)/.test(c.args)) out.push({ kind: "ticket→application", idx: c.idx, always: true });
  }
  // 6. QT2: пълен ред на тикет БЕЗ select носи запечатаните closeReason/feedbackComment/archiveHtml.
  //    Тригер, когато резултатът стига до изхода; мапърът се иска за самата променлива.
  for (const c of calls(f.code, /\.ticket\.(?:findMany|findFirst|findUnique)\(/g)) {
    if (/\bselect\s*:/.test(topLevel(c.args))) continue;
    out.push({ kind: "ticket.find* без select", idx: c.idx, end: c.end, varName: varNameFor(f.code, c.idx), fullRow: true });
  }
  // 5. Изрично избрани текстови полета и колони в износа.
  for (const m of f.code.matchAll(/\b(?:closeReason|feedbackComment|reviewNote)\s*:\s*true\b/g)) out.push({ kind: `select ${m[0]}`, idx: m.index, always: true });
  for (const m of f.code.matchAll(/\bkey\s*:\s*"(?:closeReason|reviewNote|feedbackComment)"/g)) out.push({ kind: `колона ${m[0]}`, idx: m.index, always: true });
  return out;
}
// Пълен ред от кандидатура „тече“ към изхода, ако обработчикът ползва текста му или праща променливата навън.
function needsMapper(chunk, t) {
  if (t.always) return true;
  if (/\b(?:answers|reviewNote)\b/.test(chunk)) return true;
  if (!t.varName) return SINK.test(chunk);
  return new RegExp(`(?:res\\.(?:json|send)|JSON\\.stringify|\\.map)\\([^;]{0,300}\\b${t.varName}\\b`).test(chunk);
}
const TRIGGERED = CHECKED.filter((f) => !READ_EXEMPT(f.rel)).map((f) => ({ f, triggers: readTriggers(f) })).filter((x) => x.triggers.length);
const hasMapper = (chunk) => MAPPER.test(chunk) || (publicTicketOpens && /\bpublicTicket\b/.test(chunk));


// Обвива ли мапър ТОЧНО това четене (t)? Три форми: `open…(await prisma.x.find…(…))`, `prisma.x.find…(…)).map(open…)`
// и по променлива — `v.map(open…)` / `open…(v)` / `open…({ messages: v })`.
function mapperWraps(chunk, code, t) {
  const before = code.slice(Math.max(0, t.idx - 80), t.idx);
  if (/\b(?:open\w+|publicTicket)\(\s*(?:await\s+)?[\w$.]*$/.test(before)) return true;
  if (t.end != null && /^\s*\)*\s*\.map\(\s*(?:open\w+|publicTicket)\b/.test(code.slice(t.end, t.end + 60))) return true;
  // `prisma.x.find…(…).then((rows) => rows.map((t) => openTicket(t)))` — мапърът е във веригата на самото извикване.
  if (t.end != null) {
    let pos = t.end;
    for (;;) {
      const m = /^\s*\.then\(/.exec(code.slice(pos));
      if (!m) break;
      const args = balanced(code, pos + m[0].length - 1);
      if (/\bopen\w+\(/.test(args)) return true;
      pos += m[0].length - 1 + args.length;
    }
  }
  if (!t.varName) return hasMapper(chunk);
  const v = t.varName;
  return new RegExp(`\\b${v}\\.map\\([^;]{0,160}?\\bopen\\w+\\b|\\bopen\\w+\\(\\s*(?:\\{[^()]*?)?\\b${v}\\b`).test(chunk)
    // 3.18.0: `v.map(publicTicket)` (routes/v1.js) — publicTicket сам отваря; двойното openTicket отпадна.
    || (publicTicketOpens && new RegExp(`\\bpublicTicket\\(\\s*${v}\\b|\\b${v}\\.map\\(\\s*publicTicket\\b`).test(chunk));
}
function gateViolations(f, code) {
  const bad = [];
  for (const t of readTriggers({ code })) {
    const chunk = chunkAt(code, t.idx);
    if (!needsMapper(chunk, t)) continue; // четене само за проверка, текстът не се ползва
    if (!mapperWraps(chunk, code, t)) bad.push(`${f.rel}: ${t.kind}${t.varName ? ` [${t.varName}]` : ""} (${chunk.split("\n")[0].slice(0, 70)})`);
  }
  return bad;
}

describe("К2.5 статичен гейт: четенията минават през мапъра (К2.4)", () => {
  it("(санити) гейтът вижда четенията — иначе минава на празно", () => {
    const total = TRIGGERED.reduce((n, x) => n + x.triggers.length, 0);
    expect(TRIGGERED.length).toBeGreaterThanOrEqual(8);
    expect(total).toBeGreaterThanOrEqual(15);
  });

  it("всеки файл, който чете такъв текст, внася lib/textAtRest.js", () => {
    const bad = TRIGGERED
      .filter(({ f }) => !/from\s+["'][^"']*\/textAtRest\.js["']/.test(f.raw))
      .map(({ f, triggers }) => `${f.rel} (${triggers.map((t) => t.kind).join(", ")})`);
    expect(bad, "чете текст при покой без мапър").toEqual([]);
  });

  it("във всеки обработчик, който чете текст и го изпраща нататък, има мапър", () => {
    const bad = [];
    for (const { f } of TRIGGERED) bad.push(...gateViolations(f, f.code));
    expect(bad, "ред от Prisma стига до изхода без openTicket/openTicketMessages/openApplication/openAnswers/openText").toEqual([]);
  });

  // QT1/К2.5: мапърът трябва да обвива ТОЧНО променливата на четенето, не просто да го има някъде в обработчика.
  it("(в паметта) махнат .map(openApplication) в routes/gdpr.js вече бива хванат; оригиналът е чист", () => {
    const g = FILES.find((x) => x.rel === "routes/gdpr.js");
    expect(g.code).toMatch(/\.map\(openApplication\)/);
    expect(gateViolations(g, g.code)).toEqual([]);
    const broken = g.code.replace(/\.map\(openApplication\)/g, "");
    expect(broken).not.toBe(g.code);
    const bad = gateViolations(g, broken);
    expect(bad.length).toBeGreaterThan(0);
    expect(bad.join("\n")).toMatch(/application\.find\*/);
  });

  it("(в паметта) мапър на ДРУГА променлива в същия обработчик не оправдава четенето", () => {
    const code = `router.get("/x", async (req, res) => {
  const a = await prisma.application.findMany({ where: { serverId: req.params.s } });
  const b = await prisma.application.findMany({ where: { serverId: req.params.s } });
  res.json({ a: a.map(openApplication), b });
});`;
    const bad = gateViolations({ rel: "synthetic.js", code }, code);
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatch(/application\.find\*/);
  });

  it("чистите генератори не отварят сами — получават вече отворени данни (К2.4: не се отваря два пъти)", () => {
    const bad = [];
    for (const rel of ["utils/archive.js", "lib/appTranscript.js"]) {
      const f = FILES.find((x) => x.rel === rel);
      if (f && MAPPER.test(f.code)) bad.push(rel);
    }
    expect(bad).toEqual([]);
  });
});
