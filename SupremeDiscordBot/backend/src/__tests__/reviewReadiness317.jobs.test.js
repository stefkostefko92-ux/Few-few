// backend/src/__tests__/reviewReadiness317.jobs.test.js
// 3.17.0 — готовност за прегледа в Discord (docs/DISCORD_REVIEW_SPEC.md). Писани ПРЕДИ кода.
//   Р3.4 — при сваляне срокът над базовия (безсрочно или над 30) става 30; иначе изборът остава.
//   Р3.5 — нощната метла маха и съобщенията, не само готовия HTML, когато срокът на сървъра изтече.
//   Р4.3 — ЛС-то на капана за спам ботове е изключено по подразбиране; изричното „да“ остава.
//   Р5.3–Р5.5 — разпределянето по ред проверява само изброените хора, по един, без списъка с членове.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
const discordRequest = vi.fn();
vi.mock("../lib/discordRest.js", () => ({ discordRequest: (...a) => discordRequest(...a) }));
let PREMIUM = true;
vi.mock("../lib/premium.js", async (orig) => ({
  ...(await orig()),
  getServerTier: vi.fn(async () => ({ isPremium: PREMIUM, plan: PREMIUM ? "premium" : "free" })),
}));

const SID = "222222222222222222";
beforeEach(() => { vi.clearAllMocks(); PREMIUM = true; });
const { pickNextAssignee } = await import("../services/roundRobin.js");
const { syncServerPaidFlag } = await import("../lib/premium.js");
const hp = await import("../lib/honeypot.js");

