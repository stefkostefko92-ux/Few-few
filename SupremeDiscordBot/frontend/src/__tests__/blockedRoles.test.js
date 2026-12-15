// frontend/src/__tests__/blockedRoles.test.js
// Забранени роли във вратата на формата (docs/BLOCKED_ROLES_SPEC.md, Т1–Т3).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { TICKET_UI_DEFAULTS, settingsToUi, uiToSettings, TICKET_SETTING_KEYS, gateRoleOverlap } from "../components/ticketSettings.js";

const fields = readFileSync(new URL("../components/TicketSettingsFields.jsx", import.meta.url), "utf8");
const LANGS = ["bg", "en", "de", "es", "fr", "it", "nl", "pl"];
const A = "111111111111111111";
const B = "222222222222222222";

describe("Т1 — полето и записът", () => {
  it("ключът е в списъка, празен по подразбиране", () => {
    expect(TICKET_SETTING_KEYS).toContain("blockedRoleIds");
    expect(TICKET_UI_DEFAULTS.blockedRoleIds).toBe("");
  });
  it("записът праща масив, зареждането показва CSV", () => {
    expect(uiToSettings({ ...TICKET_UI_DEFAULTS, blockedRoleIds: `${A},${B}` }).blockedRoleIds).toEqual([A, B]);
    expect(uiToSettings(TICKET_UI_DEFAULTS).blockedRoleIds).toEqual([]);
    expect(settingsToUi({ blockedRoleIds: [A, B] }).blockedRoleIds).toBe(`${A},${B}`);
    expect(settingsToUi({}).blockedRoleIds).toBe("");
  });
  it("вратата (тикет и кандидатура) има поле за забранените роли с „?“", () => {
    const gate = fields.slice(fields.indexOf("function VerifyGateSection"), fields.indexOf("@param {object}   props"));
    expect(gate).toMatch(/<RoleField[^>]*label=\{t\("ui\.blockedRolesAny"\)\}[^>]*help="help\.ticket\.blockedRoles"[^>]*value=\{value\.blockedRoleIds\}/);
    expect(gate).toContain("set({ blockedRoleIds: v })");
  });
});

describe("Т2 — една роля и задължителна, и забранена", () => {
  it("gateRoleOverlap намира общите роли", () => {
    expect(gateRoleOverlap({ requireVerifiedRoleIds: `${A},${B}`, blockedRoleIds: B })).toEqual([B]);
    expect(gateRoleOverlap({ requireVerifiedRoleIds: A, blockedRoleIds: B })).toEqual([]);
    expect(gateRoleOverlap({})).toEqual([]);
  });
  it("вратата показва предупреждението", () => {
    expect(fields).toContain("gateRoleOverlap(value)");
    expect(fields).toContain('t("panels.gate.overlap")');
  });
});

describe("Т3 — текстовете на 8-те езика", () => {
  const KEYS = ["ui.blockedRolesAny", "help.ticket.blockedRoles", "panels.gate.overlap"];
  for (const lang of LANGS) {
    it(lang, async () => {
      const dict = (await import(`../i18n/dashboard/${lang}.js`)).default;
      for (const k of KEYS) {
        expect(dict[k], `${lang}:${k}`).toBeTruthy();
        if (lang !== "bg") expect(dict[k], `${lang}:${k} без кирилица`).not.toMatch(/[Ѐ-ӿ]/);
      }
      expect(dict["help.ticket.blockedRoles"].length).toBeGreaterThanOrEqual(25);
    });
  }
});
