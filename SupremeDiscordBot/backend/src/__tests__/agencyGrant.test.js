// backend/src/__tests__/agencyGrant.test.js
// 3.18.0 — Agency се маха, местата стават отделен безплатен White-label грант
// (docs/AGENCY_REMOVAL_SPEC.md, раздел В). Грантът са две колони на сървъра:
// `grantPlan` и `grantUntil` (плюс `grantReason`/`grantRef` за история).
// Той е НЕЗАВИСИМ от собствения абонамент (`plan`, `accessUntil`, `gracePlan`) —
// затова го четем отделно и никога не го пишем в тези колони.
//
// Тук: `grantActive`, `getServerTier` (В1), `effective*Where` (В2),
// `syncServerPaidFlag` (В3) и състоянието СЛЕД изтичане (Г4).
// Самата метла (jobs/dunning.js) е в agencyGrantExpiry.test.js.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const {
  grantActive,
  getServerTier,
  effectivePremiumWhere,
  effectiveFreeWhere,
  syncServerPaidFlag,
  inExportWindow,
} = await import("../lib/premium.js");

// Фиксирано „сега“: getServerTier и syncServerPaidFlag четат new Date() вътре.
const NOW = new Date("2026-12-17T12:00:00.000Z");
const DAY = 86_400_000;
const inDays = (n) => new Date(NOW.getTime() + n * DAY);

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

// Сървър без собствен абонамент, пренесен от агенция: безплатен план + грант.
function movedSeat(overrides = {}) {
  return {
    isPremium: false, plan: "free", trialEndsAt: null,
    accessUntil: null, gracePlan: null, planSource: null, stripeStatus: null,
    grantPlan: "whitelabel", grantUntil: inDays(30),
    grantReason: "agency_ended", grantRef: "sub_agency_1",
    ...overrides,
  };
}

// ─── grantActive: таблица на истинността ──────────────────────────────────────
// „Грантът е активен ⇔ grantPlan IS NOT NULL И grantUntil > now.“
describe("grantActive — таблица на истинността", () => {
  it("В1: план и бъдеща крайна дата → активен", () => {
    expect(grantActive({ grantPlan: "whitelabel", grantUntil: inDays(1) }, NOW)).toBe(true);
  });

  it("В1: план, но крайната дата е в миналото → неактивен", () => {
    expect(grantActive({ grantPlan: "whitelabel", grantUntil: inDays(-1) }, NOW)).toBe(false);
  });

  it("В1: крайната дата е точно „сега“ → неактивен (условието е „>“, не „>=“)", () => {
    expect(grantActive({ grantPlan: "whitelabel", grantUntil: new Date(NOW) }, NOW)).toBe(false);
  });

  it("В1: бъдеща дата, но grantPlan е NULL (изтекъл и изчистен грант) → неактивен", () => {
    expect(grantActive({ grantPlan: null, grantUntil: inDays(30) }, NOW)).toBe(false);
  });

  it("В1: и двете колони са NULL (сървър без грант) → неактивен", () => {
    expect(grantActive({ grantPlan: null, grantUntil: null }, NOW)).toBe(false);
  });

  it("В1: план без крайна дата → неактивен (безсрочен грант не съществува)", () => {
    expect(grantActive({ grantPlan: "whitelabel", grantUntil: null }, NOW)).toBe(false);
  });

  it("В1: без втори аргумент „сега“ е истинското време — бъдеща дата е активна", () => {
    expect(grantActive({ grantPlan: "whitelabel", grantUntil: inDays(1) })).toBe(true);
  });

  it("В1: без втори аргумент „сега“ е истинското време — минала дата е неактивна", () => {
    expect(grantActive({ grantPlan: "whitelabel", grantUntil: inDays(-1) })).toBe(false);
  });
});

