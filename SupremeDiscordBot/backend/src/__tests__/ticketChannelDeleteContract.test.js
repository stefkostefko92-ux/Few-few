// backend/src/__tests__/ticketChannelDeleteContract.test.js
// RB3 (финално ревю на 3.17.0, Изпитателят): договорът бекенд → бот за триенето на канала.
// Бекендът вика notifyBotVerbose("TICKET_CHANNEL_DELETE"), а ботът слуша на
// /internal/ticket-channel-delete (bot/src/__tests__/ticketChannelDelete.test.js пази своята страна).
// Пътят се получава от името на събитието — тук се пинва точният адрес, тайната и тялото.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const post = vi.fn();
vi.mock("axios", () => ({ default: { post: (...a) => post(...a) }, __esModule: true }));

const { notifyBotVerbose } = await import("../services/botNotifier.js");

describe("notifyBotVerbose(TICKET_CHANNEL_DELETE)", () => {
  const env = { ...process.env };
  beforeEach(() => {
    post.mockReset();
    process.env.BOT_API_URL = "http://bot:3001";
    process.env.API_SECRET = "test-secret-not-real";
  });
  afterEach(() => { process.env = { ...env }; });

  it("POST към /internal/ticket-channel-delete с тайната и ID-тата; връща тялото на бота", async () => {
    post.mockResolvedValue({ data: { ok: true, gone: true } });
    const r = await notifyBotVerbose("TICKET_CHANNEL_DELETE", { serverId: "222222222222222222", channelId: "333333333333333333" });
    expect(post).toHaveBeenCalledTimes(1);
    const [url, body, opts] = post.mock.calls[0];
    expect(url).toBe("http://bot:3001/internal/ticket-channel-delete");
    expect(body).toEqual({ serverId: "222222222222222222", channelId: "333333333333333333" });
    expect(opts.headers["x-bot-secret"]).toBe("test-secret-not-real");
    expect(r).toEqual({ ok: true, gone: true });
  });

  it("502 от бота (липсващо право) → { botError, botStatus: 502 }, без хвърляне — маршрутът дава channelDeleted:false", async () => {
    post.mockRejectedValue(Object.assign(new Error("Request failed with status code 502"), { response: { status: 502, data: { ok: false, error: "MISSING_PERMISSIONS" } } }));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await notifyBotVerbose("TICKET_CHANNEL_DELETE", { serverId: "222222222222222222", channelId: "333333333333333333" });
    expect(r).toMatchObject({ botError: "MISSING_PERMISSIONS", botStatus: 502 });
    expect(r.ok).toBeUndefined();
    err.mockRestore();
  });
});