// ─── Р5 — разпределяне по ред по изричен списък ──────────────────────────────
describe("Р5 — pickNextAssignee по roundRobinStaffIds", () => {
  const A = "300000000000000001", B = "300000000000000002", C = "300000000000000003";
  const urls = () => discordRequest.mock.calls.map((c) => c[0].url);
  let counter;
  beforeEach(() => {
    counter = 0;
    prismaMock.server.findUnique.mockResolvedValue({ roundRobinEnabled: true, roundRobinStaffIds: [A, B, C], roundRobinIndex: 0 });
    prismaMock.server.update.mockImplementation(async () => ({ roundRobinIndex: ++counter }));
    prismaMock.server.updateMany.mockResolvedValue({ count: 1 });
    discordRequest.mockImplementation(async ({ url }) => ({ data: { user: { id: url.split("/").pop(), bot: false }, roles: [] } }));
  });

  it("Р5.3: ротация по реда в списъка, по една справка Get Guild Member", async () => {
    expect(await pickNextAssignee(SID, "tok")).toBe(A);
    expect(await pickNextAssignee(SID, "tok")).toBe(B);
    expect(await pickNextAssignee(SID, "tok")).toBe(C);
    expect(await pickNextAssignee(SID, "tok")).toBe(A);
    expect(urls()).toEqual([A, B, C, A].map((id) => `https://discord.com/api/v10/guilds/${SID}/members/${id}`));
  });

  it("Р5.5: напусналият (404) се прескача — следващият по ред", async () => {
    discordRequest.mockImplementation(async ({ url }) => {
      if (url.endsWith(A)) throw Object.assign(new Error("Unknown Member"), { response: { status: 404 } });
      return { data: { user: { id: url.split("/").pop(), bot: false }, roles: [] } };
    });
    expect(await pickNextAssignee(SID, "tok")).toBe(B);
  });

  // 3.17.1 (Изпитателят, izpitatelya-4): тестът за бюджета спира на 2 заявки и не различава
  // таван 5 от 50. Тук Discord отговаря веднага, значи спира само таванът.
  it("Р5.5: стар списък с 8 напуснали → най-много 5 справки за тикет, после null", async () => {
    const ids = Array.from({ length: 8 }, (_, k) => `30000000000000001${k}`);
    prismaMock.server.findUnique.mockResolvedValue({ roundRobinEnabled: true, roundRobinStaffIds: ids, roundRobinIndex: 0 });
    discordRequest.mockImplementation(async () => {
      throw Object.assign(new Error("Unknown Member"), { response: { status: 404, data: { code: 10007 } } });
    });
    expect(await pickNextAssignee(SID, "tok")).toBeNull();
    expect(discordRequest).toHaveBeenCalledTimes(5);
    expect(urls()).toEqual(ids.slice(0, 5).map((id) => `https://discord.com/api/v10/guilds/${SID}/members/${id}`));
  });

  // KD3 (финално ревю, Кодаджията): броячът се вдигаше с 1 на тикет, а прескоченият
  // напуснал човек прехвърляше своя ред на следващия → той поемаше двоен дял.
  // KB2: корекцията е условна — само ако никой друг тикет не е взел индекс междувременно.
  const conditionalSkip = () => prismaMock.server.updateMany.mockImplementation(async ({ where, data }) => {
    if (where.roundRobinIndex !== counter) return { count: 0 };
    counter += data.roundRobinIndex.increment;
    return { count: 1 };
  });

  it("KD3: напуснал в списъка не дава двоен дял на следващия — живите делят поравно", async () => {
    prismaMock.server.update.mockImplementation(async ({ data }) => ({ roundRobinIndex: (counter += data.roundRobinIndex.increment) }));
    conditionalSkip();
    discordRequest.mockImplementation(async ({ url }) => {
      if (url.endsWith(A)) throw Object.assign(new Error("Unknown Member"), { response: { status: 404 } });
      return { data: { user: { id: url.split("/").pop(), bot: false }, roles: [] } };
    });
    const tally = { [B]: 0, [C]: 0 };
    for (let i = 0; i < 30; i++) tally[await pickNextAssignee(SID, "tok")]++;
    expect(tally).toEqual({ [B]: 15, [C]: 15 });
  });

  it("KD3: без прескачане броячът се вдига точно с 1 (без излишна заявка към базата)", async () => {
    prismaMock.server.update.mockImplementation(async ({ data }) => ({ roundRobinIndex: (counter += data.roundRobinIndex.increment) }));
    expect(await pickNextAssignee(SID, "tok")).toBe(A);
    expect(prismaMock.server.update).toHaveBeenCalledTimes(1);
    expect(prismaMock.server.updateMany).not.toHaveBeenCalled();
  });

  it("KD3 (Изпитателят): двама напуснали (k=2) → броячът отива с 2 след избрания; живите делят поравно", async () => {
    const D = "300000000000000004";
    prismaMock.server.findUnique.mockResolvedValue({ roundRobinEnabled: true, roundRobinStaffIds: [A, B, C, D], roundRobinIndex: 0 });
    prismaMock.server.update.mockImplementation(async ({ data }) => ({ roundRobinIndex: (counter += data.roundRobinIndex.increment) }));
    conditionalSkip();
    discordRequest.mockImplementation(async ({ url }) => {
      if (url.endsWith(A) || url.endsWith(B)) throw Object.assign(new Error("Unknown Member"), { response: { status: 404 } });
      return { data: { user: { id: url.split("/").pop(), bot: false }, roles: [] } };
    });
    const tally = { [C]: 0, [D]: 0 };
    for (let i = 0; i < 20; i++) tally[await pickNextAssignee(SID, "tok")]++;
    expect(tally).toEqual({ [C]: 10, [D]: 10 });
    expect(prismaMock.server.updateMany.mock.calls[0][0].data).toEqual({ roundRobinIndex: { increment: 2 } });
  });

  it("KB2 (Кодаджията): друг тикет е взел индекс междувременно → корекцията отпада, броячът не прескача човек", async () => {
    prismaMock.server.update.mockImplementation(async ({ data }) => ({ roundRobinIndex: (counter += data.roundRobinIndex.increment) }));
    conditionalSkip();
    discordRequest.mockImplementation(async ({ url }) => {
      if (url.endsWith(A)) {
        counter += 1; // едновременен тикет взе следващия индекс, докато чакахме Discord
        throw Object.assign(new Error("Unknown Member"), { response: { status: 404 } });
      }
      return { data: { user: { id: url.split("/").pop(), bot: false }, roles: [] } };
    });
    expect(await pickNextAssignee(SID, "tok")).toBe(B);
    expect(prismaMock.server.updateMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.server.updateMany.mock.calls[0][0].where).toEqual({ id: SID, roundRobinIndex: 1 });
    expect(counter).toBe(2); // само двете атомарни вдигания по 1, без +k върху чуждия индекс
  });

  it("KD3: никой не е наличен → null и без корекция", async () => {
    prismaMock.server.update.mockImplementation(async ({ data }) => ({ roundRobinIndex: (counter += data.roundRobinIndex.increment) }));
    discordRequest.mockRejectedValue(Object.assign(new Error("Unknown Member"), { response: { status: 404 } }));
    expect(await pickNextAssignee(SID, "tok")).toBeNull();
    expect(prismaMock.server.updateMany).not.toHaveBeenCalled();
    expect(counter).toBe(1);
  });

  it("бот в списъка се прескача; всички напуснали → null", async () => {
    discordRequest.mockImplementation(async ({ url }) => ({ data: { user: { id: url.split("/").pop(), bot: url.endsWith(A) }, roles: [] } }));
    expect(await pickNextAssignee(SID, "tok")).toBe(B);
    discordRequest.mockRejectedValue(Object.assign(new Error("Unknown Member"), { response: { status: 404 } }));
    expect(await pickNextAssignee(SID, "tok")).toBeNull();
  });

  it("Р5.4: празен списък → null, нула заявки към Discord", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ roundRobinEnabled: true, roundRobinStaffIds: [], roundRobinRoleId: "999", roundRobinIndex: 0 });
    expect(await pickNextAssignee(SID, "tok")).toBeNull();
    expect(discordRequest).not.toHaveBeenCalled();
  });

  it("изключено или Free → null", async () => {
    prismaMock.server.findUnique.mockResolvedValueOnce({ roundRobinEnabled: false, roundRobinStaffIds: [A], roundRobinIndex: 0 });
    expect(await pickNextAssignee(SID, "tok")).toBeNull();
    PREMIUM = false;
    expect(await pickNextAssignee(SID, "tok")).toBeNull();
    expect(discordRequest).not.toHaveBeenCalled();
  });

  it("ревю на Кодаджията: бавен Discord → спира в бюджета от 4 s, а не след 5 × 5 s", async () => {
    let clock = 1_000_000;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => clock);
    discordRequest.mockImplementation(async () => {
      clock += 2500; // всяка справка „трае“ 2.5 s и пак е неуспешна
      throw Object.assign(new Error("timeout"), { code: "ECONNABORTED" });
    });
    prismaMock.server.findUnique.mockResolvedValue({ roundRobinEnabled: true, roundRobinStaffIds: [A, B, C, "300000000000000004", "300000000000000005"], roundRobinIndex: 0 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await pickNextAssignee(SID, "tok")).toBeNull();
    expect(discordRequest).toHaveBeenCalledTimes(2); // 0 s и 2.5 s; на 5 s бюджетът е свършил
    const timeouts = discordRequest.mock.calls.map((c) => c[0].timeout);
    expect(timeouts[0]).toBeLessThanOrEqual(4000);
    expect(timeouts[1]).toBeLessThanOrEqual(1500);
    nowSpy.mockRestore();
    warn.mockRestore();
  });

  it("ревю на Кодаджията: справка, която виси (повторения при 429), не държи тикета над бюджета", async () => {
    vi.useFakeTimers();
    try {
      discordRequest.mockImplementation(() => new Promise(() => {})); // никога не отговаря
      let result = "чака";
      pickNextAssignee(SID, "tok").then((r) => { result = r; });
      await vi.advanceTimersByTimeAsync(4100);
      expect(result).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Р5.5: кодът не тегли списъка с членове и не чете ролята", () => {
    const src = readFileSync(join(HERE, "../services/roundRobin.js"), "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/^\s*\*.*$/gm, "");
    expect(src).not.toMatch(/members\?limit/);
    expect(src).not.toMatch(/roundRobinRoleId/);
  });
});

