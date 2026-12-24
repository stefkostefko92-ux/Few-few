// bot/src/__tests__/panelUpdateStale.test.js
// Одит 15.12.2026 (№1): таблото казваше „Запазено“, а панелът в Discord липсваше.
// `handlePanelUpdate` връща false, когато каналът или съобщението са изтрити, но
// `/internal/panel-update` пренебрегваше резултата и винаги отговаряше `{ok:true}`.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "index.js"), "utf-8");
const start = src.indexOf('app.post("/internal/panel-update"');
const route = src.slice(start, src.indexOf("app.", start + 10));

describe("/internal/panel-update казва, когато съобщението липсва", () => {
  it("чете резултата на handlePanelUpdate", () => {
    expect(start).toBeGreaterThan(0);
    expect(route).toMatch(/const updated = await handlePanelUpdate\(/);
  });
  it("при false връща stale, не ok", () => {
    expect(route).toMatch(/stale:\s*true/);
    expect(route).not.toMatch(/await handlePanelUpdate\([^)]*\);\s*res\.json\(\{ ok: true \}\)/);
  });
});

// Ревю (Кодаджията, 15.12.2026): „stale“ само когато Discord КАЖЕ, че ги няма.
// Загубен достъп (50001), липсващо право (50013), 429 или 5xx не са „изтрито“ —
// иначе таблото казва „публикувай пак“ и в Discord остават ДВА живи панела.
describe("handlePanelUpdate различава изтрито от недостъпно", async () => {
  const { vi } = await import("vitest");
  vi.doMock("../utils/api.js", () => ({
    getPanel: vi.fn(async () => ({ id: "p1", channelId: "555555555555555555", messageId: "666666666666666666", buttons: [] })),
    markPanelSpawned: vi.fn(),
  }));
  const { handlePanelUpdate } = await import("../internal/panelHandler.js");
  const err = (code) => Object.assign(new Error(`discord ${code}`), { code });
  const client = ({ channelErr, messageErr } = {}) => ({
    guilds: { cache: new Map([["1", { channels: {
      cache: new Map(),
      fetch: vi.fn(async () => {
        if (channelErr) throw err(channelErr);
        return { messages: { fetch: vi.fn(async () => { if (messageErr) throw err(messageErr); return { edit: vi.fn() }; }) } };
      }),
    } }]]) },
  });

  it("10008 Unknown Message → false (stale)", async () => {
    expect(await handlePanelUpdate(client({ messageErr: 10008 }), { panelId: "p1", serverId: "1" })).toBe(false);
  });
  it("10003 Unknown Channel → false (stale)", async () => {
    expect(await handlePanelUpdate(client({ channelErr: 10003 }), { panelId: "p1", serverId: "1" })).toBe(false);
  });
  it("50001 Missing Access при съобщението → грешка, не stale", async () => {
    await expect(handlePanelUpdate(client({ messageErr: 50001 }), { panelId: "p1", serverId: "1" })).rejects.toThrow(/50001/);
  });
  it("50001 при канала → грешка, не stale", async () => {
    await expect(handlePanelUpdate(client({ channelErr: 50001 }), { panelId: "p1", serverId: "1" })).rejects.toThrow(/50001/);
  });
});
