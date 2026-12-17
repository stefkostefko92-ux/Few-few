// backend/src/__tests__/roundRobinSupportRoles.test.js
// 3.18.0, К10.1–К10.2 (docs/AGENCY_REMOVAL_SPEC.md) — round-robin дава тикети само на хора с
// поддръжна роля. Писани ПРЕДИ кода.
//   К10.1 `pickNextAssignee(serverId, botToken, { supportRoleIds })`; ролите идват от панела
//         или от `normalizeTicketSettings(form.ticketSettings).supportRoleIds` (POST /bot/ticket/create).
//   К10.2 Член без поддръжна роля на този панел/форма се прескача: няма TICKET_ASSIGNED, няма ЛС,
//         няма User запис. Без зададени роли поведението е днешното (член и не бот).
//         Счетоводството на индекса (roundRobin.js:95-105) не се мени.
// Всичко се изпълнява: реалният roundRobin.js и реалният маршрут, с подменени Prisma/Discord REST.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.API_SECRET = "test-bot-secret";
process.env.BOT_TOKEN = "main-bot-token";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const discordRequest = vi.fn();
vi.mock("../lib/discordRest.js", async (orig) => ({ ...(await orig()), discordRequest: (...a) => discordRequest(...a) }));

vi.mock("../lib/premium.js", async (orig) => ({
  ...(await orig()),
  getServerTier: vi.fn(async () => ({ plan: "premium", isPremium: true, hasWhiteLabel: false })),
  requirePremium: () => (req, res, next) => next(),
}));

const fireWebhooks = vi.fn(() => Promise.resolve());
vi.mock("../services/webhooks.js", async (orig) => ({ ...(await orig()), fireWebhooks }));

const notifyBot = vi.fn(() => Promise.resolve(null));
const dmUser = vi.fn();
vi.mock("../services/botNotifier.js", () => ({
  notifyBot, notifyBotVerbose: vi.fn(() => Promise.resolve({ ok: true })), dmUser,
  sendTicketReply: vi.fn(() => Promise.resolve({ ok: true })), reconcileWhitelabel: vi.fn(),
}));

vi.mock("../middleware/auth.js", () => ({
  requireBotSecret: (req, res, next) => next(),
  requireAuth: (req, res, next) => next(),
  loadUser: (req, res, next) => { req.user = { id: "staff1", username: "staff" }; next(); },
  requireServerAdmin: (req, res, next) => next(),
}));
vi.mock("../lib/crypto.js", () => ({ decrypt: vi.fn() }));
vi.mock("../utils/archive.js", () => ({ generateHtmlTranscript: () => "<html></html>" }));
vi.mock("../lib/transcriptAtRest.js", async (orig) => ({ ...(await orig()), sealTranscript: (x) => x, openTranscript: (x) => x }));
vi.mock("../lib/archiveToken.js", () => ({
  ensureArchiveToken: vi.fn(async () => "tok"),
  tokenizedArchiveUrl: (id, t) => `/archive/ticket/${id}?t=${t}`,
  archiveTokenMatches: () => true,
}));
vi.mock("../lib/auditLog.js", () => ({ writeAudit: vi.fn(async () => true) }));
vi.mock("../lib/game/xp.js", () => ({ awardTicketSlaXp: vi.fn(() => Promise.resolve()), grantXpOnce: vi.fn(() => Promise.resolve()), XP_REWARDS: {} }));

const { pickNextAssignee } = await import("../services/roundRobin.js");
const { default: botRouter } = await import("../routes/bot.js");

const SID = "222222222222222222";
const A = "300000000000000001", B = "300000000000000002", C = "300000000000000003";
const CREATOR = "500000000000000001";
const ROLE_SUPPORT = "600000000000000001";
const ROLE_SUPPORT_2 = "600000000000000002";
const ROLE_OTHER_PANEL = "600000000000000009";
const memberUrl = (id) => `https://discord.com/api/v10/guilds/${SID}/members/${id}`;
const asked = () => discordRequest.mock.calls.map((c) => c[0].url);

/** Get Guild Member по ID: ролите и дали е бот се задават от теста; непосочен → не е в сървъра (404/10007). */
let MEMBERS;
beforeEach(() => {
  vi.clearAllMocks();
  MEMBERS = {};
  discordRequest.mockImplementation(async ({ url }) => {
    const id = url.split("/").pop();
    const m = MEMBERS[id];
    if (!m) throw Object.assign(new Error("Unknown Member"), { response: { status: 404, data: { code: 10007 } } });
    return { data: { user: { id, bot: Boolean(m.bot) }, ...("roles" in m ? { roles: m.roles } : {}) } };
  });
});

