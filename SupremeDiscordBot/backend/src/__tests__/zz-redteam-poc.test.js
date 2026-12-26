// RED-BEFORE-GREEN артефакт (червен екип, 07.08.2026) — v40.
// Твърди ЖЕЛАНОТО поведение: пада ПРЕДИ поправката, минава СЛЕД нея.
//
// 3.18.0: местата по Agency ги няма. Вторият, независим източник на права вече
// е безплатният White-label грант (`grantPlan`/`grantUntil`, спец В1/В3), затова
// цикълът „вдигни колоната през чужд източник → махни го → провери дали пада“
// минава през гранта: активен грант → изтекъл грант.
import { describe, it, expect, vi, beforeEach } from "vitest";

const store = { server: new Map() };
const prismaMock = {
  server: {
    findUnique: vi.fn(async ({ where }) => store.server.get(where.id) ?? null),
    findMany: vi.fn(async () => []),
    update: vi.fn(async ({ where, data }) => Object.assign(store.server.get(where.id), data)),
  },
};
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
const { syncServerPaidFlag, getServerTier } = await import("../lib/premium.js");

const DAY = 864e5;
const NO_GRANT = { grantPlan: null, grantUntil: null, grantReason: null, grantRef: null };
const seed = (rows) => { store.server.clear(); for (const r of rows) store.server.set(r.id, { ...NO_GRANT, ...r }); };
beforeEach(() => vi.clearAllMocks());

// Цикълът грант→изтекъл грант, който вдига колоната и после проверява дали пада.
async function grantCycle(id) {
  const s = store.server.get(id);
  Object.assign(s, { grantPlan: "whitelabel", grantUntil: new Date(Date.now() + 10 * DAY), grantReason: "agency_ended" });
  await syncServerPaidFlag(id);
  Object.assign(s, { grantUntil: new Date(Date.now() - DAY) });
  return syncServerPaidFlag(id);
}

describe("R1 · grandfather гардът е fail-OPEN спрямо непокрити статуси", () => {
  // Всеки от тези статуси значи „НЕ плаща“ → след края на гранта не бива да
  // остане безплатен white-label.
  for (const status of ["paused", "incomplete", "trial_ended_unknown", ""]) {
    it(`статус „${status || "(празен)"}“ НЕ бива да възкресява достъпа`, async () => {
      seed([{ id: "v", isPremium: false, plan: "free", planSource: "stripe",
              stripeSubscriptionId: "sub_x", stripeStatus: status,
              accessUntil: null, gracePlan: null, trialEndsAt: null }]);
      expect(await grantCycle("v")).toBe(false);
      expect(store.server.get("v").isPremium).toBe(false);
      expect((await getServerTier("v")).plan).toBe("free");
    });
  }
});

describe("R2 · ЖИВИЯТ гратис (v40) е платено състояние за syncServerPaidFlag", () => {
  it("край на гранта по време на accessUntil в бъдещето ЗАПАЗВА isPremium=true", async () => {
    seed([{ id: "g", isPremium: true, plan: "free", planSource: null, stripeSubscriptionId: null,
            stripeStatus: "canceled", accessUntil: new Date(Date.now() + 20 * DAY),
            gracePlan: "whitelabel", trialEndsAt: null,
            grantPlan: "whitelabel", grantUntil: new Date(Date.now() + 5 * DAY), grantReason: "agency_ended" }]);
    const s = store.server.get("g");
    s.grantUntil = new Date(Date.now() - DAY);
    expect(await syncServerPaidFlag("g")).toBe(true);      // платил е до края на периода
    expect(store.server.get("g").isPremium).toBe(true);
    expect((await getServerTier("g")).plan).toBe("whitelabel"); // колона ↔ tier съгласувани
  });

  it("ИЗТЕКЪЛ гратис не пази нищо", async () => {
    seed([{ id: "e", isPremium: true, plan: "free", planSource: null, stripeSubscriptionId: null,
            stripeStatus: "canceled", accessUntil: new Date(Date.now() - DAY),
            gracePlan: "whitelabel", trialEndsAt: null }]);
    expect(await syncServerPaidFlag("e")).toBe(false);
  });
});
