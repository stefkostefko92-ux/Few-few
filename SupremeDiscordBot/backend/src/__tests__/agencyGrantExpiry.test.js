// backend/src/__tests__/agencyGrantExpiry.test.js
// 3.18.0 — раздел Г от docs/AGENCY_REMOVAL_SPEC.md: изтичане на White-label гранта.
//
// Преместените от агенция сървъри ползват безплатен White-label грант
// (`grantPlan` + `grantUntil`). Никой не праща събитие в момента на изтичането,
// затова нощната метла в `jobs/dunning.js` е ЕДИНСТВЕНОТО, което го гаси —
// същата роля като при `accessUntil` (v40, виж dunning.test.js).
//
// Всичко е през мок на Prisma: нищо не чете ориентировъчно сорса. Транзакцията е
// ОТДЕЛЕН обект (`tx`), за да се вижда кое се пише ВЪТРЕ в нея и кое извън нея.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const syncServerPaidFlag = vi.fn();
vi.mock("../lib/premium.js", () => ({ syncServerPaidFlag: (...a) => syncServerPaidFlag(...a) }));

const reconcileWhitelabel = vi.fn();
vi.mock("../services/botNotifier.js", () => ({
  reconcileWhitelabel: (...a) => reconcileWhitelabel(...a),
  dmUser: vi.fn(),
}));

const { runDunningJob } = await import("../jobs/dunning.js");

// „Сега“ на метлата е фиксирано: заявката е `grantUntil <= startedAt`.
const NOW = new Date("2027-02-01T03:00:00.000Z");
const GRANT_UNTIL = new Date("2027-01-16T00:00:00.000Z");

// Редът, който метлата получава от findMany.
function expiredGrant(overrides = {}) {
  return {
    id: "s1",
    grantPlan: "whitelabel",
    grantUntil: GRANT_UNTIL,
    grantReason: "agency_ended",
    grantRef: "sub_agency_1",
    paidAccessEndedAt: null,
    ...overrides,
  };
}

let tx;
let grantRows;

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);

  tx = createPrismaMock();
  grantRows = [];

  // Диспечер по ФОРМАТА на заявката: гранто-заявката е единствената със `grantUntil`.
  // Всички други findMany на метлата (past_due, гратис след отмяна) са празни.
  prismaMock.server.findMany.mockImplementation(async ({ where }) =>
    where?.grantUntil ? grantRows : [],
  );
  // Старият код още пита `prisma.agency`. Връщаме празно, за да пада тестът
  // заради липсата на гранта, а не заради срив върху `undefined`. Г5 доказва,
  // че новият код изобщо не го вика.
  prismaMock.agency.findMany.mockResolvedValue([]);

  prismaMock.$transaction.mockImplementation(async (fn) => fn(tx));
});

afterEach(() => {
  vi.useRealTimers();
});

const txAuditActions = () => tx.auditLog.create.mock.calls.map((c) => c[0].data.action);

