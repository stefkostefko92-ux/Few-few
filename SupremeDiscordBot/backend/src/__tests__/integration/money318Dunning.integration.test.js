// backend/src/__tests__/integration/money318Dunning.integration.test.js
// 3.18.0, кръг 2 (MO2/RT2/KG) срещу ЖИВ Postgres: заявката на дунинга изключва
// само сървъра, платен през Discord, и НЕ губи редовете с NULL колони.
//
// Мокът в dunning.test.js съди с ръчна тризначна логика; тук самият Postgres
// доказва, че Prisma не превежда изключението в `<>`/`NOT (...)`, които тихо
// пускат NULL редовете. Тестът пише само собствените си редове (префикс m318d_)
// и ги трие накрая — не прави TRUNCATE на общата база.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma, makeServer } from "./db.js";

vi.mock("../../services/botNotifier.js", () => ({
  dmUser: vi.fn(async () => null), reconcileWhitelabel: vi.fn(async () => null), notifyBot: vi.fn(async () => null),
}));

const { stuckPastDueWhere } = await import("../../jobs/dunning.js");

const OLD = new Date("2026-01-01T00:00:00Z");
const CUTOFF = new Date("2026-12-01T00:00:00Z");
const ROWS = {
  m318d_null: { planSource: null, discordEntitlementId: null },
  m318d_stripe: { planSource: "stripe", discordEntitlementId: null },
  m318d_discord_noent: { planSource: "discord", discordEntitlementId: null },
  m318d_null_oldent: { planSource: null, discordEntitlementId: "m318d_ent_old" },
  m318d_discord_paid: { planSource: "discord", discordEntitlementId: "m318d_ent_1" },
};
const IDS = Object.keys(ROWS);

beforeAll(async () => {
  await prisma.server.deleteMany({ where: { id: { in: IDS } } });
  for (const [id, over] of Object.entries(ROWS)) {
    await makeServer({ id, isPremium: true, stripeStatus: "past_due", pastDueSince: OLD, ...over });
  }
});

afterAll(async () => {
  await prisma.server.deleteMany({ where: { id: { in: IDS } } });
  await prisma.$disconnect();
});

describe("stuckPastDueWhere срещу Postgres", () => {
  it("избира всички заседнали освен сървъра, платен през Discord (вкл. NULL редовете)", async () => {
    const rows = await prisma.server.findMany({
      where: { AND: [stuckPastDueWhere(CUTOFF), { id: { in: IDS } }] },
      select: { id: true },
      orderBy: { id: "asc" },
    });
    expect(rows.map((r) => r.id)).toEqual(
      ["m318d_discord_noent", "m318d_null", "m318d_null_oldent", "m318d_stripe"],
    );
  });

  it("контрола: Prisma `NOT` върху същите полета губи NULL реда (затова кодът ползва OR)", async () => {
    const rows = await prisma.server.findMany({
      where: {
        AND: [
          { isPremium: true, stripeStatus: "past_due", pastDueSince: { not: null, lt: CUTOFF } },
          { NOT: { planSource: "discord", discordEntitlementId: { not: null } } },
          { id: { in: IDS } },
        ],
      },
      select: { id: true },
    });
    expect(rows.map((r) => r.id)).not.toContain("m318d_null_oldent");
  });
});
