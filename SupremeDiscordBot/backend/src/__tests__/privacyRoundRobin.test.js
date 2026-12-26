// backend/src/__tests__/privacyRoundRobin.test.js
// LG1 (финално ревю на 3.17.0, Правния): /privacy info показва и в колко списъка за
// разпределяне по ред е човекът — /privacy delete го маха оттам (lib/dsr.js, PR1).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const { summarizeDiscordUser } = await import("../lib/dsr.js");
const UID = "100000000000000001";

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.user.findUnique.mockResolvedValue(null);
});

describe("summarizeDiscordUser — roundRobinLists", () => {
  it("брои сървърите, в чийто списък е човекът", async () => {
    prismaMock.server.count.mockImplementation(async ({ where } = {}) => (where?.roundRobinStaffIds?.has === UID ? 3 : 0));
    const s = await summarizeDiscordUser(UID);
    expect(s.counts.roundRobinLists).toBe(3);
    expect(prismaMock.server.count).toHaveBeenCalledWith({ where: { roundRobinStaffIds: { has: UID } } });
  });
});
