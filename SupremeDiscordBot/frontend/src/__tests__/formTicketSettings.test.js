// frontend/src/__tests__/formTicketSettings.test.js
// Настройките на тикета живеят във ФОРМАТА (docs/FORM_TICKET_SETTINGS_SPEC.md, К16–К18).
// Заявка на собственика (15.12.2026): „тези неща трябва да са във всяка една forms, не в
// панелите, защото различна форма може да трябва да тагва различни роли.“
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { TICKET_UI_DEFAULTS, settingsToUi, uiToSettings, TICKET_SETTING_KEYS } from "../components/ticketSettings.js";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const panels = src("../pages/PanelsPage.jsx");
const forms = src("../pages/FormsPage.jsx");
const fields = src("../components/TicketSettingsFields.jsx");
const LANGS = ["bg", "en", "de", "es", "fr", "it", "nl", "pl"];

const A = "111111111111111111";
const B = "222222222222222222";

describe("К17 — какво отива към API-то от формата", () => {
  it("42 ключа — същите като в бекенда (3.25.0: + 4 категории по приоритет)", () => {
    expect(TICKET_SETTING_KEYS).toHaveLength(42);
  });

  it("нова форма: подразбиранията на панела (SUPPORT, двустъпково затваряне, шаблон)", () => {
    expect(settingsToUi(undefined)).toEqual(TICKET_UI_DEFAULTS);
    expect(TICKET_UI_DEFAULTS).toMatchObject({ pingMode: "SUPPORT", closeAskEnabled: true, namingTemplate: "ticket-{username}", maxOpenPerUser: 1, counterPadding: 4, defaultPriority: "NORMAL" });
  });

  it("празните полета стават null, ролите — масиви, числата — числа", () => {
    const out = uiToSettings({ ...TICKET_UI_DEFAULTS, supportRoleIds: `${A},${B}`, welcomeMessage: "", categoryOpenId: "", inactivityCloseHours: "", maxOpenPerUserPanel: "2", counterPadding: "6" });
    expect(out).toMatchObject({ supportRoleIds: [A, B], welcomeMessage: null, categoryOpenId: null, inactivityCloseHours: null, maxOpenPerUserPanel: 2, counterPadding: 6 });
    expect(Object.keys(out).sort()).toEqual([...TICKET_SETTING_KEYS].sort());
  });

  it("скритото поле за таг (режим ≠ CUSTOM) не чупи записа: само snowflake-и", () => {
    expect(uiToSettings({ ...TICKET_UI_DEFAULTS, pingRoleIds: `${A},abc,` }).pingRoleIds).toEqual([A]);
  });

  it("запис → четене → запис е без загуби", () => {
    const saved = uiToSettings({ ...TICKET_UI_DEFAULTS, supportRoleIds: A, pingMode: "CUSTOM", pingRoleIds: B, slaFirstResponseMinutes: "30", dmOnOpen: true, dmOnOpenMessage: "Здрасти" });
    expect(uiToSettings(settingsToUi(saved))).toEqual(saved);
  });

  it("FormsPage праща ticketSettings и ги чете от записа", () => {
    expect(forms).toMatch(/ticketSettings:\s*uiToSettings\(form\.ticketSettings\)/);
    expect(forms).toMatch(/ticketSettings:\s*settingsToUi\(f\.ticketSettings\)/);
  });

  it("тикет-формата показва всички секции; кандидатурата — само вратата за верификация", () => {
    expect(forms).toMatch(/<TicketSettingsFields[\s\S]*?only=\{form\.isApplication \? "gate" : undefined\}/);
  });

  it("двата канала за транскрипт не стоят един до друг: горният е само за кандидатури", () => {
    const at = forms.indexOf('t("forms.transcriptChannel")');
    expect(forms.slice(forms.lastIndexOf("{form.isApplication && (", at), at)).toMatch(/form\.isApplication && \(/);
  });
});

describe("К16 — редакторът на панела вече няма тези секции", () => {
  it("няма секции за екип, канали, приветствие, затваряне, ЛС, автоматизация, врата", () => {
    for (const k of ["panels.sec.team", "panels.sec.channels", "panels.sec.welcome", "panels.sec.close", "panels.sec.dm", "nav.automation", "panels.sec.verifyGate", "panels.namingTemplate", "ui.defaultPriority"]) {
      expect(panels, k).not.toContain(`t("${k}")`);
    }
    expect(panels).not.toContain("<TeamPingSection");
  });

  it("записът на панела не праща ключовете на тикета (запазените стойности остават)", () => {
    const submit = panels.slice(panels.indexOf("const handleSubmit"), panels.indexOf("const addButton"));
    for (const k of TICKET_SETTING_KEYS) expect(submit, k).not.toMatch(new RegExp(`\\b${k}\\b`));
    expect(submit).not.toMatch(/\.\.\.form\b/);
  });

  it("до бутоните има бележка къде са отишли настройките", () => {
    expect(panels).toContain('t("panels.ticketSettingsMoved")');
  });
});

describe("споделеният компонент носи секциите", () => {
  it("всички секции са там", () => {
    for (const k of ["panels.sec.team", "panels.sec.channels", "panels.sec.welcome", "panels.sec.close", "panels.sec.dm", "nav.automation", "panels.sec.verifyGate"]) {
      expect(fields, k).toContain(`t("${k}")`);
    }
  });
  it("лимитът „на тази форма“ има собствен текст", () => {
    expect(fields).toContain('t("forms.ticket.maxPerForm")');
  });
});

describe("К18 — новите текстове на 8-те езика", () => {
  // 3.11.0: forms.ticket.hint и maxPerFormHint се преместиха в „?“ (help.ticket.settings/maxPerForm).
  const KEYS = ["forms.ticket.title", "help.ticket.settings", "forms.ticket.gateOnlyHint", "forms.ticket.maxPerForm", "help.ticket.maxPerForm", "panels.ticketSettingsMoved"];
  for (const lang of LANGS) {
    it(lang, async () => {
      const dict = (await import(`../i18n/dashboard/${lang}.js`)).default;
      for (const k of KEYS) expect(dict[k], `${lang}:${k}`).toBeTruthy();
    });
  }
});