// ─── В1: getServerTier ────────────────────────────────────────────────────────
describe("getServerTier — White-label грант", () => {
  it("В1: безплатен план + активен грант → whitelabel, hasWhiteLabel: true", async () => {
    prismaMock.server.findUnique.mockResolvedValue(movedSeat());

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("whitelabel");
    expect(tier.hasWhiteLabel).toBe(true);
    expect(tier.isPremium).toBe(true);
  });

  it("В1: активен грант вдига сървъра, дори суровата isPremium колона е false (тих провал на синхрона)", async () => {
    prismaMock.server.findUnique.mockResolvedValue(movedSeat({ isPremium: false }));

    expect((await getServerTier("s1")).plan).toBe("whitelabel");
  });

  it("В1: изтекъл грант не дава нищо — сървърът е на free", async () => {
    prismaMock.server.findUnique.mockResolvedValue(movedSeat({ grantUntil: inDays(-1) }));

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("free");
    expect(tier.hasWhiteLabel).toBe(false);
    expect(tier.isPremium).toBe(false);
  });

  it("В1: собствен premium + активен грант → whitelabel", async () => {
    prismaMock.server.findUnique.mockResolvedValue(
      movedSeat({ isPremium: true, plan: "premium", planSource: "discord" }),
    );

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("whitelabel");
    expect(tier.hasWhiteLabel).toBe(true);
  });

  it("В1: грантът никога не сваля собствен по-висок план (собствен whitelabel + грант premium → whitelabel)", async () => {
    prismaMock.server.findUnique.mockResolvedValue(
      movedSeat({ isPremium: true, plan: "whitelabel", planSource: "discord", grantPlan: "premium" }),
    );

    expect((await getServerTier("s1")).plan).toBe("whitelabel");
  });

  it("В1: гратис след отмяна на собствен premium + активен грант whitelabel → whitelabel (по-високият източник печели)", async () => {
    prismaMock.server.findUnique.mockResolvedValue(
      movedSeat({ accessUntil: inDays(10), gracePlan: "premium", stripeStatus: "canceled" }),
    );

    expect((await getServerTier("s1")).plan).toBe("whitelabel");
  });

  it("В1: грантът не пипа пробния период — активен trial без грант остава premium, не white-label", async () => {
    prismaMock.server.findUnique.mockResolvedValue(
      movedSeat({ trialEndsAt: inDays(5), grantPlan: null, grantUntil: null }),
    );

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("premium");
    expect(tier.hasWhiteLabel).toBe(false);
  });

  it("В1: липсващ сървър → free, без срив (грантът се чете от null ред безопасно)", async () => {
    prismaMock.server.findUnique.mockResolvedValue(null);

    const tier = await getServerTier("nope");

    expect(tier.plan).toBe("free");
    expect(tier.hasWhiteLabel).toBe(false);
  });

  // Мокът на Prisma игнорира `select`, а истинският клиент връща САМО избраните
  // колони. Без този тест реализация, която чете гранта, но не го избира, минава
  // всички горни тестове и в продукция вижда `undefined` → всеки грант е „неактивен“.
  it("В1: заявката на getServerTier избира колоните grantPlan и grantUntil", async () => {
    prismaMock.server.findUnique.mockResolvedValue(movedSeat());

    await getServerTier("s1");

    const { select } = prismaMock.server.findUnique.mock.calls[0][0];
    expect(select).toMatchObject({ grantPlan: true, grantUntil: true });
  });
});

// ─── В2: where фрагментите за batch заявки ────────────────────────────────────
// Спецът не дава точната форма; следваме модела на `accessUntil` (v40):
// „активен“ е `{ grantPlan: { not: null }, grantUntil: { gt: now } }`.
describe("effectivePremiumWhere / effectiveFreeWhere — грантът", () => {
  it("В2: effectivePremiumWhere включва сървъри с активен грант", () => {
    expect(effectivePremiumWhere(NOW).OR).toContainEqual({
      grantPlan: { not: null },
      grantUntil: { gt: NOW },
    });
  });

  it("В2: effectiveFreeWhere изключва сървъри с активен грант", () => {
    expect(effectiveFreeWhere(NOW).AND).toContainEqual({
      OR: [{ grantPlan: null }, { grantUntil: null }, { grantUntil: { lte: NOW } }],
    });
  });

  it("В2: effectiveFreeWhere пази старите изключения (собствен план, trial, гратис след отмяна)", () => {
    const and = effectiveFreeWhere(NOW).AND;

    expect(and).toContainEqual({ isPremium: false });
    expect(and).toContainEqual({ OR: [{ trialEndsAt: null }, { trialEndsAt: { lte: NOW } }] });
    expect(and).toContainEqual({ OR: [{ accessUntil: null }, { accessUntil: { lte: NOW } }] });
  });
});

