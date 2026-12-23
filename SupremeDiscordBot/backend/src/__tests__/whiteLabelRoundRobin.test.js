// backend/src/__tests__/whiteLabelRoundRobin.test.js
// 3.17.1 — разпределянето по ред на white-label сървър. Писани ПРЕДИ поправката.
//
// Бъгът (стар, от преди 3.17): справката „още ли е в сървъра“ (`Get Guild Member`) вървеше
// винаги с токена на ГЛАВНИЯ бот (`process.env.BOT_TOKEN`). На white-label сървър, където е
// само ботът на клиента, Discord отговаря „Unknown guild“ (10004) или „Missing access“
// (50001) за всеки човек → всички се прескачат → тикетите остават неназначени, без грешка.
//
// Очакване:
//   • активен white-label (тарифа + запазен токен + не е спрян) → първо токенът на клиента;
//   • ботът на клиента не вижда сървъра → същата справка с главния бот (и токенът на клиента
//     не се пробва пак за следващите хора в същия тикет);
//   • само „Unknown member“ (404 + код 10007) значи „напуснал“ → без втора справка;
//   • спрян бот, без тарифа или повреден токен → само главният бот, както преди;
//   • токенът не се появява в логовете.
// Кодовете са от официалната документация на Discord (JSON Error Codes: 10004 Unknown guild,
// 10007 Unknown member, 50001 Missing access), проверени на 16.12.2026.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
const discordRequest = vi.fn();
vi.mock("../lib/discordRest.js", () => ({ discordRequest: (...a) => discordRequest(...a) }));
let TIER = { isPremium: true, hasWhiteLabel: true };
vi.mock("../lib/premium.js", async (orig) => ({
  ...(await orig()),
  getServerTier: vi.fn(async () => TIER),
}));
const decrypt = vi.fn((c) => {
  if (c === "enc:custom") return "CUSTOM.TOKEN.value";
  throw new Error("Unsupported state or unable to authenticate data");
});
vi.mock("../lib/crypto.js", async (orig) => ({ ...(await orig()), decrypt: (...a) => decrypt(...a) }));

const { pickNextAssignee } = await import("../services/roundRobin.js");

const SID = "222222222222222222";
const MAIN = "MAIN.TOKEN.value";
const CUSTOM = "CUSTOM.TOKEN.value";
const A = "300000000000000001", B = "300000000000000002", C = "300000000000000003";

const member = (url) => ({ data: { user: { id: url.split("/").pop(), bot: false }, roles: [] } });
const discordError = (status, code, message = "error") =>
  Object.assign(new Error(message), { response: { status, data: { code, message } } });
const authOf = (call) => call[0].headers.Authorization;
const calls = () => discordRequest.mock.calls.map((c) => ({ url: c[0].url, auth: authOf(c) }));

