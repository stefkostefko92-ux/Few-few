// backend/src/__tests__/blockedRoles.test.js
// Забранени роли във вратата на формата (docs/BLOCKED_ROLES_SPEC.md, Б1–Б3).
import { describe, it, expect, vi } from "vitest";

vi.mock("../lib/prisma.js", () => ({ prisma: {} }));

const {
  TICKET_SETTING_KEYS, TICKET_SETTING_DEFAULTS, TICKET_SETTINGS_PREMIUM_FIELDS,
  ticketSettingsSchema, normalizeTicketSettings, prepareFormTicketSettings, mergeFormTicketSettings,
} = await import("../lib/ticketSettings.js");

const A = "111111111111111111";
const B = "222222222222222222";

describe("Б1 — схемата приема забранените роли", () => {
  it("ключът съществува, подразбирането е празен списък", () => {
    expect(TICKET_SETTING_KEYS).toContain("blockedRoleIds");
    expect(TICKET_SETTING_DEFAULTS.blockedRoleIds).toEqual([]);
  });
  it("до 50 snowflake-а минават", () => {
    const roles = Array.from({ length: 50 }, (_, i) => String(100000000000000000n + BigInt(i)));
    expect(ticketSettingsSchema.safeParse({ blockedRoleIds: roles }).success).toBe(true);
    expect(ticketSettingsSchema.safeParse({ blockedRoleIds: [A, B] }).success).toBe(true);
  });
  it("роля, която не е snowflake, и над 50 роли се отхвърлят", () => {
    expect(ticketSettingsSchema.safeParse({ blockedRoleIds: ["@everyone"] }).success).toBe(false);
    const roles = Array.from({ length: 51 }, (_, i) => String(100000000000000000n + BigInt(i)));
    expect(ticketSettingsSchema.safeParse({ blockedRoleIds: roles }).success).toBe(false);
  });
});

describe("Б2 — нормализиране", () => {
  it("липсващ ключ (форми отпреди 3.12) → []", () => {
    expect(normalizeTicketSettings({}).blockedRoleIds).toEqual([]);
    expect(normalizeTicketSettings(null).blockedRoleIds).toEqual([]);
  });
  it("чисти невалидните стойности и дублите", () => {
    expect(normalizeTicketSettings({ blockedRoleIds: [A, "x", A, 5, B] }).blockedRoleIds).toEqual([A, B]);
    expect(normalizeTicketSettings({ blockedRoleIds: "A" }).blockedRoleIds).toEqual([]);
  });
});

describe("Б3 — ботът получава забранените роли, независимо от плана", () => {
  it("не е премиум функция", () => {
    expect(TICKET_SETTINGS_PREMIUM_FIELDS).not.toHaveProperty("blockedRoleIds");
  });
  it("free и premium запазват списъка", () => {
    for (const plan of ["FREE", "PREMIUM"]) {
      expect(prepareFormTicketSettings({ blockedRoleIds: [A] }, { plan }).blockedRoleIds).toEqual([A]);
    }
  });
  it("ефективният панел на тикет от форма носи списъка на формата, а не нещо от панела", () => {
    const eff = mergeFormTicketSettings({ id: "p1", blockedRoleIds: [B] }, { id: "f1", ticketSettings: { blockedRoleIds: [A] } });
    expect(eff.blockedRoleIds).toEqual([A]);
    const empty = mergeFormTicketSettings({ id: "p1", blockedRoleIds: [B] }, { id: "f1", ticketSettings: {} });
    expect(empty.blockedRoleIds).toEqual([]);
  });
});
