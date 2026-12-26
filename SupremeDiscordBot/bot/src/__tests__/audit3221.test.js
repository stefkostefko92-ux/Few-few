// bot/src/__tests__/audit3221.test.js
// 3.22.1 — находките от проверката на 25.12.2026 в бота.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn(), patch: vi.fn() }));
vi.mock("../utils/api.js", async (orig) => ({ ...(await orig()), default: http, getServer: async () => ({ language: "en" }) }));

const { answerLimits } = await import("../utils/answerLimits.js");
const privacy = (await import("../commands/privacy.js")).default;
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

beforeEach(() => { vi.clearAllMocks(); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

describe("границите за дължина на отговора винаги могат да се изпълнят", () => {
  it.each([
    ["само минимум над подразбирания максимум", { minLength: 500 }, { min: 500, max: 500 }],
    ["минимум над максимума (заварен запис)", { minLength: 100, maxLength: 50 }, { min: 100, max: 100 }],
    ["отрицателен минимум", { minLength: -5 }, { min: 0, max: 400 }],
    ["над границата на Discord", { minLength: 9000, maxLength: 9000 }, { min: 4000, max: 4000 }],
    ["обикновен въпрос", { minLength: 2, maxLength: 80 }, { min: 2, max: 80 }],
    ["без граници", {}, { min: 0, max: 400 }],
  ])("%s", (_n, q, want) => { expect(answerLimits(q, 400)).toEqual(want); });
  it("прозорецът и ЛС ползват едно и също определение", () => {
    expect(read("../events/interactionCreate.js")).toMatch(/answerLimits\(q, /);
    expect(read("../utils/formSession.js")).toMatch(/answerLimits\(question\)/);
    for (const f of ["../events/interactionCreate.js", "../utils/formSession.js"]) expect(read(f), f).not.toMatch(/\.(min|max)Length\b/);
  });
});

describe("/privacy delete казва, когато роля не е свалена", () => {
  const run = async (counts, id) => {
    let ids;
    const user = { id };
    const reply = { awaitMessageComponent: async () => ({ user, customId: ids[0], deferUpdate: async () => {}, update: async () => {} }) };
    const i = {
      id: `i${id}`, guildId: "111111111111111111", user, options: { getSubcommand: () => "delete" }, deferReply: async () => {},
      editReply: vi.fn(async (p) => { ids ||= p.components[0].toJSON().components.map((c) => c.custom_id); return reply; }),
    };
    http.post.mockResolvedValue({ data: { counts, scope: "identity" } });
    await privacy.execute(i);
    return i.editReply.mock.calls.at(-1)[0].content;
  };
  it("провалите от /tr и от магазина се събират и човекът знае кого да пита", async () => {
    const text = await run({ tempRoleRevokeFailed: 2, roleRevokeFailed: 1 }, "222222222222222231");
    expect(text).toMatch(/3 temporary roles? could not be removed/);
    expect(text).toMatch(/server's staff/);
    expect(text.length).toBeLessThanOrEqual(2000);
  });
  it("без провали няма предупреждение", async () => {
    expect(await run({ tempRoles: 2, tempRoleRevoked: 2, tempRoleRevokeFailed: 0 }, "222222222222222232")).not.toMatch(/could not be removed/);
  });
});

describe("изтекла роля от магазина минава през същото махане като временната", () => {
  it("маршрутът връща причината, а старото „нямам право = готово“ го няма", () => {
    const route = read("../index.js").match(/app\.post\("\/internal\/game-role-revoke"[\s\S]*?\n\}\);/)[0];
    expect(route).toMatch(/expireTempRole\(/);
    expect(read("../utils/game.js")).not.toMatch(/revokeShopRole|PERMANENT_ROLE_ERRORS/);
  });
});
