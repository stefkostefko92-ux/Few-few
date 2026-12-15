import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

// Козметика за камъни: купуване (камъните са платена валута — дебитът и
// предметът са в една транзакция), слагане по слот и каталогът на профила.

interface FakeUser {
  id: string;
  gems: number;
  vipTier: string;
  selfExcludedUntil: Date | null;
}
const users = new Map<string, FakeUser>();
const inventory: Array<{ userId: string; cosmeticId: string; equipped: boolean }> = [];
const ledger: Array<{
  userId: string;
  currency: string;
  delta: number;
  reason: string;
  refId?: string;
}> = [];
let currentUser = "u1";

type Where = Record<string, unknown> & {
  userId?: string;
  cosmeticId?: string | { startsWith: string };
  equipped?: boolean;
};
const matches = (row: (typeof inventory)[number], where: Where) =>
  (where.userId === undefined || row.userId === where.userId) &&
  (where.equipped === undefined || row.equipped === where.equipped) &&
  (where.cosmeticId === undefined ||
    (typeof where.cosmeticId === "string"
      ? row.cosmeticId === where.cosmeticId
      : row.cosmeticId.startsWith(where.cosmeticId.startsWith)));

vi.mock("@aso/db", () => {
  const user = {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const u = users.get(where.id);
      return u ? { ...u } : null;
    }),
    updateMany: vi.fn(
      async ({
        where,
        data,
      }: {
        where: { id: string; gems: { gte: number } };
        data: { gems: { decrement: number } };
      }) => {
        const u = users.get(where.id);
        if (!u || u.gems < where.gems.gte) return { count: 0 };
        u.gems -= data.gems.decrement;
        return { count: 1 };
      },
    ),
  };
  const inventoryItem = {
    findMany: vi.fn(async ({ where }: { where: Where }) =>
      inventory.filter((r) => matches(r, where)).map((r) => ({ ...r })),
    ),
    findUnique: vi.fn(
      async ({ where }: { where: { userId_cosmeticId: { userId: string; cosmeticId: string } } }) =>
        inventory.find(
          (r) =>
            r.userId === where.userId_cosmeticId.userId &&
            r.cosmeticId === where.userId_cosmeticId.cosmeticId,
        ) ?? null,
    ),
    create: vi.fn(
      async ({ data }: { data: { userId: string; cosmeticId: string; equipped?: boolean } }) => {
        if (inventory.some((r) => r.userId === data.userId && r.cosmeticId === data.cosmeticId)) {
          throw Object.assign(new Error("unique"), { code: "P2002" });
        }
        const row = {
          userId: data.userId,
          cosmeticId: data.cosmeticId,
          equipped: data.equipped ?? false,
        };
        inventory.push(row);
        return row;
      },
    ),
    updateMany: vi.fn(async ({ where, data }: { where: Where; data: { equipped: boolean } }) => {
      let count = 0;
      for (const r of inventory) {
        if (!matches(r, where)) continue;
        r.equipped = data.equipped;
        count++;
      }
      return { count };
    }),
    update: vi.fn(
      async ({
        where,
        data,
      }: {
        where: { userId_cosmeticId: { userId: string; cosmeticId: string } };
        data: { equipped: boolean };
      }) => {
        const r = inventory.find(
          (x) =>
            x.userId === where.userId_cosmeticId.userId &&
            x.cosmeticId === where.userId_cosmeticId.cosmeticId,
        )!;
        r.equipped = data.equipped;
        return r;
      },
    ),
    deleteMany: vi.fn(async () => ({ count: 0 })),
  };
  const prisma = {
    user,
    inventoryItem,
    $transaction: vi.fn(async (arg: unknown) =>
      typeof arg === "function"
        ? (arg as (tx: unknown) => unknown)(prisma)
        : Promise.all(arg as unknown[]),
    ),
  };
  class PrismaClientKnownRequestError extends Error {}
  return { prisma, Prisma: { PrismaClientKnownRequestError } };
});
vi.mock("@aso/db/ledger", () => ({
  recordLedger: vi.fn(async (_tx: unknown, e: (typeof ledger)[number]) => {
    ledger.push(e);
  }),
}));
vi.mock("../middleware/requireAuth.js", () => ({
  requireAuth: (req: { user?: { sub: string } }, _res: unknown, next: () => void) => {
    req.user = { sub: currentUser };
    next();
  },
}));

const { cosmeticsRouter } = await import("./cosmetics.js");
const { errorHandler } = await import("../middleware/error.js");
const app = express();
app.use(express.json());
app.use("/api/cosmetics", cosmeticsRouter);
app.use(errorHandler);

const addUser = (
  id: string,
  gems: number,
  vipTier = "NONE",
  selfExcludedUntil: Date | null = null,
) => users.set(id, { id, gems, vipTier, selfExcludedUntil });