function rrServer(staff, extra = {}) {
  return { id: SID, roundRobinEnabled: true, roundRobinStaffIds: staff, roundRobinIndex: 0, customBotToken: null, customBotPausedAt: null, ...extra };
}

// ─── К10.1/К10.2 — pickNextAssignee с поддръжни роли ─────────────────────────
describe("К10.1/К10.2 — pickNextAssignee(serverId, botToken, { supportRoleIds })", () => {
  let counter;
  beforeEach(() => {
    counter = 0;
    prismaMock.server.findUnique.mockResolvedValue(rrServer([A, B, C]));
    prismaMock.server.update.mockImplementation(async ({ data }) => ({ roundRobinIndex: (counter += data.roundRobinIndex.increment) }));
    prismaMock.server.updateMany.mockImplementation(async ({ where, data }) => {
      if (where.roundRobinIndex !== counter) return { count: 0 };
      counter += data.roundRobinIndex.increment;
      return { count: 1 };
    });
  });

  it("К10.2: член без поддръжна роля се прескача — следващият с роля е избраният", async () => {
    MEMBERS = { [A]: { roles: [] }, [B]: { roles: [ROLE_SUPPORT] }, [C]: { roles: [ROLE_SUPPORT] } };
    expect(await pickNextAssignee(SID, "tok", { supportRoleIds: [ROLE_SUPPORT] })).toBe(B);
    expect(asked()).toEqual([memberUrl(A), memberUrl(B)]);
  });

  it("К10.2: достатъчна е ЕДНА от поддръжните роли на панела", async () => {
    MEMBERS = { [A]: { roles: ["700000000000000001"] }, [B]: { roles: ["700000000000000001", ROLE_SUPPORT_2] }, [C]: { roles: [] } };
    expect(await pickNextAssignee(SID, "tok", { supportRoleIds: [ROLE_SUPPORT, ROLE_SUPPORT_2] })).toBe(B);
  });

  it("К10.2: роля от ДРУГ панел не стига — съвпада се точно по ID, не по префикс", async () => {
    MEMBERS = {
      [A]: { roles: [ROLE_OTHER_PANEL] },
      [B]: { roles: [ROLE_SUPPORT + "0"] }, // ID, което започва като поддръжната роля
      [C]: { roles: [ROLE_SUPPORT] },
    };
    expect(await pickNextAssignee(SID, "tok", { supportRoleIds: [ROLE_SUPPORT] })).toBe(C);
  });

  it("К10.2: никой от списъка няма роля → null, без хвърляне, и най-много 5 справки", async () => {
    const ids = Array.from({ length: 8 }, (_, k) => `30000000000000001${k}`);
    prismaMock.server.findUnique.mockResolvedValue(rrServer(ids));
    for (const id of ids) MEMBERS[id] = { roles: [] };
    expect(await pickNextAssignee(SID, "tok", { supportRoleIds: [ROLE_SUPPORT] })).toBeNull();
    expect(discordRequest).toHaveBeenCalledTimes(5);
  });

  it("К10.2: бот с поддръжна роля пак не се назначава", async () => {
    MEMBERS = { [A]: { bot: true, roles: [ROLE_SUPPORT] }, [B]: { roles: [ROLE_SUPPORT] }, [C]: { roles: [ROLE_SUPPORT] } };
    expect(await pickNextAssignee(SID, "tok", { supportRoleIds: [ROLE_SUPPORT] })).toBe(B);
  });

  it("К10.2: отговор без `roles` при зададени роли = няма доказателство → прескача (затворено при съмнение)", async () => {
    MEMBERS = { [A]: {}, [B]: { roles: [ROLE_SUPPORT] }, [C]: { roles: [ROLE_SUPPORT] } };
    expect(await pickNextAssignee(SID, "tok", { supportRoleIds: [ROLE_SUPPORT] })).toBe(B);
  });

  it("К10.2: напуснал (404/10007) пак се прескача, а ролевият филтър продължава към следващия", async () => {
    MEMBERS = { [B]: { roles: [] }, [C]: { roles: [ROLE_SUPPORT] } }; // A не е в сървъра
    expect(await pickNextAssignee(SID, "tok", { supportRoleIds: [ROLE_SUPPORT] })).toBe(C);
    expect(asked()).toEqual([memberUrl(A), memberUrl(B), memberUrl(C)]);
  });

  // Без зададени роли — днешното поведение (контрола: проверява, че ролевият филтър не е „винаги включен“).
  it.each([
    ["без трети аргумент", undefined],
    ["празен обект", {}],
    ["supportRoleIds: []", { supportRoleIds: [] }],
    ["supportRoleIds: undefined", { supportRoleIds: undefined }],
  ])("К10.2: %s → днешното поведение (член и не бот, без поглед в ролите)", async (_name, opts) => {
    MEMBERS = { [A]: { roles: [] }, [B]: { roles: [] }, [C]: { roles: [] } };
    const got = opts === undefined ? await pickNextAssignee(SID, "tok") : await pickNextAssignee(SID, "tok", opts);
    expect(got).toBe(A);
  });

  it("К10.2: счетоводството на индекса не се мени — един прескочен (k=1) вдига брояча с 1 условно", async () => {
    MEMBERS = { [A]: { roles: [] }, [B]: { roles: [ROLE_SUPPORT] }, [C]: { roles: [ROLE_SUPPORT] } };
    expect(await pickNextAssignee(SID, "tok", { supportRoleIds: [ROLE_SUPPORT] })).toBe(B);
    expect(prismaMock.server.update).toHaveBeenCalledTimes(1);
    expect(prismaMock.server.updateMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.server.updateMany.mock.calls[0][0]).toEqual({
      where: { id: SID, roundRobinIndex: 1 },
      data: { roundRobinIndex: { increment: 1 } },
    });
  });

  it("К10.2: без прескачане (k=0) няма корекция на индекса", async () => {
    MEMBERS = { [A]: { roles: [ROLE_SUPPORT] }, [B]: { roles: [ROLE_SUPPORT] }, [C]: { roles: [ROLE_SUPPORT] } };
    expect(await pickNextAssignee(SID, "tok", { supportRoleIds: [ROLE_SUPPORT] })).toBe(A);
    expect(prismaMock.server.updateMany).not.toHaveBeenCalled();
  });

  it("К10.2: човек без роля в средата не получава тикети, а останалите делят поравно (KD3 важи и тук)", async () => {
    MEMBERS = { [A]: { roles: [ROLE_SUPPORT] }, [B]: { roles: [] }, [C]: { roles: [ROLE_SUPPORT] } };
    const tally = { [A]: 0, [B]: 0, [C]: 0 };
    for (let i = 0; i < 12; i++) tally[await pickNextAssignee(SID, "tok", { supportRoleIds: [ROLE_SUPPORT] })]++;
    expect(tally).toEqual({ [A]: 6, [B]: 0, [C]: 6 });
  });
});

