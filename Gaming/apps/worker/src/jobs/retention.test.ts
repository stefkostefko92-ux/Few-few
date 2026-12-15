import { describe, expect, it, vi } from "vitest";

// Сроковете от политиката за поверителност се спазват от кода.

const calls: Record<string, unknown[]> = { notification: [], chatReport: [], collusionFlag: [], adminAudit: [] };
const del = (model: string) =>
  vi.fn(async (args: unknown) => {
    calls[model]!.push(args);
    return { count: 1 };
  });
vi.mock("@aso/db", () => ({
  prisma: {
    notification: { deleteMany: del("notification") },
    chatReport: { deleteMany: del("chatReport") },
    collusionFlag: { deleteMany: del("collusionFlag") },
    adminAudit: { deleteMany: del("adminAudit") },
  },
}));
vi.mock("../logger.js", () => ({ logger: { info: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { pruneRetention, RETENTION_DAYS } = await import("./retention.js");

const now = new Date("2026-11-29T03:15:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

describe("срокове за съхранение", () => {
  it("трие само изтеклото и само приключеното", async () => {
    const removed = await pruneRetention(now);
    expect(removed).toEqual({ notifications: 1, chatReports: 1, collusionDismissed: 1, collusionConfirmed: 1, adminAudit: 1 });

    // Известия: само прочетените, по-стари от 90 дни.
    expect(calls.notification![0]).toEqual({ where: { readAt: { not: null, lt: daysAgo(RETENTION_DAYS.notificationsRead) } } });
    // Доклади: само приключените — отворените никога не се трият от тук.
    expect(calls.chatReport![0]).toEqual({
      where: { status: { in: ["RESOLVED", "DISMISSED"] }, createdAt: { lt: daysAgo(365) } },
    });
    // Колюзия: отхвърлените след 6 месеца, потвърдените след 24, по датата на прегледа.
    expect(calls.collusionFlag).toEqual([
      { where: { status: "DISMISSED", reviewedAt: { not: null, lt: daysAgo(183) } } },
      { where: { status: "CONFIRMED", reviewedAt: { not: null, lt: daysAgo(730) } } },
    ]);
    expect(calls.adminAudit![0]).toEqual({ where: { createdAt: { lt: daysAgo(730) } } });
  });
});