beforeEach(() => {
  users.clear();
  inventory.length = 0;
  ledger.length = 0;
  currentUser = "u1";
});

describe("купуване с камъни", () => {
  it("рамка на аватара: камъните се смъкват, предметът е твой, редът в регистъра е записан", async () => {
    addUser("u1", 500);
    const res = await request(app).post("/api/cosmetics/buy").send({ id: "PROFILE.FRAME.ruby" });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ gems: 300, ownedId: "PROFILE.FRAME.ruby" });
    expect(inventory).toEqual([
      { userId: "u1", cosmeticId: "PROFILE.FRAME.ruby", equipped: false },
    ]);
    expect(ledger).toEqual([
      { userId: "u1", currency: "GEMS", delta: -200, reason: "SHOP", refId: "PROFILE.FRAME.ruby" },
    ]);
  });

  it("недостатъчно камъни → 400, нищо не се смъква и нищо не се дава", async () => {
    addUser("u1", 199);
    const res = await request(app).post("/api/cosmetics/buy").send({ id: "PROFILE.FRAME.ruby" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("insufficient_gems");
    expect(users.get("u1")!.gems).toBe(199);
    expect(inventory).toHaveLength(0);
    expect(ledger).toHaveLength(0);
  });

  it("VIP-ексклузивна рамка без VIP → 403; със Silver минава", async () => {
    addUser("u1", 1000);
    expect(
      (await request(app).post("/api/cosmetics/buy").send({ id: "PROFILE.FRAME.royal" })).status,
    ).toBe(403);
    users.get("u1")!.vipTier = "SILVER";
    expect(
      (await request(app).post("/api/cosmetics/buy").send({ id: "PROFILE.FRAME.royal" })).status,
    ).toBe(201);
  });

  it("втора покупка на същото → 409, без втори дебит", async () => {
    addUser("u1", 1000);
    await request(app).post("/api/cosmetics/buy").send({ id: "DOMINO.FELT.sapphire" }).expect(201);
    const again = await request(app)
      .post("/api/cosmetics/buy")
      .send({ id: "DOMINO.FELT.sapphire" });
    expect(again.status).toBe(409);
    expect(users.get("u1")!.gems).toBe(850);
  });

  it("самоизключен играч не купува и с камъни (403)", async () => {
    addUser("u1", 1000, "NONE", new Date(Date.now() + 86_400_000));
    const res = await request(app).post("/api/cosmetics/buy").send({ id: "PROFILE.WINFX.gold" });
    expect(res.status).toBe(403);
    expect(inventory).toHaveLength(0);
  });

  it("непознат артикул → 400", async () => {
    addUser("u1", 1000);
    expect(
      (await request(app).post("/api/cosmetics/buy").send({ id: "PROFILE.FRAME.nope" })).status,
    ).toBe(400);
  });
});

describe("слагане по слот", () => {
  it("нова рамка сваля старата, но не пипа победната заря", async () => {
    addUser("u1", 0);
    inventory.push(
      { userId: "u1", cosmeticId: "PROFILE.FRAME.brass", equipped: true },
      { userId: "u1", cosmeticId: "PROFILE.FRAME.ruby", equipped: false },
      { userId: "u1", cosmeticId: "PROFILE.WINFX.gold", equipped: true },
    );
    const res = await request(app).post("/api/cosmetics/equip").send({ id: "PROFILE.FRAME.ruby" });
    expect(res.status).toBe(200);
    expect([...res.body.equipped].sort()).toEqual(["PROFILE.FRAME.ruby", "PROFILE.WINFX.gold"]);
  });

  it("непритежаван артикул не се слага", async () => {
    addUser("u1", 0);
    const res = await request(app).post("/api/cosmetics/equip").send({ id: "PROFILE.FRAME.ruby" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("not_owned");
  });
});

describe("каталогът на профила", () => {
  it("GET ?game=PROFILE връща рамките и зарите с притежавано/сложено/заключено", async () => {
    addUser("u1", 50);
    inventory.push({ userId: "u1", cosmeticId: "PROFILE.FRAME.brass", equipped: true });
    const res = await request(app).get("/api/cosmetics?game=profile");
    expect(res.status).toBe(200);
    expect(res.body.game).toBe("PROFILE");
    const brass = res.body.items.find((i: { id: string }) => i.id === "PROFILE.FRAME.brass");
    expect(brass).toMatchObject({ owned: true, equipped: true, locked: false });
    const royal = res.body.items.find((i: { id: string }) => i.id === "PROFILE.FRAME.royal");
    expect(royal).toMatchObject({ owned: false, locked: true });
    expect(res.body.items.some((i: { type: string }) => i.type === "WINFX")).toBe(true);
  });

  it("непознат обхват → 400", async () => {
    addUser("u1", 0);
    expect((await request(app).get("/api/cosmetics?game=NOPE")).status).toBe(400);
  });
});
