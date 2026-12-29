// backend/src/__tests__/tos3251.test.js
// 3.25.1 — правилата на Discord и нашите документи (docs/TOS_3251_SPEC.md). Номерът на критерия е в името на теста.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../services/botNotifier.js", () => ({ notifyBot: vi.fn() }));

const UID = "123456789012345678";
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req, _res, next) => { req.session = { userId: UID }; next(); },
  loadUser: (req, _res, next) => { req.user = { id: UID, username: "stefan", globalRole: "USER" }; next(); },
}));

const { eraseDiscordUser, summarizeDiscordUser } = await import("../lib/dsr.js");
const { default: gdprRouter, subjectRightsLimiter } = await import("../routes/gdpr.js");

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const flat = (p) => read(p).replace(/\s+/g, " ");
const section = (doc, from, to) => {
  const a = doc.indexOf(from);
  expect(a, `липсва „${from}“`).toBeGreaterThan(-1);
  const b = to ? doc.indexOf(to, a + from.length) : -1;
  return doc.slice(a, b === -1 ? undefined : b);
};

beforeEach(async () => {
  vi.resetAllMocks();
  await subjectRightsLimiter.resetKey(UID);
  prismaMock.$transaction.mockImplementation(async (arg) => (typeof arg === "function" ? arg(prismaMock) : Promise.all(arg)));
  prismaMock.user.findUnique.mockResolvedValue({ id: UID, globalRole: "USER" });
  prismaMock.server.count.mockResolvedValue(0);
  for (const m of ["ticketMessage", "ticket", "shopPurchase", "giveaway", "tempRole", "server"]) prismaMock[m].findMany.mockResolvedValue([]);
});

describe("ТС1 — изтриването не чака края на абонамента (Developer Terms §5(b))", () => {
  it("ТС1.1/ТС1.3: с платен план трие и връща на колко сървъра има такъв", async () => {
    prismaMock.server.count.mockResolvedValue(2);
    const r = await eraseDiscordUser(UID, { scope: "full", via: "bot", requestedBy: UID });
    expect(r).toMatchObject({ ok: true, scope: "full", subscriptions: { servers: 2 } });
    expect(prismaMock.user.update).toHaveBeenCalled();
    expect(prismaMock.pollVote.deleteMany).toHaveBeenCalled();
    const audit = prismaMock.auditLog.create.mock.calls.map((c) => c[0].data).find((d) => d.action === "DSR_ERASED");
    expect(audit.metadata.activeSubscriptions).toBe(2);
  });

  it("ТС1.2: записът за абонамента и собственикът на сървъра не се пипат", async () => {
    prismaMock.server.count.mockResolvedValue(1);
    await eraseDiscordUser(UID, { scope: "full", via: "bot", requestedBy: UID });
    const touched = [...prismaMock.server.update.mock.calls, ...prismaMock.server.updateMany.mock.calls].flatMap((c) => Object.keys(c[0].data));
    expect(touched).toContain("customBotToken");
    expect(touched.filter((k) => /stripe|discord(Entitlement|Subscription)|plan|premium|owner|grant/i.test(k))).toEqual([]);
  });

  it("ТС1.4: служебният акаунт пак се отказва", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: UID, globalRole: "SUPPORT_STAFF" });
    expect(await eraseDiscordUser(UID)).toMatchObject({ ok: false, code: "STAFF_ACCOUNT" });
  });

  it("ТС1.6: таблото трие с платен план и връща броя", async () => {
    prismaMock.server.count.mockResolvedValue(1);
    const app = express();
    app.use(express.json());
    app.use("/api/gdpr", gdprRouter);
    const res = await request(app).post("/api/gdpr/delete-account").send({ confirmDiscordId: UID });
    expect(res.status).toBe(200);
    expect(res.body.activeSubscriptions).toBe(1);
    expect(prismaMock.user.update).toHaveBeenCalled();
  });

  it("ТС1.6 (ревю): паднало броене не е „няма абонамент“ — изтриването минава, а отговорът и одитът казват „не е проверено“", async () => {
    prismaMock.server.count.mockRejectedValue(new Error("connection lost"));
    expect(await eraseDiscordUser(UID, { via: "bot", requestedBy: UID })).toMatchObject({ ok: true, subscriptions: { servers: null } });
    const audit = prismaMock.auditLog.create.mock.calls.map((c) => c[0].data).find((d) => d.action === "DSR_ERASED");
    expect(audit.metadata.activeSubscriptions).toBeNull();
    const app = express();
    app.use(express.json());
    app.use("/api/gdpr", gdprRouter);
    const res = await request(app).post("/api/gdpr/delete-account").send({ confirmDiscordId: UID });
    expect(res.status).toBe(200);
    expect(res.body.activeSubscriptions).toBeNull();
    expect(res.body.message).toMatch(/could not check/);
    expect(res.body.message).toMatch(/User Settings → Subscriptions/);
  });

  it("ТС1.1: отказът ACTIVE_SUBSCRIPTIONS го няма никъде в кода", () => {
    for (const f of ["backend/src/lib/dsr.js", "backend/src/routes/gdpr.js", "backend/src/routes/adminOps.js", "bot/src/commands/privacy.js", "frontend/src/pages/AdminOpsTabs.jsx"]) {
      expect(read(f), f).not.toMatch(/ACTIVE_SUBSCRIPTIONS|active paid subscriptions are refused/);
    }
  });
});

