// bot/src/__tests__/stickyRepost.test.js
// Одит за готовност (14.12.2026): всяко съобщение в канал със sticky правеше fetch + delete +
// send + PATCH без заключване. В натоварен канал това е опашка срещу лимита на Discord, а две
// едновременни съобщения четяха един и същ currentMessageId и оставяха дубликат.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { scheduleStickyRepost, STICKY_DEBOUNCE_MS, _resetStickyRepost } from "../utils/stickyRepost.js";

beforeEach(() => { vi.useFakeTimers(); _resetStickyRepost(); });
afterEach(() => { vi.useRealTimers(); });

describe("sticky: debounce + заключване по канал", () => {
  it("рояк съобщения → едно преизпращане, след като каналът утихне", async () => {
    const run = vi.fn().mockResolvedValue();
    for (let i = 0; i < 10; i++) { scheduleStickyRepost("c1", run); await vi.advanceTimersByTimeAsync(300); }
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(STICKY_DEBOUNCE_MS);
    expect(run).toHaveBeenCalledTimes(1);
  });
  it("съобщение по време на преизпращане → точно още едно след него, никога две едновременно", async () => {
    let release; let active = 0; let maxActive = 0;
    const run = vi.fn(async () => { active++; maxActive = Math.max(maxActive, active); await new Promise((r) => { release = r; }); active--; });
    scheduleStickyRepost("c1", run);
    await vi.advanceTimersByTimeAsync(STICKY_DEBOUNCE_MS);
    expect(run).toHaveBeenCalledTimes(1);
    scheduleStickyRepost("c1", run); scheduleStickyRepost("c1", run);
    release(); await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(STICKY_DEBOUNCE_MS);
    expect(run).toHaveBeenCalledTimes(2);
    release(); await vi.advanceTimersByTimeAsync(0);
    expect(maxActive).toBe(1);
  });
  it("различни канали не се блокират взаимно", async () => {
    const a = vi.fn().mockResolvedValue(); const b = vi.fn().mockResolvedValue();
    scheduleStickyRepost("c1", a); scheduleStickyRepost("c2", b);
    await vi.advanceTimersByTimeAsync(STICKY_DEBOUNCE_MS);
    expect(a).toHaveBeenCalledTimes(1); expect(b).toHaveBeenCalledTimes(1);
  });
  it("грешка при преизпращане не заключва канала завинаги", async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error("50013")).mockResolvedValue();
    scheduleStickyRepost("c1", run);
    await vi.advanceTimersByTimeAsync(STICKY_DEBOUNCE_MS);
    scheduleStickyRepost("c1", run);
    await vi.advanceTimersByTimeAsync(STICKY_DEBOUNCE_MS);
    expect(run).toHaveBeenCalledTimes(2);
  });
  it("messageCreate минава през scheduleStickyRepost", () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "events", "messageCreate.js"), "utf8");
    expect(src).toMatch(/scheduleStickyRepost\(/);
  });
});
