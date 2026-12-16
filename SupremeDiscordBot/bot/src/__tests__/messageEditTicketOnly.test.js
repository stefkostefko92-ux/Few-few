// bot/src/__tests__/messageEditTicketOnly.test.js
// 3.15.2 (преглед на привилегированите intents): текстът на редактирано съобщение стига до
// бекенда САМО ако каналът е тикет. Преди ботът пращаше всяка редакция от всеки канал
// (бекендът отговаряше 204 и не пазеше нищо) — а декларираме, че извън тикет каналите
// съдържанието не се обработва. Справката „тикет ли е каналът“ не носи съдържание.
import { describe, it, expect, vi, beforeEach } from "vitest";

const apiGet = vi.fn();
const markTicketMessage = vi.fn(() => Promise.resolve());
vi.mock("../utils/api.js", () => ({
  default: { get: (...a) => apiGet(...a), post: vi.fn(async () => ({ data: {} })), patch: vi.fn(async () => ({ data: {} })) },
  markTicketMessage: (...a) => markTicketMessage(...a),
}));
vi.mock("../utils/serverEventLog.js", () => ({
  logServerEvent: vi.fn(async () => {}),
  isEventCategoryEnabled: vi.fn(async () => false),
}));

const messageUpdate = (await import("../events/messageUpdate.js")).default;
const { ticketChannelCache } = await import("../utils/ticketCaches.js");

const GUILD = "111111111111111111";
const edit = ({ channelId = "300000000000000001", bot = false, partial = false, content = "secret edit" } = {}) => ([
  { partial: false, content: "before" },
  { id: "400000000000000001", guildId: GUILD, channelId, partial, content, author: { id: "5", bot, username: "u" } },
]);
const notFound = () => Object.assign(new Error("404"), { response: { status: 404 } });
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  vi.clearAllMocks();
  ticketChannelCache.clear();
});

describe("редакция на съобщение → транскрипт само в тикет канал", () => {
  it("канал, който не е тикет → текстът НЕ напуска бота", async () => {
    apiGet.mockRejectedValue(notFound());
    await messageUpdate.execute(...edit());
    await flush();
    expect(apiGet).toHaveBeenCalledWith("/bot/ticket/by-channel/300000000000000001?includeClosed=1");
    expect(markTicketMessage).not.toHaveBeenCalled();
  });

  it("тикет канал → редакцията влиза в транскрипта", async () => {
    apiGet.mockResolvedValue({ data: { id: "t1" } });
    await messageUpdate.execute(...edit());
    await flush();
    expect(markTicketMessage).toHaveBeenCalledWith("400000000000000001", "edit", "secret edit");
  });

  it("отговорът „не е тикет“ се помни — втора редакция не пита пак и не праща текст", async () => {
    apiGet.mockRejectedValue(notFound());
    await messageUpdate.execute(...edit());
    await messageUpdate.execute(...edit({ content: "second" }));
    await flush();
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(markTicketMessage).not.toHaveBeenCalled();
  });

  it("справката се провали (500) → текстът не се праща (fail closed)", async () => {
    apiGet.mockRejectedValue(Object.assign(new Error("500"), { response: { status: 500 } }));
    await messageUpdate.execute(...edit());
    await flush();
    expect(markTicketMessage).not.toHaveBeenCalled();
  });

  it("ботско или частично съобщение → нищо", async () => {
    apiGet.mockResolvedValue({ data: { id: "t1" } });
    await messageUpdate.execute(...edit({ bot: true }));
    await messageUpdate.execute(...edit({ partial: true }));
    await flush();
    expect(markTicketMessage).not.toHaveBeenCalled();
  });
});
