// bot/src/__tests__/dmUserPurpose.test.js
// 3.18.0, К11.3 (docs/AGENCY_REMOVAL_SPEC.md) — ЛС само с цел, страната на бота. Писани ПРЕДИ кода.
//   Ботът (`POST /internal/dm-user`) приема само целите от backend/src/lib/dmPurposes.js
//   (паритет между пакетите), snowflake /^\d{17,20}$/ и размери на embed-а
//   (title ≤ 256, description ≤ 4096, полета ≤ 25). Иначе → 400 и НЕ се праща ЛС.
//
// Изпълняваме реалния маршрут: index.js се зарежда с подменени express (събира маршрутите) и
// discord.js Client (без gateway). Не четем сорса с регекс.
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

const h = vi.hoisted(() => ({ routes: new Map(), send: null }));

vi.mock("express", () => {
  const reg = (method) => (path, ...handlers) => { h.routes.set(`${method} ${path}`, handlers); };
  const app = { use: vi.fn(), get: reg("GET"), post: reg("POST"), listen: vi.fn() };
  const express = () => app;
  express.json = () => (_req, _res, next) => next();
  return { default: express };
});

vi.mock("discord.js", async (importOriginal) => {
  const real = await importOriginal();
  class FakeClient {
    constructor() {
      this.users = { send: (...a) => h.send(...a) };
      this.guilds = { cache: new Map(), fetch: async () => null };
      this.channels = { fetch: async () => null };
      this.rest = { patch: vi.fn() };
    }
    on() { return this; }
    once() { return this; }
    login() { return Promise.resolve("tok"); }
    isReady() { return false; }
  }
  return { ...real, Client: FakeClient };
});

const PURPOSES = ["PAYMENT_FAILED", "PREMIUM_OFF_DUNNING", "PREMIUM_ENDED", "SCA_REQUIRED", "SLA_BREACH", "SECURITY_ALERT"];
const UID = "123456789012345678"; // 18 цифри
const EMBED = { title: "Заглавие", description: "Текст" };

/** Вика последния манипулатор на маршрута (след requireBotSecret) с тяло и връща { status, body }. */
async function callDm(body) {
  const chain = h.routes.get("POST /internal/dm-user");
  if (!chain) throw new Error("маршрутът POST /internal/dm-user не е регистриран");
  const handler = chain[chain.length - 1];
  const out = { status: 200, body: undefined };
  const res = {
    status(code) { out.status = code; return res; },
    json(b) { out.body = b; return res; },
  };
  await handler({ body, headers: {} }, res);
  return out;
}

beforeAll(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  process.env.BOT_API_PORT = "0";
  await import("../index.js");
}, 60_000);

beforeEach(() => {
  h.send = vi.fn(async () => ({ id: "m1" }));
});

describe("К11.3 — паритет на целите между backend и бота", () => {
  it("backend DM_PURPOSES е замразена карта с точно тези цели", async () => {
    const { DM_PURPOSES } = await import("../../../backend/src/lib/dmPurposes.js");
    expect(Object.isFrozen(DM_PURPOSES)).toBe(true);
    expect(Object.keys(DM_PURPOSES).sort()).toEqual([...PURPOSES].sort());
  });

  it("ботът приема ТОЧНО ключовете на backend DM_PURPOSES — нито повече, нито по-малко", async () => {
    const { DM_PURPOSES } = await import("../../../backend/src/lib/dmPurposes.js");
    const accepted = [];
    for (const purpose of [...Object.keys(DM_PURPOSES), "MARKETING", "NEW_PURPOSE"]) {
      h.send.mockClear();
      const r = await callDm({ userId: UID, embed: EMBED, purpose });
      if (r.status === 200 && r.body?.ok === true) accepted.push(purpose);
    }
    expect(accepted.sort()).toEqual(Object.keys(DM_PURPOSES).sort());
  });
});

