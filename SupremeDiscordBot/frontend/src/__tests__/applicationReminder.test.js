// frontend/src/__tests__/applicationReminder.test.js
// Заявка на собственика (15.12.2026): „In the application form, we should have the possibility
// to tag a certain role if a decision hasn't been taken in a certain time, so no application
// gets forgotten or lost if there are too many.“
//
// Договор за таблото (спец А8, docs/APPLICATION_REVIEW_SPEC.md):
//   • полетата „Роли за напомняне“ и „Напомни след (часа)“ са във формата за кандидатура,
//     видими (не в Premium „Разширени“), всяко със „?“;
//   • стигат до API-то като `reminderRoleIds` (масив) и `reminderAfterHours` (1–720 или null);
//   • едното без другото предупреждава на глас (иначе напомнянето тихо не работи);
//   • текстовете са на всичките 8 езика.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { reminderHoursToPayload, reminderIncomplete, REMINDER_MAX_HOURS } from "../components/applicationReminder.js";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const forms = src("../pages/FormsPage.jsx");
const LANGS = ["bg", "en", "de", "es", "fr", "it", "nl", "pl"];
const KEYS = [
  "ui.reminderRoles", "ui.reminderAfterHours", "ui.ph.reminderOff",
  "forms.reminderIncomplete", "help.forms.reminderRoles", "help.forms.reminderAfterHours",
];

describe("А8 — стойността на „Напомни след (часа)“", () => {
  it("празно и невалидно → null (изключено)", () => {
    for (const raw of ["", "   ", null, undefined, "0", "-3", "1.5", "abc"]) {
      expect(reminderHoursToPayload(raw), String(raw)).toBeNull();
    }
  });
  it("цяло число 1–720 минава; над тавана се реже до 720 (като бекенда)", () => {
    expect(reminderHoursToPayload("1")).toBe(1);
    expect(reminderHoursToPayload(" 24 ")).toBe(24);
    expect(reminderHoursToPayload(48)).toBe(48);
    expect(reminderHoursToPayload("5000")).toBe(REMINDER_MAX_HOURS);
    expect(REMINDER_MAX_HOURS).toBe(720);
  });
});

describe("А8 — непълна настройка се казва", () => {
  it("роли без часове и часове без роли → предупреждение", () => {
    expect(reminderIncomplete("111111111111111111", "")).toBe(true);
    expect(reminderIncomplete("", "12")).toBe(true);
  });
  it("и двете или нито едното → тихо", () => {
    expect(reminderIncomplete("111111111111111111,222222222222222222", "12")).toBe(false);
    expect(reminderIncomplete("", "")).toBe(false);
    expect(reminderIncomplete(" , ", "0")).toBe(false);
  });
});

describe("А8 — формата за кандидатура", () => {
  const block = forms.slice(forms.indexOf('t("ui.reminderRoles")') - 400, forms.indexOf('t("forms.reminderIncomplete")') + 200);

  it("полетата са видими при кандидатура, преди Premium „Разширени“", () => {
    expect(forms).toMatch(/form\.isApplication && \(\s*<div className="grid[^"]*">\s*<div[^>]*>\s*<RoleField label=\{t\("ui\.reminderRoles"\)\}/);
    expect(forms.indexOf('t("ui.reminderRoles")')).toBeLessThan(forms.indexOf('t("forms.advanced")'));
  });

  it("всяко поле има „?“", () => {
    expect(block).toMatch(/help="help\.forms\.reminderRoles"/);
    expect(block).toMatch(/<HelpTip k="help\.forms\.reminderAfterHours" \/>/);
  });

  it("ролите предупреждават за роля, която Discord няма да извести", () => {
    expect(block).toMatch(/value=\{form\.reminderRoleIds\}[\s\S]*?requireMentionable/);
  });

  it("часовете са число 1–720", () => {
    expect(block).toMatch(/type="number" min="1" max="720"/);
  });

  it("стигат до API-то: масив роли и часове или null", () => {
    expect(forms).toMatch(/reminderRoleIds:\s+csvToArray\(form\.reminderRoleIds\)/);
    expect(forms).toMatch(/reminderAfterHours: reminderHoursToPayload\(form\.reminderAfterHours\)/);
  });

  it("редакция зарежда записаните стойности", () => {
    expect(forms).toMatch(/reminderRoleIds:\s+\(f\.reminderRoleIds \|\| \[\]\)\.join\(","\)/);
    expect(forms).toMatch(/reminderAfterHours: f\.reminderAfterHours \? String\(f\.reminderAfterHours\) : ""/);
  });
});

describe("А8 — текстовете на 8-те езика", () => {
  it.each(LANGS)("%s има всички ключове, непразни", async (lang) => {
    const dict = (await import(`../i18n/dashboard/${lang}.js`)).default;
    for (const k of KEYS) {
      expect(typeof dict[k], `${lang}: ${k}`).toBe("string");
      expect(dict[k].trim().length, `${lang}: ${k}`).toBeGreaterThan(0);
    }
  });
  it("„?“ казва тавана от 3 напомняния и интервала 1–720 на всеки език", async () => {
    for (const lang of LANGS) {
      const dict = (await import(`../i18n/dashboard/${lang}.js`)).default;
      expect(dict["help.forms.reminderRoles"], lang).toMatch(/3/);
      expect(dict["help.forms.reminderAfterHours"], lang).toMatch(/1\D+720/);
    }
  });
});
