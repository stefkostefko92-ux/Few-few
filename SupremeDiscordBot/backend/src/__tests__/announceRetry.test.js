// backend/src/__tests__/announceRetry.test.js
// Одит за готовност (14.12.2026): трите пътя на приключване на раздаване (cron, таблото,
// /giveaway end) и затварянето на анкета пишеха endedAt/closedAt в базата и известяваха
// бота с notifyBot(...).catch(() => {}). Бот, рестартиран в тази минута (деплой) → победителите
// никога не се обявяват, бутонът „Enter“ остава жив, а базата води раздаването за приключено.
// Сега: announcedAt се пише само при потвърждение от бота; минутна задача преобявява
// непотвърдените със СЪЩИТЕ победители (без ново теглене).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
const notifyBotVerbose = vi.fn();
vi.mock("../services/botNotifier.js", () => ({ notifyBotVerbose: (...a) => notifyBotVerbose(...a), notifyBot: vi.fn() }));

const { announceGiveaway, retryUnannounced, ANNOUNCE_RETRY_MAX_AGE_MS } = await import("../lib/announce.js");
const { pushPollUpdate } = await import("../lib/pollUpdate.js");

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const G = { id: "g1", serverId: "s1", channelId: "c1", messageId: "m1", prize: "Nitro", winnerIds: ["u1"] };

beforeEach(() => { vi.resetAllMocks(); });

describe("обявяването на раздаване", () => {
  it("потвърдено от бота → announcedAt", async () => {
    notifyBotVerbose.mockResolvedValue({ ok: true });
    expect(await announceGiveaway(G, ["u1"])).toBe(true);
    expect(notifyBotVerbose).toHaveBeenCalledWith("GIVEAWAY_ENDED", expect.objectContaining({ serverId: "s1", giveawayId: "g1", winners: ["u1"] }));
    expect(prismaMock.giveaway.updateMany).toHaveBeenCalledWith({ where: { id: "g1" }, data: { announcedAt: expect.any(Date) } });
  });
  it("ботът недостъпен → announcedAt остава празен (следващата минута опитва пак)", async () => {
    notifyBotVerbose.mockResolvedValue({ botError: "connect ECONNREFUSED" });
    expect(await announceGiveaway(G, ["u1"])).toBe(false);
    expect(prismaMock.giveaway.updateMany).not.toHaveBeenCalled();
  });
});

describe("повторно обявяване на непотвърдените", () => {
  it("преобявява със СЪЩИТЕ победители и само в прозореца (≥1 мин след края, ≤24 ч)", async () => {
    const now = new Date("2026-12-14T12:00:00Z");
    prismaMock.giveaway.findMany.mockResolvedValue([G]);
    prismaMock.poll.findMany.mockResolvedValue([]);
    notifyBotVerbose.mockResolvedValue({ ok: true });
    const r = await retryUnannounced(now);
    const where = prismaMock.giveaway.findMany.mock.calls[0][0].where;
    expect(where.announcedAt).toBeNull();
    expect(where.endedAt.lte.getTime()).toBe(now.getTime() - 60_000);
    expect(where.endedAt.gte.getTime()).toBe(now.getTime() - ANNOUNCE_RETRY_MAX_AGE_MS);
    expect(notifyBotVerbose).toHaveBeenCalledWith("GIVEAWAY_ENDED", expect.objectContaining({ winners: ["u1"] }));
    expect(r).toMatchObject({ giveaways: 1 });
  });
  it("непотвърдена затворена анкета се прерисува; успех → announcedAt", async () => {
    const now = new Date("2026-12-14T12:00:00Z");
    prismaMock.giveaway.findMany.mockResolvedValue([]);
    prismaMock.poll.findMany.mockResolvedValue([{ id: "p1" }]);
    prismaMock.poll.findUnique.mockResolvedValue({ id: "p1", serverId: "s1", channelId: "c1", messageId: "m2", question: "Q", options: ["a", "b"], votes: [], multiChoice: false, closedAt: new Date("2026-12-14T11:50:00Z") });
    notifyBotVerbose.mockResolvedValue({ ok: true });
    const r = await retryUnannounced(now);
    expect(notifyBotVerbose).toHaveBeenCalledWith("POLL_UPDATE", expect.objectContaining({ pollId: "p1", closed: true }));
    expect(prismaMock.poll.updateMany).toHaveBeenCalledWith({ where: { id: "p1" }, data: { announcedAt: expect.any(Date) } });
    expect(r).toMatchObject({ polls: 1 });
  });
});

describe("анкета: обновяване без потвърждение не се води за обявено", () => {
  it("ботът недостъпен при затворена анкета → false, без announcedAt", async () => {
    prismaMock.poll.findUnique.mockResolvedValue({ id: "p1", serverId: "s1", channelId: "c1", messageId: "m2", question: "Q", options: ["a"], votes: [], multiChoice: false, closedAt: new Date() });
    notifyBotVerbose.mockResolvedValue({ botError: "timeout" });
    expect(await pushPollUpdate("p1")).toBe(false);
    expect(prismaMock.poll.updateMany).not.toHaveBeenCalled();
  });
  it("отворена анкета (глас) не пипа announcedAt", async () => {
    prismaMock.poll.findUnique.mockResolvedValue({ id: "p1", serverId: "s1", channelId: "c1", messageId: "m2", question: "Q", options: ["a"], votes: [], multiChoice: false, closedAt: null });
    notifyBotVerbose.mockResolvedValue({ ok: true });
    expect(await pushPollUpdate("p1")).toBe(true);
    expect(prismaMock.poll.updateMany).not.toHaveBeenCalled();
  });
});

describe("всички пътища на приключване минават през потвърденото обявяване", () => {
  const read = (f) => readFileSync(join(SRC, f), "utf8");
  it("cron, таблото и /giveaway end/reroll ползват announceGiveaway, не notifyBot(…).catch", () => {
    for (const f of ["services/scheduler.js", "routes/automation.js", "routes/bot_v18.js"]) {
      const s = read(f);
      expect(s, f).toMatch(/announceGiveaway\(/);
      expect(s, f).not.toMatch(/notifyBot\("GIVEAWAY_ENDED"/);
    }
  });
  it("reroll нулира announcedAt, за да се преобяви при провал", () => {
    expect(read("routes/bot_v18.js")).toMatch(/announcedAt: null/);
  });
  it("минутната задача вика retryUnannounced", () => {
    expect(read("services/scheduler.js")).toMatch(/retryUnannounced\(/);
  });
  it("миграцията добавя announcedAt и попълва вече приключилите (иначе би преобявила историята)", () => {
    const dir = join(SRC, "..", "prisma", "migrations");
    const m = readdirSync(dir).find((d) => /announce/.test(d));
    expect(m, "миграция за announcedAt").toBeTruthy();
    const sql = readFileSync(join(dir, m, "migration.sql"), "utf8");
    expect(sql).toMatch(/ALTER TABLE "giveaways" ADD COLUMN "announcedAt"/);
    expect(sql).toMatch(/ALTER TABLE "polls" ADD COLUMN "announcedAt"/);
    expect(sql).toMatch(/UPDATE "giveaways" SET "announcedAt" = "endedAt" WHERE "endedAt" IS NOT NULL/);
    expect(sql).toMatch(/UPDATE "polls" SET "announcedAt" = "closedAt" WHERE "closedAt" IS NOT NULL/);
  });
});