let counter;
function server(extra = {}) {
  prismaMock.server.findUnique.mockResolvedValue({
    roundRobinEnabled: true,
    roundRobinStaffIds: [A, B, C],
    roundRobinIndex: 0,
    customBotToken: "enc:custom",
    customBotPausedAt: null,
    ...extra,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  TIER = { isPremium: true, hasWhiteLabel: true };
  counter = 0;
  prismaMock.server.update.mockImplementation(async ({ data }) => ({ roundRobinIndex: (counter += data.roundRobinIndex.increment) }));
  prismaMock.server.updateMany.mockResolvedValue({ count: 1 });
  server();
});

describe("3.17.1 — разпределянето по ред на white-label сървър", () => {
  it("активен white-label → справката върви с токена на бота на клиента", async () => {
    discordRequest.mockImplementation(async ({ url }) => member(url));
    expect(await pickNextAssignee(SID, MAIN)).toBe(A);
    expect(calls()).toEqual([{ url: expect.stringMatching(new RegExp(`/guilds/${SID}/members/${A}$`)), auth: `Bot ${CUSTOM}` }]);
  });

  it("ботът на клиента не вижда сървъра (Missing access 50001) → главният бот; токенът на клиента не се пробва повторно", async () => {
    discordRequest.mockImplementation(async ({ url, headers }) => {
      if (headers.Authorization === `Bot ${CUSTOM}`) throw discordError(403, 50001, "Missing Access");
      if (url.endsWith(A)) throw discordError(404, 10007, "Unknown Member"); // A е напуснал
      return member(url);
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await pickNextAssignee(SID, MAIN)).toBe(B);
    expect(calls().map((c) => c.auth)).toEqual([`Bot ${CUSTOM}`, `Bot ${MAIN}`, `Bot ${MAIN}`]);
    warn.mockRestore();
  });

  it("Unknown guild (404 + 10004) също значи „този бот не е там“ → главният бот", async () => {
    discordRequest.mockImplementation(async ({ url, headers }) => {
      if (headers.Authorization === `Bot ${CUSTOM}`) throw discordError(404, 10004, "Unknown Guild");
      return member(url);
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await pickNextAssignee(SID, MAIN)).toBe(A);
    expect(calls().map((c) => c.auth)).toEqual([`Bot ${CUSTOM}`, `Bot ${MAIN}`]);
    warn.mockRestore();
  });

  it("изтекло време с бота на клиента → главният само за този човек; клиентът се пита пак за следващия", async () => {
    discordRequest.mockImplementation(async ({ url, headers }) => {
      if (headers.Authorization === `Bot ${CUSTOM}` && url.endsWith(A)) {
        throw Object.assign(new Error("timeout of 4000ms exceeded"), { code: "ECONNABORTED" });
      }
      if (url.endsWith(A)) throw discordError(404, 10007, "Unknown Member");
      return member(url);
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await pickNextAssignee(SID, MAIN)).toBe(B);
    expect(calls().map((c) => c.auth)).toEqual([`Bot ${CUSTOM}`, `Bot ${MAIN}`, `Bot ${CUSTOM}`]);
    warn.mockRestore();
  });

  it("отменен токен на клиента (401) → главният бот; клиентът не се пита повече за тикета", async () => {
    discordRequest.mockImplementation(async ({ url, headers }) => {
      if (headers.Authorization === `Bot ${CUSTOM}`) throw discordError(401, 0, "401: Unauthorized");
      if (url.endsWith(A)) throw discordError(404, 10007, "Unknown Member");
      return member(url);
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await pickNextAssignee(SID, MAIN)).toBe(B);
    expect(calls().map((c) => c.auth)).toEqual([`Bot ${CUSTOM}`, `Bot ${MAIN}`, `Bot ${MAIN}`]);
    warn.mockRestore();
  });

  it("Unknown member (404 + 10007) с бота на клиента → напуснал, без втора справка с главния", async () => {
    discordRequest.mockImplementation(async ({ url }) => {
      if (url.endsWith(A)) throw discordError(404, 10007, "Unknown Member");
      return member(url);
    });
    expect(await pickNextAssignee(SID, MAIN)).toBe(B);
    expect(calls().map((c) => c.auth)).toEqual([`Bot ${CUSTOM}`, `Bot ${CUSTOM}`]);
  });

  it("спрян white-label бот → само главният бот, без дешифриране", async () => {
    server({ customBotPausedAt: new Date("2026-12-01T00:00:00Z") });
    discordRequest.mockImplementation(async ({ url }) => member(url));
    expect(await pickNextAssignee(SID, MAIN)).toBe(A);
    expect(calls().map((c) => c.auth)).toEqual([`Bot ${MAIN}`]);
    expect(decrypt).not.toHaveBeenCalled();
  });

  it("запазен токен, но без white-label тарифа → само главният бот, без дешифриране", async () => {
    TIER = { isPremium: true, hasWhiteLabel: false };
    discordRequest.mockImplementation(async ({ url }) => member(url));
    expect(await pickNextAssignee(SID, MAIN)).toBe(A);
    expect(calls().map((c) => c.auth)).toEqual([`Bot ${MAIN}`]);
    expect(decrypt).not.toHaveBeenCalled();
  });

  it("обикновен Premium сървър без white-label токен → както преди, главният бот", async () => {
    TIER = { isPremium: true, hasWhiteLabel: false };
    server({ customBotToken: null });
    discordRequest.mockImplementation(async ({ url }) => member(url));
    expect(await pickNextAssignee(SID, MAIN)).toBe(A);
    expect(calls().map((c) => c.auth)).toEqual([`Bot ${MAIN}`]);
  });

  it("повреден токен (дешифрирането пада) → главният бот, без грешка и без токена в лога", async () => {
    server({ customBotToken: "enc:broken" });
    discordRequest.mockImplementation(async ({ url }) => member(url));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await pickNextAssignee(SID, MAIN)).toBe(A);
    expect(calls().map((c) => c.auth)).toEqual([`Bot ${MAIN}`]);
    const logged = [...err.mock.calls, ...warn.mock.calls].flat().map(String).join(" ");
    expect(logged).not.toContain("enc:broken");
    err.mockRestore();
    warn.mockRestore();
  });

  it("и двата бота не виждат сървъра → никой не се назначава; токените не излизат в лога", async () => {
    discordRequest.mockRejectedValue(discordError(403, 50001, "Missing Access"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await pickNextAssignee(SID, MAIN)).toBeNull();
    // Първият човек: клиентът, после главният. Двата токена са „счупени“ за този тикет →
    // следващите хора не правят безсмислени справки.
    expect(calls().map((c) => c.auth)).toEqual([`Bot ${CUSTOM}`, `Bot ${MAIN}`]);
    const logged = [...warn.mock.calls, ...err.mock.calls].flat().map(String).join(" ");
    expect(logged).not.toContain(CUSTOM);
    expect(logged).not.toContain(MAIN);
    warn.mockRestore();
    err.mockRestore();
  });

  // RR3171-1 (Кодаджията, потвърдено от Разбивача): резервната справка взимаше първоначалния
  // таймаут, а не остатъка от бюджета — тръгваше и след 4-те секунди, когато никой не я чака.
  it("RR3171-1: бюджетът свърши на бота на клиента → главният бот НЕ се пита след срока", async () => {
    vi.useFakeTimers();
    try {
      discordRequest.mockImplementation(({ headers, timeout }) => {
        if (headers.Authorization === `Bot ${CUSTOM}`) {
          // като axios: отказ с ECONNABORTED, когато изтече собственият таймаут на заявката
          return new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "ECONNABORTED" })), timeout));
        }
        return Promise.resolve(member(`/members/${A}`));
      });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      let result = "чака";
      pickNextAssignee(SID, MAIN).then((r) => { result = r; });
      await vi.advanceTimersByTimeAsync(4100);
      expect(result).toBeNull();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(calls().map((c) => c.auth)).not.toContain(`Bot ${MAIN}`);
      warn.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("RR3171-1: ботът на клиента пада бързо (5xx) → главният получава само остатъка от бюджета", async () => {
    vi.useFakeTimers();
    try {
      discordRequest.mockImplementation(({ headers }) => {
        if (headers.Authorization === `Bot ${CUSTOM}`) {
          return new Promise((_, reject) => setTimeout(() => reject(discordError(503, 0, "Service Unavailable")), 3000));
        }
        return Promise.resolve(member(`/members/${A}`));
      });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const p = pickNextAssignee(SID, MAIN);
      await vi.advanceTimersByTimeAsync(4100);
      expect(await p).toBe(A);
      const mainCall = discordRequest.mock.calls.find((c) => c[0].headers.Authorization === `Bot ${MAIN}`);
      expect(mainCall[0].timeout).toBeLessThanOrEqual(1000);
      warn.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("без главен токен (BOT_TOKEN липсва) и без white-label → нула справки, null", async () => {
    TIER = { isPremium: true, hasWhiteLabel: false };
    server({ customBotToken: null });
    expect(await pickNextAssignee(SID, undefined)).toBeNull();
    expect(discordRequest).not.toHaveBeenCalled();
  });
});