// ─── К10.1/К10.2 — маршрутът POST /api/bot/ticket/create ─────────────────────
describe("К10.1/К10.2 — POST /api/bot/ticket/create подава ролите на панела или формата", () => {
  const RF = "400000000000000001"; // роля на формата
  const RP = "400000000000000002"; // роля на панела
  const CHANNEL = "333333333333333333";

  /** Prisma връща само избраните полета — като истинската. */
  const selecting = (full) => async (args) => {
    const sel = args?.select;
    if (!sel) return full;
    return Object.fromEntries(Object.keys(sel).filter((k) => sel[k]).map((k) => [k, full[k]]));
  };

  const panelRow = (over = {}) => ({
    id: "p1", serverId: SID, name: "Support", maxOpenPerUser: 5, maxOpenPerUserPanel: null,
    defaultPriority: "NORMAL", supportRoleIds: [RP], ...over,
  });
  const formRow = (settings) => ({ id: "f1", name: "Форма", ticketSettings: settings });

  let tally;
  beforeEach(() => {
    prismaMock.server.findUnique.mockResolvedValue(rrServer([A, B]));
    let counter = 0;
    prismaMock.server.update.mockImplementation(async ({ data }) => ({ roundRobinIndex: (counter += data.roundRobinIndex.increment) }));
    prismaMock.server.updateMany.mockImplementation(async ({ where, data }) => {
      if (where.roundRobinIndex !== counter) return { count: 0 };
      counter += data.roundRobinIndex.increment;
      return { count: 1 };
    });
    prismaMock.ticket.count.mockResolvedValue(0);
    prismaMock.panel.update.mockResolvedValue({ ticketCounter: 1, counterPadding: 4 });
    prismaMock.ticket.create.mockImplementation(async ({ data }) => ({ id: "t1", number: 1, ...data }));
    prismaMock.user.upsert.mockResolvedValue({});
    tally = null;
  });

  const create = async (body) => {
    const a = express(); a.use(express.json()); a.use("/api/bot", botRouter);
    const res = await request(a).post("/api/bot/ticket/create").set("x-bot-secret", "test-bot-secret")
      .send({ serverId: SID, creatorId: CREATOR, channelId: CHANNEL, ...body });
    await new Promise((r) => setTimeout(r, 20)); // TICKET_ASSIGNED тръгва асинхронно след отговора
    return res;
  };
  const assignedEvents = () => notifyBot.mock.calls.filter((c) => c[0] === "TICKET_ASSIGNED");
  const stubbedIds = () => prismaMock.user.upsert.mock.calls.map((c) => c[0].where.id);

  it("К10.1: бутон без форма → ролите са на панела; член без тях се прескача, избира се този с роля", async () => {
    prismaMock.panel.findFirst.mockImplementation(selecting(panelRow({ supportRoleIds: [RP] })));
    MEMBERS = { [A]: { roles: [] }, [B]: { roles: [RP] } };

    const res = await create({ panelId: "p1" });

    expect(res.status).toBe(200);
    expect(prismaMock.ticket.create.mock.calls[0][0].data).toMatchObject({ assigneeId: B, status: "CLAIMED" });
    expect(res.body.assigneeId).toBe(B);
    expect(assignedEvents()).toHaveLength(1);
    expect(assignedEvents()[0][1]).toMatchObject({ assigneeId: B, ticketId: "t1" });
    expect(stubbedIds()).not.toContain(A);
  });

  it("К10.1: тикет от форма → ролите са от normalizeTicketSettings(form.ticketSettings), НЕ от панела", async () => {
    prismaMock.panel.findFirst.mockImplementation(selecting(panelRow({ supportRoleIds: [RP] })));
    prismaMock.form.findFirst.mockImplementation(selecting(formRow({ supportRoleIds: [RF] })));
    MEMBERS = { [A]: { roles: [RP] }, [B]: { roles: [RF] } }; // A е екип на панела, B е екип на формата

    const res = await create({ panelId: "p1", formId: "f1" });

    expect(res.status).toBe(200);
    expect(res.body.assigneeId).toBe(B);
    expect(assignedEvents()[0][1]).toMatchObject({ assigneeId: B });
    expect(stubbedIds()).not.toContain(A);
  });

  it("К10.2: никой няма нужната роля → тикетът е OPEN без назначен, без TICKET_ASSIGNED, без ЛС и без User запис за персонала", async () => {
    prismaMock.panel.findFirst.mockImplementation(selecting(panelRow({ supportRoleIds: [RP] })));
    MEMBERS = { [A]: { roles: [] }, [B]: { roles: [ROLE_OTHER_PANEL] } };

    const res = await create({ panelId: "p1" });

    expect(res.status).toBe(200);
    expect(prismaMock.ticket.create.mock.calls[0][0].data).toMatchObject({ assigneeId: null, status: "OPEN" });
    expect(assignedEvents()).toHaveLength(0);
    expect(dmUser).not.toHaveBeenCalled();
    expect(stubbedIds()).toEqual([CREATOR]);
  });

  it("К10.2: форма с празен екип значи празно (не наследява панела) → днешното поведение: първият член без поглед в ролите", async () => {
    prismaMock.panel.findFirst.mockImplementation(selecting(panelRow({ supportRoleIds: [RP] })));
    prismaMock.form.findFirst.mockImplementation(selecting(formRow({ supportRoleIds: [] })));
    MEMBERS = { [A]: { roles: [] }, [B]: { roles: [] } };

    const res = await create({ panelId: "p1", formId: "f1" });

    expect(res.status).toBe(200);
    expect(res.body.assigneeId).toBe(A);
  });

  it("К10.2: панел без зададени поддръжни роли → днешното поведение (контрола)", async () => {
    prismaMock.panel.findFirst.mockImplementation(selecting(panelRow({ supportRoleIds: [] })));
    MEMBERS = { [A]: { roles: [] }, [B]: { roles: [] } };

    const res = await create({ panelId: "p1" });

    expect(res.status).toBe(200);
    expect(res.body.assigneeId).toBe(A);
    expect(assignedEvents()).toHaveLength(1);
  });
});