// ─── Р3.5 — нощната метла маха и съобщенията ─────────────────────────────────
describe("Р3.5 — runArchiveCleanup", () => {
  let runArchiveCleanup;
  beforeEach(async () => { ({ runArchiveCleanup } = await import("../lib/archiveCleanup.js")); });
  const DAY = 24 * 60 * 60 * 1000;

  it("изтекъл срок: съобщенията се трият, HTML става маркер, причината и коментарът се махат", async () => {
    prismaMock.server.findMany.mockResolvedValue([{ id: SID, archiveRetentionDays: 7, accessUntil: null, trialEndsAt: null, paidAccessEndedAt: null }]);
    prismaMock.ticket.findMany.mockResolvedValue([{ id: "t1" }, { id: "t2" }]);
    prismaMock.ticketMessage.deleteMany.mockResolvedValue({ count: 3 });
    prismaMock.ticket.updateMany.mockResolvedValue({ count: 1 });
    const now = Date.now();
    const out = await runArchiveCleanup(now);
    expect(out.cleaned).toBe(2);

    const where = prismaMock.ticket.findMany.mock.calls[0][0].where;
    expect(where.serverId).toBe(SID);
    expect(where.status).toEqual({ in: ["CLOSED", "ARCHIVED"] });
    expect(where.closedAt.lt.getTime()).toBe(now - 7 * DAY);

    expect(prismaMock.ticketMessage.deleteMany).toHaveBeenCalledWith({ where: { ticketId: "t1" } });
    expect(prismaMock.ticketMessage.deleteMany).toHaveBeenCalledWith({ where: { ticketId: "t2" } });
    const data = prismaMock.ticket.updateMany.mock.calls[0][0].data;
    expect(data.archiveHtml.startsWith("<!-- anonymized")).toBe(true);
    expect(data.closeReason).toBeNull();
    expect(data.feedbackComment).toBeNull();
  });

  it("ревю на Кодаджията: условието за статус и срок е в самия запис, преди триенето", async () => {
    prismaMock.server.findMany.mockResolvedValue([{ id: SID, archiveRetentionDays: 7 }]);
    prismaMock.ticket.findMany.mockResolvedValue([{ id: "t1" }]);
    prismaMock.ticket.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.ticketMessage.deleteMany.mockResolvedValue({ count: 3 });
    const now = Date.now();
    await runArchiveCleanup(now);
    const where = prismaMock.ticket.updateMany.mock.calls[0][0].where;
    expect(where.id).toBe("t1");
    expect(where.status).toEqual({ in: ["CLOSED", "ARCHIVED"] });
    expect(where.closedAt.lt.getTime()).toBe(now - 7 * DAY);
    // Записът (взима заключването на реда) идва ПРЕДИ триенето.
    const upd = prismaMock.ticket.updateMany.mock.invocationCallOrder[0];
    const del = prismaMock.ticketMessage.deleteMany.mock.invocationCallOrder[0];
    expect(upd).toBeLessThan(del);
  });

  it("ревю на Кодаджията: тикет, отворен наново между избора и чистенето, пази съобщенията си", async () => {
    prismaMock.server.findMany.mockResolvedValue([{ id: SID, archiveRetentionDays: 7 }]);
    prismaMock.ticket.findMany.mockResolvedValue([{ id: "t1" }]);
    // Отварянето наново е минало: статусът вече е OPEN, closedAt е null → условието не хваща нищо.
    prismaMock.ticket.updateMany.mockResolvedValue({ count: 0 });
    const out = await runArchiveCleanup();
    expect(prismaMock.ticketMessage.deleteMany).not.toHaveBeenCalled();
    expect(out.cleaned).toBe(0);
  });

  it("веднъж изчистеният не се избира пак (маркерът е изключен в заявката)", async () => {
    prismaMock.server.findMany.mockResolvedValue([{ id: SID, archiveRetentionDays: 30 }]);
    prismaMock.ticket.findMany.mockResolvedValue([]);
    await runArchiveCleanup();
    const where = prismaMock.ticket.findMany.mock.calls[0][0].where;
    expect(JSON.stringify(where)).toContain("<!-- anonymized");
  });

  it("само сървъри с краен срок; безсрочните (null) не се пипат", async () => {
    prismaMock.server.findMany.mockResolvedValue([]);
    await runArchiveCleanup();
    expect(prismaMock.server.findMany.mock.calls[0][0].where).toEqual({ archiveRetentionDays: { not: null } });
  });

  it("в прозореца за експорт след края на платения период — прескача се", async () => {
    prismaMock.server.findMany.mockResolvedValue([{ id: SID, archiveRetentionDays: 30, paidAccessEndedAt: new Date(Date.now() - DAY) }]);
    const out = await runArchiveCleanup();
    expect(out.deferred).toBe(1);
    expect(prismaMock.ticket.findMany).not.toHaveBeenCalled();
  });

  it("scheduler.js вика runArchiveCleanup (една реализация, без копие)", () => {
    const src = readFileSync(join(HERE, "../services/scheduler.js"), "utf8");
    expect(src).toContain("runArchiveCleanup");
    expect(src).not.toMatch(/data: \{ archiveHtml: null \}/);
  });
});

