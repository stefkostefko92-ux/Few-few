// backend/src/__tests__/customerNotice.test.js
// 3.18.0 — К17.2/К17.3 „служебни известия към собствениците“ (docs/AGENCY_REMOVAL_SPEC.md).
//
// Договорът:
//   К17.2  lib/customerNotice.js → sendCustomerNotice({ subject, text, audience, dryRun, actorId })
//          • audience: 'paying_owners' | 'all_owners';
//          • получатели са собствениците (Server.ownerId) с потвърден имейл, без дубли;
//          • праща последователно;
//          • връща { recipients, sent, failed, skippedNoEmail };
//          • одит без адреси.
//   К17.3  POST /api/admin/notices
//          • requireMfa + stepUp, само MAIN_OWNER;
//          • Zod: subject 1–150, text 1–5000, audience, dryRun;
//          • изключена поща → 503 MAIL_DISABLED (с dryRun броят пак се връща).
//   KB1    (3.18.0 ревю) nginx дава 504 след 60 s, а нов клик пращаше пак до всички:
//          • хеш на (тема, текст, аудитория); STARTED със същия хеш до 24 ч → 409 DUPLICATE_NOTICE;
//          • одит CUSTOMER_NOTICE_STARTED { hash, audience, recipients } ПРЕДИ цикъла → 202
//            { status: "started", hash }; писмата тръгват във фона; накрая CUSTOMER_NOTICE_FINISHED
//            { sent, failed }. Договор с таблото: 202 → започнало; 409 DUPLICATE_NOTICE → вече пратено
//            до 24 ч; 504/мрежова грешка → може още да се праща.
//   К17.4  Имейлът се пази само потвърден (днешното правило) → в `users.email` няма
//          непотвърден; празен низ или null значи „няма имейл“.
//
// Тестовете са написани ПРЕДИ кода. Пощата е подменена (lib/mailer.js); базата е
// фалшификат в паметта с where по равенство/in/not/AND/OR/NOT, така че тестът не гадае
// КОЯ заявка ползва кодът за избора на получатели.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.API_SECRET = "bot-secret-test";
process.env.DISCORD_CLIENT_ID = "app123";
process.env.DISCORD_SKU_PREMIUM = "sku_prem";
process.env.DISCORD_SKU_WHITELABEL = "sku_wl";
process.env.BOT_API_URL = "http://bot.test:3001";

// ─── Мокове ───────────────────────────────────────────────────────────────────
const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../lib/redisClient.js", () => ({ getRedis: () => null }));
vi.mock("../services/botNotifier.js", () => ({ dmUser: vi.fn(), notifyBot: vi.fn(), reconcileWhitelabel: vi.fn() }));
vi.mock("axios", () => ({ default: Object.assign(vi.fn(), { get: vi.fn() }), __esModule: true }));
// Без `import` на модула: той още не съществува, а зареждането му би съборило целия файл.
const mail = vi.hoisted(() => ({ mailEnabled: vi.fn(), sendMail: vi.fn() }));
vi.mock("../lib/mailer.js", () => mail);

let USER, SESSION;
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req, _res, next) => { req.session = SESSION; next(); },
  loadUser: (req, _res, next) => { req.user = USER; next(); },
  requireSuperUser: (req, res, next) => (["MAIN_OWNER", "SUPER_USER"].includes(req.user?.globalRole) ? next() : res.status(403).json({ error: "no" })),
  requireMainOwner: (req, res, next) => (req.user?.globalRole === "MAIN_OWNER" ? next() : res.status(403).json({ error: "Main Owner access required" })),
  requireServerAdmin: (_req, _res, next) => next(),
  requireBotSecret: (_req, _res, next) => next(),
}));

const { mailEnabled, sendMail } = mail;

// Админ рутерите: известията могат да живеят в който и да е от трите (всички делят
// едни и същи гардове). Зареждат се и трите; провал при зареждане на съседните се пропуска.
const adminOps = (await import("../routes/adminOps.js")).default;
const extraRouters = [];
for (const file of ["../routes/admin.js", "../routes/adminManage.js"]) {
  try { extraRouters.push((await import(file)).default); } catch { /* съседен рутер, който не е нужен на този файл */ }
}
const app = express();
app.use(express.json());
app.use("/api/admin", adminOps);
for (const r of extraRouters) app.use("/api/admin", r);