describe("ТС2 — какво пазим, видимо докрай", () => {
  it("ТС2.1: обобщението брои гласовете, участията и броячите на форми", async () => {
    prismaMock.pollVote.count.mockResolvedValue(4);
    prismaMock.giveawayEntry.count.mockResolvedValue(3);
    prismaMock.formCooldown.count.mockResolvedValue(2);
    const { counts } = await summarizeDiscordUser(UID);
    expect(counts).toMatchObject({ pollVotes: 4, giveawayEntries: 3, formCooldowns: 2 });
  });

  it("ТС2.2: ROPA има дейност 25 със срока от кода; DPA 2.3 ги изброява", () => {
    const a = section(flat("legal/ROPA.md"), "## Processing Activity 25 ");
    for (const re of [/poll/i, /giveaway/i, /form/i, /PollVote/, /GiveawayEntry/, /FormCooldown/, /dataRetention\.js/, /dsr\.js/, /30 days/]) expect(a, String(re)).toMatch(re);
    const s23 = section(flat("legal/DPA.md"), "2.3 ", "2.4 ");
    for (const re of [/poll votes/i, /giveaway entries/i, /role snapshots/i, /verification attempts/i, /server structure backups/i, /webhook/i]) expect(s23, String(re)).toMatch(re);
  });
});

