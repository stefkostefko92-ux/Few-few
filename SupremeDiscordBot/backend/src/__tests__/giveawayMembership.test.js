// backend/src/__tests__/giveawayMembership.test.js
// А4 / 3.15.2: ботът отговаря с частичен резултат { present, unknown }. Печелят потвърдено
// присъстващите и непроверените („не знам“ → fail-open по id); потвърдено напусналите — никога.
// Преди една грешка изхвърляше цялата партида и тя минаваше без никаква проверка (Кодаджията).
import { describe, it, expect, vi, beforeEach } from "vitest";

const notifyBot = vi.fn();
vi.mock("../services/botNotifier.js", () => ({ notifyBot: (...a) => notifyBot(...a) }));

const { botMembership, drawWinners } = await import("../lib/giveawayDraw.js");

beforeEach(() => vi.clearAllMocks());

describe("botMembership — частичният отговор на бота", () => {
  it("присъстващите + непроверените могат да печелят; напусналите не", async () => {
    notifyBot.mockResolvedValue({ ok: true, present: ["a"], unknown: ["c"] });
    const s = await botMembership("1", ["a", "b", "c"]);
    expect([...s].sort()).toEqual(["a", "c"]);
  });
  it("отговор без `unknown` (стар бот) → само `present`", async () => {
    notifyBot.mockResolvedValue({ ok: true, present: ["a"] });
    expect([...(await botMembership("1", ["a", "b"]))]).toEqual(["a"]);
  });
  it("ботът недостъпен → null (fail-open за цялата партида, както преди)", async () => {
    notifyBot.mockResolvedValue(null);
    expect(await botMembership("1", ["a"])).toBeNull();
    notifyBot.mockImplementation(async () => { throw new Error("ECONNREFUSED"); });
    expect(await botMembership("1", ["a"])).toBeNull();
  });
  it("drawWinners през botMembership: потвърдено напуснал не печели, непроверен — да", async () => {
    notifyBot.mockResolvedValue({ ok: true, present: [], unknown: ["c"] });
    const w = await drawWinners({ serverId: "1", winnerCount: 3 }, [{ userId: "b" }, { userId: "c" }]);
    expect(w).toEqual(["c"]);
  });
});
