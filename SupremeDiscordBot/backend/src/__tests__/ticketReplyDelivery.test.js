// backend/src/__tests__/ticketReplyDelivery.test.js
// Тестер (15.12.2026): отговор от таблото → „The bot is unreachable right now“.
// Ботът връща 502 { ok:false, reason } и когато е ЖИВ, но не може да пише (няма
// канал, няма права). notifyBot смачкваше всеки не-2xx до null и маршрутът
// казваше „недостъпен“ — човекът не можеше да разбере какво да поправи.
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("axios", () => ({ default: { post: vi.fn() }, __esModule: true }));
const axios = (await import("axios")).default;
const { sendTicketReply } = await import("../services/botNotifier.js");

const args = { serverId: "1", channelId: "2", content: "здравей", authorName: "a", authorId: "3", ticketId: "t", number: 1 };
const httpErr = (status, data) => Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });

beforeEach(() => {
  process.env.API_SECRET = "s";
  axios.post.mockReset();
});

describe("sendTicketReply — доставено, отказано, недостъпно", () => {
  it("доставено → { ok: true, messageId }", async () => {
    axios.post.mockResolvedValue({ data: { ok: true, messageId: "m1" } });
    expect(await sendTicketReply(args)).toEqual({ ok: true, messageId: "m1" });
  });
  it("ботът е жив, но отказва → { ok: false, reason } с неговата причина", async () => {
    axios.post.mockRejectedValue(httpErr(502, { ok: false, reason: "Ticket channel not found or not text-based" }));
    expect(await sendTicketReply(args)).toEqual({ ok: false, reason: "Ticket channel not found or not text-based" });
  });
  it("няма отговор (мрежа, timeout) → null = наистина недостъпен", async () => {
    axios.post.mockRejectedValue(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }));
    expect(await sendTicketReply(args)).toBeNull();
  });
  it("5xx без причина от бота също е недостъпен, не „отказ“", async () => {
    axios.post.mockRejectedValue(httpErr(503, "<html>Service Unavailable</html>"));
    expect(await sendTicketReply(args)).toBeNull();
  });
});
