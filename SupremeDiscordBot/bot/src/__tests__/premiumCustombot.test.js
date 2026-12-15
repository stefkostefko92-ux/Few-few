// bot/src/__tests__/premiumCustombot.test.js
// В6 — /premium custombot: на white-label клиент брандирането се прилага веднага
// (applyBranding с аватар); на главния бот текстът казва истината кога ще се приложи.
import { describe, it, expect, vi, beforeEach } from "vitest";

process.env.API_SECRET = "test-secret";
const patch = vi.fn();
vi.mock("axios", () => ({
  default: { create: () => ({ get: vi.fn(), post: vi.fn(), patch: (...a) => patch(...a), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}));
const applyBranding = vi.fn(async () => {});
vi.mock("../services/clientManager.js", () => ({ applyBranding: (...a) => applyBranding(...a) }));

const premium = (await import("../commands/premium.js")).default;

function ia({ whiteLabel, name = null, avatar = null }) {
  const client = { isWhiteLabel: whiteLabel };
  return {
    client, guildId: "g1", id: "i1",
    member: { permissions: { has: () => true } },
    options: { getSubcommand: () => "custombot", getString: (n) => ({ name, avatar })[n] },
    deferReply: vi.fn(async () => {}), editReply: vi.fn(async () => {}),
  };
}

beforeEach(() => { vi.clearAllMocks(); patch.mockResolvedValue({ data: {} }); });

describe("В6 — /premium custombot", () => {
  it("white-label клиент + аватар → applyBranding с withAvatar:true на ТОЗИ клиент", async () => {
    const i = ia({ whiteLabel: true, avatar: "https://x.test/a.png" });
    await premium.execute(i);
    expect(patch).toHaveBeenCalledTimes(1);
    expect(applyBranding).toHaveBeenCalledWith(i.client, "g1", { withAvatar: true });
    expect(i.editReply.mock.calls[0][0]).not.toMatch(/next bot restart/i);
  });
  it("white-label клиент само с име → withAvatar:false", async () => {
    await premium.execute(ia({ whiteLabel: true, name: "Zed" }));
    expect(applyBranding).toHaveBeenCalledWith(expect.anything(), "g1", { withAvatar: false });
  });
  it("главният бот → без applyBranding, текстът не обещава „веднага“", async () => {
    const i = ia({ whiteLabel: false, avatar: "https://x.test/a.png" });
    await premium.execute(i);
    expect(applyBranding).not.toHaveBeenCalled();
    const msg = i.editReply.mock.calls[0][0];
    expect(msg).toMatch(/saved/i);
    expect(msg).toMatch(/white-label bot/i);
  });
  it("провал на запис → applyBranding не се вика", async () => {
    patch.mockRejectedValue({ response: { status: 403, data: { error: "no" } } });
    await premium.execute(ia({ whiteLabel: true, avatar: "https://x.test/a.png" }));
    expect(applyBranding).not.toHaveBeenCalled();
  });
});