describe("Г1 — изтекъл грант се гаси", () => {
  it("Г1: избира сървъри с grantPlan, различен от NULL, и grantUntil <= началото на пускането (до 500)", async () => {
    await runDunningJob();

    const query = prismaMock.server.findMany.mock.calls
      .map((c) => c[0])
      .find((q) => q.where?.grantUntil);
    expect(query, "няма заявка за изтекли гранта").toBeDefined();
    expect(query.where.grantPlan).toEqual({ not: null });
    expect(query.where.grantUntil).toEqual({ lte: NOW });
    expect(query.take).toBe(500);
  });

  it("Г1: заявката иска и paidAccessEndedAt, и колоните на гранта (иначе няма от къде да се смята и да се пише одитът)", async () => {
    await runDunningJob();

    const query = prismaMock.server.findMany.mock.calls
      .map((c) => c[0])
      .find((q) => q.where?.grantUntil);
    expect(query?.select).toMatchObject({
      id: true, grantPlan: true, grantUntil: true, grantReason: true, grantRef: true,
      paidAccessEndedAt: true,
    });
  });

  it("Г1: grantPlan, grantReason и grantRef стават NULL", async () => {
    grantRows = [expiredGrant()];

    await runDunningJob();

    expect(tx.server.update).toHaveBeenCalledTimes(1);
    const update = tx.server.update.mock.calls[0][0];
    expect(update.where).toEqual({ id: "s1" });
    expect(update.data).toMatchObject({ grantPlan: null, grantReason: null, grantRef: null });
  });

  it("Г1: grantUntil НЕ се пипа — остава като история (по примера на accessUntil)", async () => {
    grantRows = [expiredGrant()];

    await runDunningJob();

    expect(tx.server.update).toHaveBeenCalledTimes(1);
    const update = tx.server.update.mock.calls[0][0];
    expect(update.data).not.toHaveProperty("grantUntil");
  });

  it("Г1: paidAccessEndedAt е NULL → става grantUntil (котвата на 30-дневния прозорец за експорт)", async () => {
    grantRows = [expiredGrant({ paidAccessEndedAt: null })];

    await runDunningJob();

    expect(tx.server.update).toHaveBeenCalledTimes(1);
    expect(tx.server.update.mock.calls[0][0].data.paidAccessEndedAt).toEqual(GRANT_UNTIL);
  });

  it("Г1: по-ранен paidAccessEndedAt се вдига до grantUntil", async () => {
    grantRows = [expiredGrant({ paidAccessEndedAt: new Date("2026-11-01T00:00:00.000Z") })];

    await runDunningJob();

    expect(tx.server.update).toHaveBeenCalledTimes(1);
    expect(tx.server.update.mock.calls[0][0].data.paidAccessEndedAt).toEqual(GRANT_UNTIL);
  });

  it("Г1: по-късен paidAccessEndedAt (край на Discord абонамент) никога не се връща назад", async () => {
    const later = new Date("2027-01-25T00:00:00.000Z");
    grantRows = [expiredGrant({ paidAccessEndedAt: later })];

    await runDunningJob();

    expect(tx.server.update).toHaveBeenCalledTimes(1);
    expect(tx.server.update.mock.calls[0][0].data.paidAccessEndedAt).toEqual(later);
  });

  it("Г1: записът е вътре в транзакцията, не върху глобалния prisma", async () => {
    grantRows = [expiredGrant()];

    await runDunningJob();

    expect(tx.server.update).toHaveBeenCalledTimes(1);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("Г1: syncServerPaidFlag се вика със същата транзакция и СЛЕД записа", async () => {
    grantRows = [expiredGrant()];

    await runDunningJob();

    expect(syncServerPaidFlag).toHaveBeenCalledTimes(1);
    expect(syncServerPaidFlag).toHaveBeenCalledWith("s1", tx);
    expect(tx.server.update.mock.invocationCallOrder[0])
      .toBeLessThan(syncServerPaidFlag.mock.invocationCallOrder[0]);
  });

  it("Г1: всеки изтекъл сървър се обработва със собствена транзакция и собствен ред", async () => {
    grantRows = [expiredGrant({ id: "s1" }), expiredGrant({ id: "s2" })];

    await runDunningJob();

    expect(tx.server.update.mock.calls.map((c) => c[0].where.id)).toEqual(["s1", "s2"]);
    expect(syncServerPaidFlag.mock.calls.map((c) => c[0])).toEqual(["s1", "s2"]);
  });
});

describe("Г2 — одит WHITELABEL_GRANT_EXPIRED", () => {
  it("Г2: пише одит ред в транзакцията с действие, актьор, сървър и цел", async () => {
    grantRows = [expiredGrant()];

    await runDunningJob();

    expect(txAuditActions()).toEqual(["WHITELABEL_GRANT_EXPIRED"]);
    expect(tx.auditLog.create.mock.calls[0][0].data).toMatchObject({
      actorId: null,
      actorTag: "SYSTEM_DUNNING_JOB",
      serverId: "s1",
      action: "WHITELABEL_GRANT_EXPIRED",
      targetId: "s1",
    });
  });

  // Датите са ISO низове — както във всички останали одити на метлата
  // (PREMIUM_GRACE_EXPIRED: `accessUntil?.toISOString()`).
  it("Г2: metadata носи grantUntil (ISO), grantReason и grantRef — стойностите ПРЕДИ зануляването", async () => {
    grantRows = [expiredGrant()];

    await runDunningJob();

    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create.mock.calls[0][0].data.metadata).toEqual({
      grantUntil: "2027-01-16T00:00:00.000Z",
      grantReason: "agency_ended",
      grantRef: "sub_agency_1",
    });
  });

  it("Г2: ръчно подарена агенция (grantRef NULL) → metadata.grantRef е null, не липсва и не „undefined“", async () => {
    grantRows = [expiredGrant({ grantRef: null })];

    await runDunningJob();

    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create.mock.calls[0][0].data.metadata.grantRef).toBeNull();
  });

  it("Г2: без изтекли гранта няма нито един одит ред за гранта", async () => {
    grantRows = [];

    await runDunningJob();

    expect(txAuditActions()).not.toContain("WHITELABEL_GRANT_EXPIRED");
  });
});