describe("К11.3 — цел", () => {
  it.each(PURPOSES)("цел %s → 200 и ЛС с allowedMentions { parse: [] }", async (purpose) => {
    const r = await callDm({ userId: UID, embed: EMBED, purpose });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true });
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.send).toHaveBeenCalledWith(UID, expect.objectContaining({ embeds: [EMBED], allowedMentions: { parse: [] } }));
  });

  it("без цел → 400 и без ЛС", async () => {
    const r = await callDm({ userId: UID, embed: EMBED });
    expect(r.status).toBe(400);
    expect(h.send).not.toHaveBeenCalled();
  });

  it("непозната цел (в т.ч. маркетингова) → 400 и без ЛС", async () => {
    for (const purpose of ["MARKETING", "payment_failed", " PAYMENT_FAILED", "PAYMENT_FAILED ", ""]) {
      const r = await callDm({ userId: UID, embed: EMBED, purpose });
      expect(r.status, JSON.stringify(purpose)).toBe(400);
    }
    expect(h.send).not.toHaveBeenCalled();
  });

  it("цел, която не е низ, и ключове от прототипа → 400 (картата не е `in`-проверка)", async () => {
    for (const purpose of [null, 0, true, ["PAYMENT_FAILED"], { toString: () => "PAYMENT_FAILED" }, "constructor", "toString", "__proto__", "hasOwnProperty"]) {
      const r = await callDm({ userId: UID, embed: EMBED, purpose });
      expect(r.status, JSON.stringify(purpose)).toBe(400);
    }
    expect(h.send).not.toHaveBeenCalled();
  });
});

describe("К11.3 — snowflake /^\\d{17,20}$/", () => {
  it("границите 17 и 20 цифри минават", async () => {
    for (const userId of ["1".repeat(17), "1".repeat(20)]) {
      const r = await callDm({ userId, embed: EMBED, purpose: "SECURITY_ALERT" });
      expect(r.status, userId).toBe(200);
    }
  });

  it("16 и 21 цифри, букви, интервал и нечислови типове → 400 и без ЛС", async () => {
    h.send.mockClear();
    const bad = ["1".repeat(16), "1".repeat(21), "abc", "12345678901234567a", " 123456789012345678", "123456789012345678\n", "12345678901234567.0", 123456789012345678, null, undefined, ["123456789012345678"]];
    for (const userId of bad) {
      const r = await callDm({ userId, embed: EMBED, purpose: "SECURITY_ALERT" });
      expect(r.status, JSON.stringify(userId)).toBe(400);
    }
    expect(h.send).not.toHaveBeenCalled();
  });
});

describe("К11.3 — размери на embed-а", () => {
  const send = (embed) => callDm({ userId: UID, embed, purpose: "SLA_BREACH" });

  it("title: 256 минава, 257 → 400", async () => {
    expect((await send({ title: "а".repeat(256) })).status).toBe(200);
    h.send.mockClear();
    expect((await send({ title: "а".repeat(257) })).status).toBe(400);
    expect(h.send).not.toHaveBeenCalled();
  });

  it("description: 4096 минава, 4097 → 400", async () => {
    expect((await send({ description: "а".repeat(4096) })).status).toBe(200);
    h.send.mockClear();
    expect((await send({ description: "а".repeat(4097) })).status).toBe(400);
    expect(h.send).not.toHaveBeenCalled();
  });

  it("полета: 25 минават, 26 → 400", async () => {
    const fields = (n) => Array.from({ length: n }, (_, i) => ({ name: `n${i}`, value: "v" }));
    expect((await send({ title: "t", fields: fields(25) })).status).toBe(200);
    h.send.mockClear();
    expect((await send({ title: "t", fields: fields(26) })).status).toBe(400);
    expect(h.send).not.toHaveBeenCalled();
  });

  it("embed, който не е обект (липсва, низ, масив), → 400 и без ЛС", async () => {
    for (const embed of [undefined, null, "текст", 5, [EMBED]]) {
      const r = await callDm({ userId: UID, embed, purpose: "SLA_BREACH" });
      expect(r.status, JSON.stringify(embed)).toBe(400);
    }
    expect(h.send).not.toHaveBeenCalled();
  });
});

describe("К11.3 — недостижим получател остава честен отговор", () => {
  it("затворено ЛС при валидна цел → 200 { ok:false, reason:'dm_unreachable' } (не 400)", async () => {
    h.send = vi.fn(async () => { throw Object.assign(new Error("Cannot send messages to this user"), { code: 50007 }); });
    const r = await callDm({ userId: UID, embed: EMBED, purpose: "PAYMENT_FAILED" });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: false, reason: "dm_unreachable" });
  });
});