const fresh = () => ({ mfaVerifiedAt: Date.now() - 1000, mfaLastActivity: Date.now() });
const stale = () => ({ mfaVerifiedAt: Date.now() - 20 * 60 * 1000, mfaLastActivity: Date.now() });

// ─── Базата в паметта ─────────────────────────────────────────────────────────
function matchCond(value, cond) {
  if (cond && typeof cond === "object" && !(cond instanceof Date)) {
    if ("equals" in cond && value !== cond.equals) return false;
    if ("in" in cond && !cond.in.includes(value)) return false;
    if ("notIn" in cond && cond.notIn.includes(value)) return false;
    if ("not" in cond) {
      const n = cond.not;
      if (n && typeof n === "object") { if (matchCond(value, n)) return false; } else if ((value ?? null) === n) return false;
    }
    if ("gte" in cond && !(value >= cond.gte)) return false;
    if ("gt" in cond && !(value > cond.gt)) return false;
    if ("lte" in cond && !(value <= cond.lte)) return false;
    if ("lt" in cond && !(value < cond.lt)) return false;
    return true;
  }
  return (value ?? null) === (cond ?? null);
}
function matchWhere(row, where) {
  if (!where) return true;
  for (const [k, c] of Object.entries(where)) {
    if (k === "AND") { if (![].concat(c).every((w) => matchWhere(row, w))) return false; continue; }
    if (k === "OR") { if (![].concat(c).some((w) => matchWhere(row, w))) return false; continue; }
    if (k === "NOT") { if ([].concat(c).some((w) => matchWhere(row, w))) return false; continue; }
    if (!matchCond(row[k], c)) return false;
  }
  return true;
}
function page(rows, args = {}) {
  let out = rows;
  if (args.cursor?.id) { const i = out.findIndex((r) => r.id === args.cursor.id); out = i >= 0 ? out.slice(i) : []; }
  if (args.skip) out = out.slice(args.skip);
  if (args.take != null) out = out.slice(0, args.take);
  return out;
}

const db = { servers: [], users: [] };
const auditRows = [];

const server = (id, ownerId, paid) => ({
  id, name: `Сървър ${id}`, ownerId,
  isPremium: paid, plan: paid ? "premium" : "free", planSource: paid ? "discord" : null,
  discordEntitlementId: paid ? `ent_${id}` : null,
  stripeSubscriptionId: null, stripeStatus: null, accessUntil: null,
  grantPlan: null, grantUntil: null,
});
const user = (id, email) => ({ id, username: `user_${id}`, email, globalRole: "USER" });

/** Основният набор: o1 плаща (s1) и има и свободен сървър (s2); o2 е свободен; o3 плаща; o4 плаща, но без имейл. */
function seedBase() {
  db.servers = [
    server("s1", "o1", true), server("s2", "o1", false), server("s3", "o2", false),
    server("s4", "o3", true), server("s5", "o4", true),
  ];
  db.users = [
    user("o1", "ana@example.org"), user("o2", "bob@example.org"), user("o3", "cat@example.org"), user("o4", null),
    { ...user("admin1", null), globalRole: "MAIN_OWNER" },
  ];
}

function wireDb() {
  auditRows.length = 0;
  prismaMock.server.findMany.mockImplementation(async (args) => page(db.servers.filter((r) => matchWhere(r, args?.where)), args));
  prismaMock.server.count.mockImplementation(async (args) => db.servers.filter((r) => matchWhere(r, args?.where)).length);
  prismaMock.user.findMany.mockImplementation(async (args) => page(db.users.filter((r) => matchWhere(r, args?.where)), args));
  prismaMock.user.findUnique.mockImplementation(async (args) => db.users.find((r) => matchWhere(r, args?.where)) ?? null);
  prismaMock.user.findFirst.mockImplementation(async (args) => db.users.find((r) => matchWhere(r, args?.where)) ?? null);
  prismaMock.auditLog.create.mockImplementation(async ({ data }) => {
    const row = { id: `al_${auditRows.length + 1}`, createdAt: new Date(), ...data };
    auditRows.push(row);
    return row;
  });
  prismaMock.auditLog.findFirst.mockImplementation(async (args) => auditRows.find((r) => matchWhere(r, args?.where)) ?? null);
}
// KB1 (3.18.0): одитът е два реда — CUSTOMER_NOTICE_STARTED (преди цикъла) и CUSTOMER_NOTICE_FINISHED.
const noticeAudit = () => auditRows.filter((r) => /^CUSTOMER_NOTICE_/.test(r.action));
const startedAudit = () => auditRows.filter((r) => r.action === "CUSTOMER_NOTICE_STARTED");
const finishedAudit = () => auditRows.filter((r) => r.action === "CUSTOMER_NOTICE_FINISHED");

