import { describe, expect, it, vi } from "vitest";

// Класацията показва и рамката на аватара (козметика за камъни), ако е сложена.

vi.mock("../redis.js", () => ({
  redis: { zrevrange: vi.fn(async () => ["a", "1450", "b", "1300"]) },
}));
vi.mock("@aso/db", () => ({
  prisma: {
    user: {
      findMany: vi.fn(async () => [
        { id: "a", displayName: "Ана", vipTier: "NONE", vipUntil: null },
        { id: "b", displayName: "Боби", vipTier: "NONE", vipUntil: null },
      ]),
    },
    inventoryItem: {
      findMany: vi.fn(async ({ where }: { where: { cosmeticId: { startsWith: string } } }) => {
        expect(where.cosmeticId.startsWith).toBe("PROFILE.FRAME.");
        return [{ userId: "a", cosmeticId: "PROFILE.FRAME.emerald" }];
      }),
    },
  },
}));
vi.mock("@aso/db/ledger", () => ({ credit: vi.fn(), recordLedger: vi.fn() }));

const { leaderboard } = await import("./service.js");

describe("класацията", () => {
  it("носи рамката на аватара само на тези, които са я сложили", async () => {
    const rows = await leaderboard("CHESS");
    expect(rows[0]).toMatchObject({ rank: 1, displayName: "Ана", frame: "PROFILE.FRAME.emerald" });
    expect(rows[1]!.frame).toBeUndefined();
  });
});
