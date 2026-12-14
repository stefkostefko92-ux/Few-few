// bot/src/__tests__/formLockBoot.test.js
// Одит за готовност (14.12.2026): ключалката на DM формата (lock:<userId>, TTL 15 мин) живее
// в Redis, а колекторите — в паметта. Рестарт по средата на формата → „вече е активна“ и
// отговорите не отиват никъде до изтичането. Ключалка от ДРУГ процес вече е мъртва.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { BOOT_ID, isStaleFormLock } from "../utils/formSession.js";

describe("ключалката на DM формата преживява рестарт само ако е от същия процес", () => {
  it("ключалка от текущия процес е жива", () => {
    expect(isStaleFormLock({ formId: "f1", boot: BOOT_ID })).toBe(false);
  });
  it("ключалка от предишен процес (или без boot — стар формат) е мъртва", () => {
    expect(isStaleFormLock({ formId: "f1", boot: "previous-process" })).toBe(true);
    expect(isStaleFormLock({ formId: "f1" })).toBe(true);
  });
  it("липсваща ключалка не е „мъртва“ — просто няма такава", () => {
    expect(isStaleFormLock(null)).toBe(false);
  });
  it("стартът записва boot в ключалката и в сесията и чисти мъртвите", () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "utils", "formSession.js"), "utf8");
    expect(src).toMatch(/sessionStore\.set\(userLockKey, \{ formId: form\.id, boot: BOOT_ID \}\)/);
    expect(src).toMatch(/isStaleFormLock\(/);
  });
});