/**
 * Модулът, с обвивка за тестовете на получателите: реалното пращане тръгва във фона и връща
 * `done` — тук го изчакваме, за да броим писмата. Сурово: `raw`.
 */
async function loadNotice() {
  const raw = await import("../lib/customerNotice.js");
  const sendCustomerNotice = async (args) => {
    const s = await raw.sendCustomerNotice(args);
    return s && typeof s.done?.then === "function" ? { ...s, ...(await s.done) } : s;
  };
  return { ...raw, raw, sendCustomerNotice };
}
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const sentTo = () => sendMail.mock.calls.map(([m]) => m.to);

const NOTICE = { subject: "Промяна на подизпълнителите", text: "От 30 дни имаме нов подизпълнител.", audience: "paying_owners", dryRun: false, actorId: "admin1" };

beforeEach(() => {
  vi.resetAllMocks();
  seedBase();
  wireDb();
  USER = { id: "admin1", username: "stefan", globalRole: "MAIN_OWNER", mfaEnabledAt: new Date() };
  SESSION = fresh();
  mailEnabled.mockReturnValue(true);
  sendMail.mockResolvedValue({ ok: true });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К17.2 — sendCustomerNotice: получатели", () => {
  it("paying_owners → само собствениците на платени сървъри с имейл; без имейл се отчита", async () => {
    const { sendCustomerNotice } = await loadNotice();
    const r = await sendCustomerNotice(NOTICE);
    expect(r).toMatchObject({ recipients: 2, sent: 2, failed: 0, skippedNoEmail: 1 });
    expect(sentTo().sort()).toEqual(["ana@example.org", "cat@example.org"]);
    // собственикът на свободния сървър (bob) НЕ е получател
    expect(sentTo()).not.toContain("bob@example.org");
  });

  it("all_owners → и собствениците на свободни сървъри", async () => {
    const { sendCustomerNotice } = await loadNotice();
    const r = await sendCustomerNotice({ ...NOTICE, audience: "all_owners" });
    expect(r).toMatchObject({ recipients: 3, sent: 3, failed: 0, skippedNoEmail: 1 });
    expect(sentTo().sort()).toEqual(["ana@example.org", "bob@example.org", "cat@example.org"]);
  });

  it("собственик на няколко сървъра получава едно писмо", async () => {
    const { sendCustomerNotice } = await loadNotice();
    const r = await sendCustomerNotice({ ...NOTICE, audience: "all_owners" });
    expect(sentTo().filter((t) => t === "ana@example.org")).toHaveLength(1); // o1 държи s1 и s2
    expect(r.recipients).toBe(3);
  });

  it("два различни собственика с един и същ адрес (и различен регистър) → едно писмо", async () => {
    db.users.push(user("o7", "ANA@Example.org"));
    db.servers.push(server("s7", "o7", false));
    const { sendCustomerNotice } = await loadNotice();
    const r = await sendCustomerNotice({ ...NOTICE, audience: "all_owners" });
    expect(sentTo().map((t) => t.toLowerCase()).filter((t) => t === "ana@example.org")).toHaveLength(1);
    expect(r.recipients).toBe(3);
  });

  it("празен низ вместо имейл е „няма имейл“, не получател", async () => {
    db.users.find((u) => u.id === "o2").email = "";
    const { sendCustomerNotice } = await loadNotice();
    const r = await sendCustomerNotice({ ...NOTICE, audience: "all_owners" });
    expect(sentTo()).not.toContain("");
    expect(sentTo().sort()).toEqual(["ana@example.org", "cat@example.org"]);
    expect(r.recipients).toBe(2);
  });

  it("собственик без ред в users (никога не е влизал в таблото) не получава писмо и не чупи пращането", async () => {
    db.servers.push(server("s9", "ghost", true));
    const { sendCustomerNotice } = await loadNotice();
    const r = await sendCustomerNotice(NOTICE);
    expect(r.recipients).toBe(2);
    expect(r.sent).toBe(2);
    expect(sentTo().sort()).toEqual(["ana@example.org", "cat@example.org"]);
  });

  it("KB3: сървърът на курсора изчезва между страниците → следващите собственици пак се събират (keyset)", async () => {
    db.servers = [];
    db.users = [];
    for (let i = 1; i <= 502; i++) {
      const id = `s${String(i).padStart(4, "0")}`;
      db.servers.push(server(id, `own${i}`, false));
      db.users.push(user(`own${i}`, `o${i}@example.org`));
    }
    const base = prismaMock.server.findMany.getMockImplementation();
    let fired = false;
    prismaMock.server.findMany.mockImplementation(async (args) => {
      const rows = await base(args);
      if (!fired && rows.length === 500) {
        fired = true;
        const lastId = rows[rows.length - 1].id; // паралелно изтрит сървър = редът на курсора
        db.servers = db.servers.filter((s) => s.id !== lastId);
      }
      return rows;
    });
    const { sendCustomerNotice } = await loadNotice();
    const r = await sendCustomerNotice({ ...NOTICE, audience: "all_owners", dryRun: true });
    expect(fired).toBe(true);
    expect(r.recipients).toBe(502); // 500 от първата страница + s0501 и s0502
    const second = prismaMock.server.findMany.mock.calls[1][0];
    expect(second.cursor).toBeUndefined();
    expect(second.where).toEqual({ AND: [{}, { id: { gt: "s0500" } }] });
  });

  it("никакви сървъри → нули, без хвърляне, без писма", async () => {
    db.servers = [];
    const { sendCustomerNotice } = await loadNotice();
    const r = await sendCustomerNotice(NOTICE);
    expect(r).toMatchObject({ recipients: 0, sent: 0, failed: 0, skippedNoEmail: 0 });
    expect(sendMail).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К17.2 — sendCustomerNotice: пращане", () => {
  it("всяко писмо носи темата, текста и един получател", async () => {
    const { sendCustomerNotice } = await loadNotice();
    await sendCustomerNotice(NOTICE);
    expect(sendMail).toHaveBeenCalledTimes(2);
    for (const [msg] of sendMail.mock.calls) {
      expect(msg).toMatchObject({ subject: NOTICE.subject, text: NOTICE.text });
      expect(typeof msg.to).toBe("string"); // един получател на писмо — никой не вижда адреса на другия
    }
  });

  it("праща последователно: никога две повиквания едновременно", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    sendMail.mockImplementation(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight--;
      return { ok: true };
    });
    const { sendCustomerNotice } = await loadNotice();
    const r = await sendCustomerNotice({ ...NOTICE, audience: "all_owners" });
    expect(r.sent).toBe(3);
    expect(maxInFlight).toBe(1);
  });

  it("провалено писмо се брои във failed и не спира останалите", async () => {
    sendMail.mockImplementation(async ({ to }) => (to === "ana@example.org" ? { ok: false, reason: "http_500" } : { ok: true }));
    const { sendCustomerNotice } = await loadNotice();
    const r = await sendCustomerNotice({ ...NOTICE, audience: "all_owners" });
    expect(r).toMatchObject({ recipients: 3, sent: 2, failed: 1, skippedNoEmail: 1 });
    expect(sendMail).toHaveBeenCalledTimes(3);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К17.2 — sendCustomerNotice: dryRun", () => {
  it("само брои: нула писма, sent и failed са 0, получателите са същите", async () => {
    const { sendCustomerNotice } = await loadNotice();
    const r = await sendCustomerNotice({ ...NOTICE, dryRun: true });
    expect(sendMail).not.toHaveBeenCalled();
    expect(r).toMatchObject({ recipients: 2, sent: 0, failed: 0, skippedNoEmail: 1 });
  });

  it("не пише одит „изпратено“ (нищо не е изпратено)", async () => {
    const { sendCustomerNotice } = await loadNotice();
    await sendCustomerNotice({ ...NOTICE, dryRun: true });
    expect(noticeAudit()).toHaveLength(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К17.2/KB1 — одит CUSTOMER_NOTICE_STARTED и CUSTOMER_NOTICE_FINISHED", () => {
  it("STARTED (тема, аудитория, получатели, хеш) и FINISHED (sent, failed), на името на администратора", async () => {
    sendMail.mockImplementation(async ({ to }) => (to === "ana@example.org" ? { ok: false, reason: "http_500" } : { ok: true }));
    const { sendCustomerNotice } = await loadNotice();
    await sendCustomerNotice({ ...NOTICE, audience: "all_owners" }); // 3 получатели, 2 изпратени, 1 провален, 1 без имейл
    expect(startedAudit()).toHaveLength(1);
    expect(finishedAudit()).toHaveLength(1);
    const st = startedAudit()[0];
    expect(st.actorId).toBe("admin1");
    expect(st.metadata).toMatchObject({ subject: NOTICE.subject, audience: "all_owners", recipients: 3 });
    expect(st.metadata.hash).toMatch(/^[0-9a-f]{64}$/);
    const fin = finishedAudit()[0];
    expect(fin.actorId).toBe("admin1");
    expect(fin.metadata).toMatchObject({ hash: st.metadata.hash, sent: 2, failed: 1 });
  });

  it("STARTED се пише ПРЕДИ първото писмо (срив по средата оставя следа)", async () => {
    let startedAtFirstSend = null;
    sendMail.mockImplementation(async () => {
      if (startedAtFirstSend === null) startedAtFirstSend = startedAudit().length;
      return { ok: true };
    });
    const { sendCustomerNotice } = await loadNotice();
    await sendCustomerNotice(NOTICE);
    expect(startedAtFirstSend).toBe(1);
  });

  it("STARTED не се записа → нищо не тръгва (затворено при съмнение: без следа няма защита от двойно пращане)", async () => {
    prismaMock.auditLog.create.mockRejectedValue(new Error("db down"));
    const { raw } = await loadNotice();
    await expect(raw.sendCustomerNotice(NOTICE)).rejects.toBeTruthy();
    expect(sendMail).not.toHaveBeenCalled();
    // и следващото пращане не е заключено завинаги
    wireDb();
    const s = await raw.sendCustomerNotice(NOTICE);
    await s.done;
    expect(sendMail).toHaveBeenCalled();
  });

  it("никакви адреси в одита", async () => {
    const { sendCustomerNotice } = await loadNotice();
    await sendCustomerNotice({ ...NOTICE, audience: "all_owners" });
    const everything = JSON.stringify(auditRows);
    expect(everything).not.toContain("example.org");
    expect(everything).not.toMatch(/\S+@\S+/);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К17.3 — POST /api/admin/notices: гардове", () => {
  const post = (body = {}) => request(app).post("/api/admin/notices").send({ subject: NOTICE.subject, text: NOTICE.text, audience: "paying_owners", dryRun: true, ...body });

  it("без потвърден втори фактор → 403 MFA_REQUIRED", async () => {
    SESSION = {};
    const r = await post();
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("MFA_REQUIRED");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("остаряло потвърждение (step-up) → 403 MFA_STEP_UP, нищо не тръгва", async () => {
    SESSION = stale();
    const r = await post({ dryRun: false });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("MFA_STEP_UP");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("SUPER_USER (не е MAIN_OWNER) → 403, нищо не тръгва", async () => {
    USER = { ...USER, globalRole: "SUPER_USER" };
    const r = await post({ dryRun: false });
    expect(r.status).toBe(403);
    expect(sendMail).not.toHaveBeenCalled();
    expect(noticeAudit()).toHaveLength(0);
  });
});

describe("К17.3 — POST /api/admin/notices: Zod", () => {
  const post = (body) => request(app).post("/api/admin/notices").send({ subject: NOTICE.subject, text: NOTICE.text, audience: "paying_owners", dryRun: true, ...body });

  it.each([
    ["празна тема", { subject: "" }],
    ["тема 151 знака", { subject: "т".repeat(151) }],
    ["липсваща тема", { subject: undefined }],
    ["празен текст", { text: "" }],
    ["текст 5001 знака", { text: "т".repeat(5001) }],
    ["липсващ текст", { text: undefined }],
    ["непозната аудитория", { audience: "everyone" }],
  ])("%s → 400, нищо не тръгва", async (_name, over) => {
    const r = await post(over);
    expect(r.status).toBe(400);
    expect(sendMail).not.toHaveBeenCalled();
    expect(noticeAudit()).toHaveLength(0);
  });

  it("границите минават: тема 150 и текст 5000 знака", async () => {
    const r = await post({ subject: "т".repeat(150), text: "т".repeat(5000) });
    expect(r.status).toBe(200);
  });
});

describe("К17.3 — POST /api/admin/notices: поведение", () => {
  const post = (body = {}) => request(app).post("/api/admin/notices").send({ subject: NOTICE.subject, text: NOTICE.text, audience: "paying_owners", dryRun: false, ...body });

  it("dryRun → връща броя, нищо не тръгва, няма одит „изпратено“", async () => {
    const r = await post({ dryRun: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ recipients: 2, sent: 0, failed: 0, skippedNoEmail: 1 });
    expect(sendMail).not.toHaveBeenCalled();
    expect(noticeAudit()).toHaveLength(0);
  });

  it("истинско пращане → 202 { status: started, hash }; по един имейл на получател във фона; одит на името на администратора", async () => {
    const r = await post();
    expect(r.status).toBe(202);
    expect(r.body).toMatchObject({ status: "started", recipients: 2 });
    expect(r.body.hash).toMatch(/^[0-9a-f]{64}$/);
    await vi.waitFor(() => expect(finishedAudit()).toHaveLength(1));
    expect(sentTo().sort()).toEqual(["ana@example.org", "cat@example.org"]);
    expect(startedAudit()[0].actorId).toBe("admin1");
    expect(finishedAudit()[0].metadata).toMatchObject({ hash: r.body.hash, sent: 2, failed: 0 });
  });

  it("all_owners стига до собствениците на свободни сървъри", async () => {
    const r = await post({ audience: "all_owners" });
    expect(r.status).toBe(202);
    expect(r.body.recipients).toBe(3);
    await vi.waitFor(() => expect(finishedAudit()).toHaveLength(1));
    expect(sentTo()).toContain("bob@example.org");
  });

  // KB1: nginx дава 504 след 60 s; отговорът не бива да чака цикъла.
  it("KB1: отговорът идва, докато писмата още се пращат (без await на цикъла в заявката)", async () => {
    const gate = deferred();
    sendMail.mockImplementation(async () => { await gate.promise; return { ok: true }; });
    const r = await post();
    expect(r.status).toBe(202);
    expect(finishedAudit(), "заявката е чакала края на пращането").toHaveLength(0);
    gate.resolve();
    await vi.waitFor(() => expect(finishedAudit()).toHaveLength(1));
  });

  it("KB1: същото известие (тема, текст, аудитория) до 24 ч → 409 DUPLICATE_NOTICE, второ писмо не тръгва", async () => {
    const first = await post();
    expect(first.status).toBe(202);
    await vi.waitFor(() => expect(finishedAudit()).toHaveLength(1));
    const calls = sendMail.mock.calls.length;
    const again = await post();
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("DUPLICATE_NOTICE");
    expect(sendMail.mock.calls.length).toBe(calls);
    expect(startedAudit()).toHaveLength(1);
  });

  it("F5: друг текст не е дубликат, но смяна на аудиторията Е дубликат (платилите не получават два пъти)", async () => {
    expect((await post()).status).toBe(202);
    await vi.waitFor(() => expect(finishedAudit()).toHaveLength(1));
    const calls = sendMail.mock.calls.length;
    const other = await post({ audience: "all_owners" });
    expect(other.status).toBe(409);
    expect(other.body.code).toBe("DUPLICATE_NOTICE");
    expect(sendMail.mock.calls.length).toBe(calls);
    expect((await post({ text: "Друг текст." })).status).toBe(202);
    await vi.waitFor(() => expect(finishedAudit()).toHaveLength(2));
  });

  it("RT318-3: force:true пропуска проверката за дубли, пише CUSTOMER_NOTICE_FORCED без текста", async () => {
    expect((await post()).status).toBe(202);
    await vi.waitFor(() => expect(finishedAudit()).toHaveLength(1));
    const r = await post({ force: true });
    expect(r.status).toBe(202);
    await vi.waitFor(() => expect(finishedAudit()).toHaveLength(2));
    const forced = auditRows.filter((a) => a.action === "CUSTOMER_NOTICE_FORCED");
    expect(forced).toHaveLength(1);
    expect(forced[0].actorId).toBe("admin1");
    expect(forced[0].metadata).toMatchObject({ audience: "paying_owners", recipients: 2 });
    expect(forced[0].metadata.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(forced[0])).not.toContain(NOTICE.text);
    expect(JSON.stringify(forced[0])).not.toContain(NOTICE.subject);
  });

  it("RT318-3: force:false (по подразбиране) остава 409 DUPLICATE_NOTICE", async () => {
    expect((await post()).status).toBe(202);
    await vi.waitFor(() => expect(finishedAudit()).toHaveLength(1));
    expect((await post({ force: false })).status).toBe(409);
  });

  it("RT318-3: force при пращане в ход → пак 409 NOTICE_IN_PROGRESS", async () => {
    const gate = deferred();
    sendMail.mockImplementation(async () => { await gate.promise; return { ok: true }; });
    expect((await post()).status).toBe(202);
    const r = await post({ force: true });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("NOTICE_IN_PROGRESS");
    gate.resolve();
    await vi.waitFor(() => expect(finishedAudit()).toHaveLength(1));
  });

  it("KB1: STARTED по-стар от 24 ч не блокира", async () => {
    expect((await post()).status).toBe(202);
    await vi.waitFor(() => expect(finishedAudit()).toHaveLength(1));
    for (const row of auditRows) row.createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000);
    expect((await post()).status).toBe(202);
    await vi.waitFor(() => expect(finishedAudit()).toHaveLength(2));
  });

  it("KB1: проверката за дубликат е по одита, не по паметта на процеса (рестарт не я нулира)", async () => {
    const { raw } = await loadNotice();
    const s = await raw.sendCustomerNotice(NOTICE);
    await s.done;
    // Нищо в паметта: само редът STARTED в базата.
    vi.resetModules();
    const fresh = await import("../lib/customerNotice.js");
    await expect(fresh.sendCustomerNotice(NOTICE)).rejects.toMatchObject({ code: "DUPLICATE_NOTICE" });
  });

  it("KB1: срив във фона не пада процеса; грешката е в лога без адреси, FINISHED пак се пише", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    sendMail.mockRejectedValue(new Error("boom ana@example.org"));
    const r = await post();
    expect(r.status).toBe(202);
    await vi.waitFor(() => expect(finishedAudit()).toHaveLength(1));
    expect(finishedAudit()[0].metadata).toMatchObject({ sent: 0, failed: 2 });
    const logged = [...err.mock.calls, ...warn.mock.calls].flat().map(String).join("\n");
    expect(logged).not.toContain("example.org");
    err.mockRestore(); warn.mockRestore();
  });

  it("изключена поща → 503 MAIL_DISABLED, нищо не тръгва и няма одит", async () => {
    mailEnabled.mockReturnValue(false);
    const r = await post();
    expect(r.status).toBe(503);
    expect(r.body.code).toBe("MAIL_DISABLED");
    expect(sendMail).not.toHaveBeenCalled();
    expect(noticeAudit()).toHaveLength(0);
  });

  it("изключена поща + dryRun → броят пак се връща (отговорът е 200 или 503 MAIL_DISABLED, но с броя)", async () => {
    mailEnabled.mockReturnValue(false);
    const r = await post({ dryRun: true });
    expect([200, 503]).toContain(r.status);
    if (r.status === 503) expect(r.body.code).toBe("MAIL_DISABLED");
    expect(r.body.recipients).toBe(2);
    expect(sendMail).not.toHaveBeenCalled();
  });
});