// ─── В3: syncServerPaidFlag ───────────────────────────────────────────────────
describe("syncServerPaidFlag — White-label грант", () => {
  it("В3: активен грант вдига isPremium на true и пише само тази колона", async () => {
    prismaMock.server.findUnique.mockResolvedValue(
      movedSeat({ isPremium: false, archiveRetentionDays: 90 }),
    );

    const shouldBe = await syncServerPaidFlag("s1");

    expect(shouldBe).toBe(true);
    expect(prismaMock.server.update).toHaveBeenCalledTimes(1);
    // Само isPremium: нито ретенцията, нито grant*/plan/accessUntil.
    expect(prismaMock.server.update.mock.calls[0][0].data).toEqual({ isPremium: true });
  });

  it("В3: активен грант + isPremium вече true (миграцията го слага изрично) → без запис, ретенцията 365 не се реже на 30", async () => {
    prismaMock.server.findUnique.mockResolvedValue(
      movedSeat({ isPremium: true, archiveRetentionDays: 365 }),
    );

    const shouldBe = await syncServerPaidFlag("s1");

    expect(shouldBe).toBe(true);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("В3: активен грант + безсрочна ретенция (null) → не се реже на 30", async () => {
    prismaMock.server.findUnique.mockResolvedValue(
      movedSeat({ isPremium: true, archiveRetentionDays: null }),
    );

    const shouldBe = await syncServerPaidFlag("s1");

    expect(shouldBe).toBe(true);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("В3: изтекъл грант не пази платения флаг — isPremium пада и ретенцията става 30", async () => {
    prismaMock.server.findUnique.mockResolvedValue(
      movedSeat({ isPremium: true, grantUntil: inDays(-1), archiveRetentionDays: null }),
    );

    const shouldBe = await syncServerPaidFlag("s1");

    expect(shouldBe).toBe(false);
    expect(prismaMock.server.update.mock.calls[0][0].data).toEqual({
      isPremium: false, archiveRetentionDays: 30,
    });
  });

  it("В3: изчистен грант (grantPlan NULL, grantUntil в бъдещето) не се брои", async () => {
    prismaMock.server.findUnique.mockResolvedValue(
      movedSeat({ isPremium: true, grantPlan: null, grantUntil: inDays(30), archiveRetentionDays: null }),
    );

    expect(await syncServerPaidFlag("s1")).toBe(false);
  });

  it("В3: собствен платен план + изтекъл грант → остава платен и ретенцията не се пипа", async () => {
    prismaMock.server.findUnique.mockResolvedValue(
      movedSeat({ isPremium: true, plan: "whitelabel", grantUntil: inDays(-1), archiveRetentionDays: 365 }),
    );

    expect(await syncServerPaidFlag("s1")).toBe(true);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  // Същата причина като при getServerTier: мокът не налага `select`.
  it("В3: заявката на syncServerPaidFlag избира колоните grantPlan и grantUntil", async () => {
    prismaMock.server.findUnique.mockResolvedValue(movedSeat({ isPremium: true }));

    await syncServerPaidFlag("s1");

    const { select } = prismaMock.server.findUnique.mock.calls[0][0];
    expect(select).toMatchObject({ grantPlan: true, grantUntil: true });
  });
});

// ─── Г4: състоянието СЛЕД като метлата е изчистила гранта ─────────────────────
// Метлата (agencyGrantExpiry.test.js) оставя `grantUntil` като история,
// зануляваме `grantPlan` и вдигаме `paidAccessEndedAt` до `grantUntil`.
describe("След изтичане на гранта", () => {
  it("Г4: сървър със собствен White-label (Discord) остава White-label", async () => {
    prismaMock.server.findUnique.mockResolvedValue(
      movedSeat({
        isPremium: true, plan: "whitelabel", planSource: "discord",
        grantPlan: null, grantReason: null, grantRef: null, grantUntil: inDays(-1),
      }),
    );

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("whitelabel");
    expect(tier.hasWhiteLabel).toBe(true);
  });

  it("Г4: сървър без собствен план пада на free", async () => {
    prismaMock.server.findUnique.mockResolvedValue(
      movedSeat({
        grantPlan: null, grantReason: null, grantRef: null, grantUntil: inDays(-1),
        paidAccessEndedAt: inDays(-1),
      }),
    );

    const tier = await getServerTier("s1");

    expect(tier.plan).toBe("free");
    expect(tier.hasWhiteLabel).toBe(false);
  });

  it("Г4: сървър без собствен план има прозорец за експорт още 30 дни — котвата е paidAccessEndedAt = grantUntil", () => {
    const afterSweep = {
      accessUntil: null, trialEndsAt: null,
      grantPlan: null, grantUntil: inDays(-1), paidAccessEndedAt: inDays(-1),
    };

    expect(inExportWindow(afterSweep, NOW.getTime())).toBe(true);
    // 31 дни по-късно прозорецът е затворен.
    expect(inExportWindow(afterSweep, inDays(31).getTime())).toBe(false);
  });
});
