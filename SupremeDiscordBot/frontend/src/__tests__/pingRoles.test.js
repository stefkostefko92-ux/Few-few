// frontend/src/__tests__/pingRoles.test.js
// Заявка на собственика (15.12.2026): „Искам да мога да избирам коя роля да се
// тагва при отваряне на тикет и на апликация.“
//
// Договор за таблото:
//   • панелът има отворена секция „Екип и тагване“ с режим SUPPORT/CUSTOM/NONE,
//     ролите за поддръжка и наблюдателите живеят там (не в „Приветствие“);
//   • режимът и ролите стигат до API-то (`pingMode`, `pingRoleIds` като масив);
//   • тагът при апликация е видим до канала за преглед, не в Premium „Разширени“;
//   • и на двете места изборът предупреждава за роля, която Discord няма да извести.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import bg from "../i18n/dashboard/bg.js";
import en from "../i18n/dashboard/en.js";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const panels = src("../pages/PanelsPage.jsx");
const forms = src("../pages/FormsPage.jsx");
const picker = src("../components/DiscordPicker.jsx");

describe("панел — кого тагва ботът при нов тикет", () => {
  it("секцията „Екип и тагване“ е отворена и е преди каналите", () => {
    expect(panels).toMatch(/<details open[^>]*>\s*<summary[^>]*>\{t\("panels\.sec\.team"\)\}/);
    expect(panels.indexOf("<TeamPingSection")).toBeLessThan(panels.indexOf('t("panels.sec.channels")'));
  });

  it("трите режима и избор на роли при CUSTOM", () => {
    expect(panels).toMatch(/PING_MODES = \["SUPPORT", "CUSTOM", "NONE"\]/);
    expect(panels).toMatch(/mode === "CUSTOM" && \(/);
    expect(panels).toMatch(/value=\{form\.pingRoleIds\}/);
  });

  it("ролите за поддръжка и наблюдателите не са останали в „Приветствие“", () => {
    expect(panels.match(/value=\{form\.supportRoleIds\}/g)).toHaveLength(1);
    expect(panels.match(/value=\{form\.observerRoleIds\}/g)).toHaveLength(1);
    const welcome = panels.slice(panels.indexOf('t("panels.sec.welcome")'), panels.indexOf('t("panels.sec.close")'));
    expect(welcome).not.toMatch(/supportRoleIds|observerRoleIds/);
  });

  it("режимът и ролите стигат до API-то, заварен панел е SUPPORT", () => {
    expect(panels).toMatch(/pingMode: panel\.pingMode \|\| "SUPPORT"/);
    expect(panels).toMatch(/pingRoleIds:\s+csvToArray\(form\.pingRoleIds\)/);
  });

  it("предупреждава, когато никой няма да бъде известен или тагнатите не виждат тикета", () => {
    for (const k of ["panels.ping.noSupport", "panels.ping.customEmpty"]) {
      expect(panels).toContain(`t("${k}")`);
    }
    expect(panels).toContain('t(thread ? "panels.ping.outsideThread" : "panels.ping.outside")');
  });

  it("в режим „нишка“ наблюдателите не броят като достъп (не се добавят в нишката)", () => {
    expect(panels).toMatch(/const thread = form\.buttonStyle === "THREAD"/);
    expect(panels).toMatch(/\(thread \|\| !observers\.includes\(id\)\)/);
  });
});

describe("апликация — тагът е видим", () => {
  it("pingRoleIds е извън „Разширени“ (Premium) и предупреждава за безшумни роли", () => {
    const advanced = forms.slice(forms.indexOf('t("forms.advanced")'));
    expect(advanced).not.toMatch(/form\.pingRoleIds/);
    const at = forms.indexOf("value={form.pingRoleIds}");
    expect(at).toBeGreaterThan(0);
    expect(forms.slice(at, forms.indexOf("/>", at))).toMatch(/requireMentionable/);
  });

  it("форма без канал за преглед предупреждава", () => {
    expect(forms).toContain('t("forms.noReviewChannel")');
  });
});

describe("изборът на роля знае кога тагът е безшумен", () => {
  it("ползва флаговете от бота и не тревожи при по-стар бот без тях", () => {
    expect(picker).toMatch(/requireMentionable/);
    expect(picker).toMatch(/canMentionAll/);
    expect(picker).toMatch(/mentionable === false/);
    expect(picker).toContain('t("picker.someUnmentionable")');
  });

  it("текстовете съществуват (bg е източникът)", () => {
    for (const k of ["panels.sec.team", "panels.ping.label", "panels.ping.mode.CUSTOM", "picker.someUnmentionable", "forms.noReviewChannel"]) {
      expect(bg[k], k).toBeTruthy();
      expect(en[k], k).toBeTruthy();
    }
    expect(bg["panels.sec.welcome"]).toBe("Приветствие");
  });
});

// Одит 15.12.2026 (№7): лимитите на падащото меню се виждат още в таблото.
describe("въпрос с избор — лимитът на Discord", () => {
  it("предупреждава над 25 варианта, над 100 знака или при повтори след рязането", () => {
    expect(forms).toMatch(/function choicesOverLimit\(text\)/);
    expect(forms).toMatch(/list\.length > 25/);
    expect(forms).toMatch(/c\.length > 100/);
    expect(forms).toContain('t("forms.choicesLimit")');
  });
});
