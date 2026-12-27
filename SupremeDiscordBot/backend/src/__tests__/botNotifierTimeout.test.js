// backend/src/__tests__/botNotifierTimeout.test.js
// М31 (docs/TICKET_MOVE_PRIORITY_SPEC.md): „ботът не отговори навреме“ не е „ботът отказа“ — той може да
// довърши след нас. Маршрутите трябва да ги различават.
import { describe, it, expect, vi, beforeEach } from "vitest";

const post = vi.fn();
vi.mock("axios", () => ({ default: { post: (...a) => post(...a) } }));
vi.mock("../lib/prisma.js", () => ({ prisma: {} }));
const { notifyBotVerbose } = await import("../services/botNotifier.js");

beforeEach(() => { vi.clearAllMocks(); process.env.API_SECRET = "test-secret"; });
const fail = (code, extra = {}) => post.mockRejectedValueOnce(Object.assign(new Error(code), { code, ...extra }));

describe("notifyBotVerbose — времето за отговор", () => {
  it("по подразбиране 15 s; маршрутът може да поиска повече", async () => {
    post.mockResolvedValue({ data: { ok: true } });
    await notifyBotVerbose("TICKET_MANAGE", {});
    await notifyBotVerbose("TICKET_MANAGE", {}, { timeout: 45_000 });
    expect(post.mock.calls.map(([, , o]) => o.timeout)).toEqual([15_000, 45_000]);
  });
  it.each(["ECONNABORTED", "ETIMEDOUT", "ECONNRESET"])("%s без отговор → timedOut", async (code) => {
    fail(code);
    expect(await notifyBotVerbose("TICKET_MANAGE", {})).toMatchObject({ timedOut: true, botStatus: null });
  });
  it("ботът е спрян или е отговорил с грешка → не е изтекло време", async () => {
    fail("ECONNREFUSED");
    expect(await notifyBotVerbose("TICKET_MANAGE", {})).toMatchObject({ timedOut: false });
    fail("ERR_BAD_RESPONSE", { response: { status: 502, data: { error: "Missing Permissions" } } });
    expect(await notifyBotVerbose("TICKET_MANAGE", {})).toMatchObject({ timedOut: false, botStatus: 502, botError: "Missing Permissions" });
  });
});