describe("Г3 — резултат и сверяване на белите ботове", () => {
  it("Г3: result.grantExpired брои изтеклите гранта и няма грешки", async () => {
    grantRows = [expiredGrant({ id: "s1" }), expiredGrant({ id: "s2" })];

    const result = await runDunningJob();

    expect(result.grantExpired).toBe(2);
    expect(result.errors).toEqual([]);
  });

  it("Г3: при 3 изтекли гранта reconcileWhitelabel се вика ЕДИН път", async () => {
    grantRows = [expiredGrant({ id: "a" }), expiredGrant({ id: "b" }), expiredGrant({ id: "c" })];

    await runDunningJob();

    expect(reconcileWhitelabel).toHaveBeenCalledTimes(1);
  });

  it("Г3: при 0 изтекли гранта grantExpired е 0 и reconcileWhitelabel не се вика", async () => {
    grantRows = [];

    const result = await runDunningJob();

    expect(result.grantExpired).toBe(0);
    expect(reconcileWhitelabel).not.toHaveBeenCalled();
  });

  it("Г3: само изтекъл грант (без past_due и гратис) е достатъчен да задейства сверяването", async () => {
    grantRows = [expiredGrant()];

    const result = await runDunningJob();

    expect(result.downgraded).toBe(0);
    expect(result.graceExpired).toBe(0);
    expect(reconcileWhitelabel).toHaveBeenCalledTimes(1);
  });
});

describe("Г5 — агенционните части на метлата изчезват", () => {
  it("Г5: job-ът изобщо не вика prisma.agency (нито една операция)", async () => {
    grantRows = [expiredGrant()];

    await runDunningJob();

    for (const [name, fn] of Object.entries(prismaMock.agency)) {
      expect(fn, `prisma.agency.${name} е викан`).not.toHaveBeenCalled();
    }
    for (const [name, fn] of Object.entries(tx.agency)) {
      expect(fn, `tx.agency.${name} е викан`).not.toHaveBeenCalled();
    }
  });

  it("Г5: резултатът няма agenciesDeactivated", async () => {
    const result = await runDunningJob();

    expect(result).not.toHaveProperty("agenciesDeactivated");
  });

  it("Г5: метлата не пише агенционни одит действия (дори в базата да е останала заседнала агенция)", async () => {
    grantRows = [expiredGrant()];
    // Заседнала агенция, която старият код деактивира с одит AGENCY_DEACTIVATED_DUNNING.
    prismaMock.agency.findMany.mockResolvedValue([{ id: "ag1", pastDueSince: new Date("2027-01-01T00:00:00.000Z") }]);
    tx.server.findMany.mockResolvedValue([]);

    await runDunningJob();

    const actions = [
      ...tx.auditLog.create.mock.calls,
      ...prismaMock.auditLog.create.mock.calls,
    ].map((c) => c[0].data.action);
    expect(actions.filter((a) => a.startsWith("AGENCY_"))).toEqual([]);
  });
});

// ─── QT3 — устойчивост на метлата на изтеклите грантове ─────────────────────
// Заместник на изтрития тест от premiumSync.test.js („провал по ЕДИН сървър НЕ
// спира синхрона на останалите“): вътрешният try/catch в цикъла на гранта е
// единственото, което пази s2, когато s1 гърми.
describe("QT3 — провал по един грант не спира останалите", () => {
  it("tx.server.update хвърля P2025 за s1 → грешка за s1, s2 е обработен, grantExpired = 1", async () => {
    grantRows = [expiredGrant({ id: "s1" }), expiredGrant({ id: "s2" })];
    tx.server.update.mockRejectedValueOnce(new Error("P2025"));

    const result = await runDunningJob();

    expect(result.errors).toEqual([{ serverId: "s1", error: "P2025" }]);
    expect(result.grantExpired).toBe(1);
    expect(tx.server.update.mock.calls.map((c) => c[0].where.id)).toEqual(["s1", "s2"]);
    expect(syncServerPaidFlag.mock.calls.map((c) => c[0])).toEqual(["s2"]);
    expect(reconcileWhitelabel).toHaveBeenCalledTimes(1);
  });

  it("syncServerPaidFlag хвърля за s1 (транзакцията се връща) → грешка за s1, s2 е обработен", async () => {
    grantRows = [expiredGrant({ id: "s1" }), expiredGrant({ id: "s2" })];
    syncServerPaidFlag.mockRejectedValueOnce(new Error("sync failed"));

    const result = await runDunningJob();

    expect(result.errors).toEqual([{ serverId: "s1", error: "sync failed" }]);
    expect(result.grantExpired).toBe(1);
    expect(tx.server.update.mock.calls.map((c) => c[0].where.id)).toEqual(["s1", "s2"]);
    expect(syncServerPaidFlag.mock.calls.map((c) => c[0])).toEqual(["s1", "s2"]);
  });
});