describe("ТС5/ТС6 — DPA е договор, не чернова", () => {
  const dpa = flat("legal/DPA.md");
  it("ТС5.4: без вътрешни бележки, пътища от репото и място за попълване", () => {
    expect(dpa).not.toMatch(/\[Customer Name\]|deploy\/RELEASE|audit 2026|legal\/|\.js\b/);
    expect(dpa).toMatch(/accepts the Supreme Bot Terms of Service/);
  });
  it("ТС6: всяка версия е записана веднъж, най-новата е 1.8", () => {
    const versions = [...read("legal/DPA.md").matchAll(/^- \*\*(\d\.\d)\*\*/gm)].map((m) => m[1]);
    expect(versions[0]).toBe("1.8");
    expect(new Set(versions).size).toBe(versions.length);
    expect(dpa).toMatch(/\*\*Version:\*\* 1\.8\b/);
  });
  it("ТС6: 2.5 и 9.2 казват истинския остатък; данните се трият, не се анонимизират", () => {
    const s25 = section(dpa, "2.5 ", "## 3.");
    for (const re of [/assignee/, /closed it/, /priority/, /reopen/, /rating/]) expect(s25, String(re)).toMatch(re);
    const s9 = section(dpa, "9.2 ", "9.3 ");
    expect(s9).not.toMatch(/anonymi[sz]e/i);
    expect(s9).toMatch(/30 days after the bot is removed/);
    expect(s9).toMatch(/90 days/);
    expect(s9).toMatch(/owner's Discord ID/);
  });
  it("ТС6: чл. 28(3)(е), последната алинея на 28(3) и 28(4)", () => {
    expect(dpa).toMatch(/Articles 32 to 36/);
    expect(dpa).toMatch(/immediately if, in its opinion, an instruction infringes/);
    expect(dpa).toMatch(/same data protection obligations/);
    expect(dpa).toMatch(/remains fully liable/);
  });
  it("ТС6 (ревю): чл. 28(3)(а), (ж) и (з) — трансфери, връщане на данните, одит от упълномощен; 1.8 влиза в сила еднозначно", () => {
    expect(dpa).toMatch(/including with regard to transfers of personal data to a third country/);
    const s91 = section(dpa, "9.1 ", "9.2 ");
    expect(s91, "износът не дава настройките на панели и форми").not.toMatch(/panel and form configuration\) from the dashboard/);
    expect(s91).toMatch(/Free tier/);
    expect(section(dpa, "10.2 ", "## 11")).toMatch(/auditor mandated by Customer/);
    expect(section(dpa, "- **1.8** ", "- **1.7** ")).toMatch(/first accepts the Terms of Service[^.]*\. For a Customer who accepted an earlier version, the new obligation in 3\.1 is a material change/);
  });
  it("ТС1.1/ТС2.2 (ревю): регистърът не казва, че абонаментът спира изтриването; грантът и историята на възстановяванията са описани", () => {
    const ropa = flat("legal/ROPA.md");
    expect(ropa).not.toMatch(/active paid subscriptions are refused/);
    expect(section(ropa, "## Processing Activity 21 ", "## Processing Activity 22 ")).toMatch(/person who started the restore/);
    expect(section(dpa, "9.2 ", "9.3 ")).toMatch(/person who started the restore/);
    for (const f of ["legal/ROPA.md", "frontend/src/pages/PrivacyPage.jsx"]) {
      expect(flat(f), f).not.toMatch(/still holds an active paid subscription|unless a paid subscription is active/);
    }
    for (const f of ["legal/DPA.md", "legal/ROPA.md", "frontend/src/pages/PrivacyPage.jsx", "bot/src/commands/privacy.js"]) {
      expect(flat(f), `${f}: броячът се пази за всяка форма (services/applicationSubmit.js)`).not.toMatch(/form that has a limit|limited forms/i);
    }
  });
  it("ТС6: ROPA — получатели след местене, основание по чл. 28, IP при сигнал, забрана за чувствителни данни", () => {
    const ropa = flat("legal/ROPA.md");
    expect(section(ropa, "## Processing Activity 2 ", "## Processing Activity 3 ")).toMatch(/every role that the new category gives access to/);
    for (const [n, next] of [[2, 3], [3, 4]]) {
      expect(section(ropa, `## Processing Activity ${n} `, `## Processing Activity ${next} `)).toMatch(/\*\*Legal basis\*\* \| [^|]*Article 28/);
    }
    expect(section(ropa, "## Processing Activity 7 ", "## Processing Activity 8 ")).toMatch(/Reporter's Discord ID and IP address/);
    expect(section(ropa, "## Processing Activity 3 ", "## Processing Activity 4 ")).toMatch(/not allowed/i);
  });
});

describe("ТС7 — документите за Discord", () => {
  it("ТС7.1: отговорите са за 3.25.1 и казват изключението за служебните акаунти", () => {
    const d = flat("docs/DISCORD_VERIFICATION.md").replace(/ > /g, " ");
    expect(d).toMatch(/готовите отговори \(v3\.25\.1\)/);
    expect(d).toMatch(/\*\*3\.25\.1 е деплойната\*\*/);
    expect(d).toMatch(/even while a subscription is active/);
    expect(d).toMatch(/platform staff accounts/i);
  });
  it("ТС7.2/ТС7.3: датата на Paid Services Terms и истинският път за сигнали", () => {
    expect(flat("docs/DISCORD_MONETIZATION.md")).toMatch(/Paid Services Terms — Effective 15\.12\.2026/);
    expect(read("docs/DISCORD_COMPLIANCE.md").split("\n").find((l) => l.startsWith("| 8–14 |"))).toMatch(/Terms §7\.1/);
  });
});