// ─── Р3.4 — при сваляне ──────────────────────────────────────────────────────
describe("Р3.4 — syncServerPaidFlag при сваляне", () => {
  const down = (days) => ({ id: SID, isPremium: true, plan: "free", planSource: null, stripeSubscriptionId: null, stripeStatus: null, accessUntil: null, archiveRetentionDays: days, grantPlan: null, grantUntil: null });
  const written = () => prismaMock.server.update.mock.calls[0]?.[0]?.data ?? {};

  it("безсрочно (null) или над 30 → 30", async () => {
    for (const d of [null, 90, 365]) {
      prismaMock.server.update.mockClear();
      prismaMock.server.findUnique.mockResolvedValueOnce(down(d));
      await syncServerPaidFlag(SID, prismaMock);
      expect(written().archiveRetentionDays, String(d)).toBe(30);
    }
  });

  it("7/14/30 остават — изборът на оператора", async () => {
    for (const d of [7, 14, 30]) {
      prismaMock.server.update.mockClear();
      prismaMock.server.findUnique.mockResolvedValueOnce(down(d));
      await syncServerPaidFlag(SID, prismaMock);
      expect("archiveRetentionDays" in written(), String(d)).toBe(false);
    }
  });
});

// ─── Р4.3 — капанът не праща ЛС по подразбиране ──────────────────────────────
describe("Р4.3 — dmUser на капана", () => {
  it("подразбиращото се е false; липсваща стойност → false; изричното true остава", () => {
    expect(hp.DEFAULT_HONEYPOT.dmUser).toBe(false);
    expect(hp.publicHoneypot({}).dmUser).toBe(false);
    expect(hp.publicHoneypot({ dmUser: undefined }).dmUser).toBe(false);
    expect(hp.publicHoneypot({ dmUser: true }).dmUser).toBe(true);
    expect(hp.publicHoneypot({ dmUser: false }).dmUser).toBe(false);
  });
  it("схемата: @default(false) на honeypot_configs.dmUser", () => {
    const schema = readFileSync(join(HERE, "../../prisma/schema.prisma"), "utf8");
    expect(schema).toMatch(/dmUser\s+Boolean\s+@default\(false\)/);
  });
});
