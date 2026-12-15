// backend/src/__tests__/panelPing.test.js
// Кого тагва ботът при нов тикет — валидацията в API-то (15.12.2026).
//
// Договор: pingMode ∈ SUPPORT | CUSTOM | NONE (по желание — старите payload-и
// без полето минават); pingRoleIds — до 25 Discord snowflake-а. Всичко друго
// е 400, преди да стигне до базата. Полетата НЕ са Premium.
import { describe, it, expect, vi } from "vitest";

vi.mock("../lib/prisma.js", () => ({ prisma: {} }));

const { createPanelSchema, PANEL_PREMIUM_FIELDS } = await import("../routes/panels.js");

const base = { name: "Support", title: "Support", buttons: [{ label: "Open" }] };
const A = "111111111111111111";
const B = "222222222222222222";

describe("pingMode / pingRoleIds в схемата на панела", () => {
  it("стар payload без новите полета минава", () => {
    const r = createPanelSchema.safeParse(base);
    expect(r.success).toBe(true);
    expect(r.data.pingMode).toBeUndefined();
  });

  it("приема трите режима", () => {
    for (const pingMode of ["SUPPORT", "CUSTOM", "NONE"]) {
      expect(createPanelSchema.safeParse({ ...base, pingMode }).success).toBe(true);
    }
  });

  it("отхвърля непознат режим", () => {
    expect(createPanelSchema.safeParse({ ...base, pingMode: "EVERYONE" }).success).toBe(false);
    expect(createPanelSchema.partial().safeParse({ pingMode: "custom" }).success).toBe(false);
  });

  it("приема роли като snowflake-и", () => {
    const r = createPanelSchema.partial().safeParse({ pingMode: "CUSTOM", pingRoleIds: [A, B] });
    expect(r.success).toBe(true);
    expect(r.data.pingRoleIds).toEqual([A, B]);
  });

  it("отхвърля невалидни id-та (вкл. маркиран таг и @everyone като текст)", () => {
    for (const bad of ["abc", "<@&111111111111111111>", "@everyone", "", "123"]) {
      expect(createPanelSchema.partial().safeParse({ pingRoleIds: [bad] }).success, bad).toBe(false);
    }
  });

  it("най-много 25 роли", () => {
    const max = Array.from({ length: 25 }, (_, i) => String(100000000000000000n + BigInt(i)));
    expect(createPanelSchema.partial().safeParse({ pingRoleIds: max }).success).toBe(true);
    expect(createPanelSchema.partial().safeParse({ pingRoleIds: [...max, A] }).success).toBe(false);
  });

  it("не са Premium полета", () => {
    expect(Object.keys(PANEL_PREMIUM_FIELDS)).not.toContain("pingMode");
    expect(Object.keys(PANEL_PREMIUM_FIELDS)).not.toContain("pingRoleIds");
  });
});
