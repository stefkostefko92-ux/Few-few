import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Server } from "socket.io";
import { SOCKET_EVENTS, type MatchFoundMsg } from "@aso/shared";

// Рамката на аватара (козметика за камъни) се вижда от всички на масата:
// при сядане сървърът чете сложената рамка и я праща в MATCH_FOUND.players.

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://aso:aso@localhost:5437/aso?schema=public";
process.env.REDIS_URL ??= "redis://localhost:6383";
process.env.JWT_SECRET ??= "test-access-secret-that-is-long-enough-1234567890";

let inventoryFails = false;
vi.mock("@aso/db", () => ({
  prisma: {
    user: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.map((id) => ({ id, displayName: `Играч ${id}`, selfExcludedUntil: null, dailyLimitMinutes: null })),
      ),
      findUnique: vi.fn(async () => ({ chips: 10_000n })),
    },
    ratingPerGame: { findUnique: vi.fn(async () => null) },
    match: { create: vi.fn(async () => ({ id: "m_frames" })) },
    matchPlayer: { findMany: vi.fn(async () => []) },
    inventoryItem: {
      findMany: vi.fn(async ({ where }: { where: { userId: { in: string[] }; cosmeticId: { startsWith: string } } }) => {
        if (inventoryFails) throw new Error("db down");
        // Само „a“ има сложена рамка; заявката е точно за слота FRAME.
        expect(where.cosmeticId.startsWith).toBe("PROFILE.FRAME.");
        return where.userId.in.includes("a") ? [{ userId: "a", cosmeticId: "PROFILE.FRAME.ruby" }] : [];
      }),
    },
  },
}));

vi.mock("./redis.js", () => ({
  redis: {
    zadd: vi.fn(async () => 1),
    zrem: vi.fn(async () => 1),
    zrange: vi.fn(async () => []),
    hset: vi.fn(async () => 1),
    hget: vi.fn(async () => null),
    hdel: vi.fn(async () => 1),
    sadd: vi.fn(async () => 1),
    srem: vi.fn(async () => 1),
    smembers: vi.fn(async () => []),
    zscore: vi.fn(async () => null),
    exists: vi.fn(async () => 1),
    get: vi.fn(async () => null),
  },
}));

interface Emit {
  to: string;
  event: string;
  payload: unknown;
}
const log: Emit[] = [];
const fakeIo = {
  to: (to: string) => ({
    emit: (event: string, payload: unknown) => {
      log.push({ to, event, payload });
      return true;
    },
  }),
} as unknown as Server;

let Matchmaker: typeof import("./matchmaking.js").Matchmaker;
beforeAll(async () => {
  ({ Matchmaker } = await import("./matchmaking.js"));
});
afterEach(() => {
  log.length = 0;
  inventoryFails = false;
  vi.useRealTimers();
});

const found = (user: string) =>
  log.find((e) => e.to === `u:${user}` && e.event === SOCKET_EVENTS.MATCH_FOUND)?.payload as MatchFoundMsg | undefined;

describe("рамката на аватара на масата", () => {
  it("MATCH_FOUND носи сложената рамка — и за съперника", async () => {
    vi.useFakeTimers();
    const mm = new Matchmaker(fakeIo);
    await mm.createPrivateMatch(["a", "b"], "CHESS");
    const forB = found("b")!;
    expect(forB.players.find((p) => p.seat === 0)).toMatchObject({ displayName: "Играч a", frame: "PROFILE.FRAME.ruby" });
    expect(forB.players.find((p) => p.seat === 1)!.frame).toBeUndefined();
  });

  it("грешка при четенето на рамките не спира мача — сяда се без рамки", async () => {
    vi.useFakeTimers();
    inventoryFails = true;
    const mm = new Matchmaker(fakeIo);
    await mm.createPrivateMatch(["a", "b"], "CHESS");
    const forA = found("a")!;
    expect(forA.players).toHaveLength(2);
    expect(forA.players.every((p) => p.frame === undefined)).toBe(true);
  });
});
