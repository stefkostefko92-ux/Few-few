// backend/src/__tests__/dataRetentionReopenRace.test.js
// Финално ревю на 3.17.0 (Кодаджията KD1, Дискорджията KD2, Правния PR10 — потвърдено от трима
// проверители): Free чистката (секция 1 на runRetentionJob) четеше кандидатите и после триеше
// съобщенията БЕЗУСЛОВНО. Тикет, отворен наново от бутона в Discord между четенето и триенето,
// губеше съобщенията си — същият клас като K1 в метлата (lib/archiveCleanup.js).
// Поправката: условен запис първо (още затворен и още стар), съобщенията — само ако е минал.
import { describe, it, expect, vi, beforeEach } from "vitest";

const calls = [];
const state = { count: 1 };

const tx = {
  ticket: {
    updateMany: vi.fn(async (args) => { calls.push(["tx.ticket.updateMany", args]); return { count: state.count }; }),
    update: vi.fn(async (args) => { calls.push(["tx.ticket.update", args]); return {}; }),
  },
  ticketMessage: {
    deleteMany: vi.fn(async (args) => { calls.push(["tx.ticketMessage.deleteMany", args]); return { count: 3 }; }),
  },
};

vi.mock("../lib/prisma.js", () => ({
  prisma: {
    ticket: {
      // Само секция 1 търси затворени тикети по closedAt; останалите секции не получават кандидати.
      findMany: vi.fn(async ({ where } = {}) => (where?.closedAt && where?.status ? [{ id: "t1", serverId: "s1" }] : [])),
      update: vi.fn(async (args) => { calls.push(["ticket.update", args]); return {}; }),
      updateMany: vi.fn(async (args) => { calls.push(["ticket.updateMany", args]); return { count: state.count }; }),
    },
    ticketMessage: {
      deleteMany: vi.fn(async (args) => { calls.push(["ticketMessage.deleteMany", args]); return { count: 3 }; }),
    },
    $transaction: vi.fn(async (arg) => (typeof arg === "function" ? arg(tx) : Promise.all(arg))),
  },
}));

const { runRetentionJob } = await import("../jobs/dataRetention.js");

const deletes = () => calls.filter(([name]) => name.endsWith("ticketMessage.deleteMany"));

beforeEach(() => {
  calls.length = 0;
  state.count = 1;
});

describe("runRetentionJob — секция 1 (Free, 30 дни) и повторно отворен тикет", () => {
  it("тикет, отворен наново между четенето и записа: нищо не се трие и не се анонимизира", async () => {
    state.count = 0; // условният запис не намира затворен и стар тикет
    const r = await runRetentionJob();
    expect(deletes()).toEqual([]);
    expect(r.ticketsAnonymized).toBe(0);
  });

  it("още затворен и стар: първо условният запис, после съобщенията — в една транзакция", async () => {
    const r = await runRetentionJob();
    const names = calls.map(([name]) => name).filter((n) => n.includes("ticket"));
    expect(names).toEqual(["tx.ticket.updateMany", "tx.ticketMessage.deleteMany"]);
    const where = calls[0][1].where;
    expect(where.id).toBe("t1");
    expect(where.status).toEqual({ in: ["CLOSED", "ARCHIVED"] });
    expect(where.closedAt.lt).toBeInstanceOf(Date);
    expect(calls[0][1].data.archiveHtml).toMatch(/^<!-- anonymized /);
    expect(calls[0][1].data).toMatchObject({ closeReason: null, feedbackComment: null });
    expect(calls[1][1]).toEqual({ where: { ticketId: "t1" } });
    expect(r.ticketsAnonymized).toBe(1);
  });

  it("границата е точно 30 дни назад — и в търсенето, и в условния запис (Изпитателят)", async () => {
    const NOW = new Date("2026-12-16T12:00:00Z").getTime();
    const spy = vi.spyOn(Date, "now").mockReturnValue(NOW);
    try {
      const { prisma } = await import("../lib/prisma.js");
      await runRetentionJob();
      const cutoff = NOW - 30 * 24 * 60 * 60 * 1000;
      const findWhere = prisma.ticket.findMany.mock.calls.find(([a]) => a?.where?.closedAt && a?.where?.status)[0].where;
      expect(findWhere.closedAt.lt.getTime()).toBe(cutoff);
      const cond = calls.find(([name]) => name === "tx.ticket.updateMany")[1].where;
      expect(cond.closedAt.lt.getTime()).toBe(cutoff);
    } finally {
      spy.mockRestore();
    }
  });
});
