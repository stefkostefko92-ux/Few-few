// bot/src/__tests__/closedByName.test.js
// 3.18.4 (З3) — ботът казва на бекенда И името на затварящия, за да го покаже HTML транскриптът
// („Closed by“). Без името бекендът знае само Discord ID-то на човек, който може никога да не е
// влизал в таблото — тогава транскриптът би показал число вместо име.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

process.env.API_SECRET = "test-secret";
const post = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: vi.fn(), post: (...a) => post(...a), patch: vi.fn(), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));

const { closeTicket } = await import("../utils/ticketLifecycle.js");

const GUILD = "111111111111111111";
const client = { guilds: { cache: new Map(), fetch: vi.fn(async () => null) } };

beforeEach(() => {
  vi.clearAllMocks();
  post.mockResolvedValue({ data: { id: "t1", channelId: "ch1" } });
});

describe("closeTicket подава closedByName", () => {
  it("с име → в тялото на POST /bot/ticket/:id/close", async () => {
    await closeTicket(client, { ticketId: "t1", guildId: GUILD, closedById: "333333333333333333", closedByName: "mod_ivan" });
    expect(post.mock.calls[0][0]).toBe("/bot/ticket/t1/close");
    expect(post.mock.calls[0][1]).toMatchObject({ closedById: "333333333333333333", closedByName: "mod_ivan" });
  });

  it("автоматично затваряне → closedByName null", async () => {
    await closeTicket(client, { ticketId: "t1", guildId: GUILD, source: "inactivity", inactiveBeforeMs: 5 });
    expect(post.mock.calls[0][1].closedByName).toBeNull();
  });
});

describe("ръчното затваряне (бутон и /ticket close) подава името на човека", () => {
  it("interactionCreate: closedByName: interaction.user.username до closedById", () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "events", "interactionCreate.js"), "utf8");
    expect(src).toMatch(/closedById: interaction\.user\.id,\s*closedByName: interaction\.user\.username,/);
  });
});
