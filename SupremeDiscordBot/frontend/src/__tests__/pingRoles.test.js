// frontend/src/__tests__/pingRoles.test.js
// Заявка на собственика (15.12.2026): „Искам да мога да избирам коя роля да се
// тагва при отваряне на тикет и на апликация.“
//
// Договор за таблото:
//   • формата (от v60; преди — панелът) има отворена секция „Екип и тагване“ с режим SUPPORT/CUSTOM/NONE,
//     ролите за поддръжка и наблюдателите живеят там (не в „Приветствие“);
//   • режимът и ролите стигат до API-то (`pingMode`, `pingRoleIds` като масив);
//   • тагът при апликация е видим до канала за преглед, не в Premium „Разширени“;
//   • и на двете места изборът предупреждава за роля, която Discord няма да извести.
import { choicesOverLimit } from "../utils/formEditor.js";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import bg from "../i18n/dashboard/bg.js";
import en from "../i18n/dashboard/en.js";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
// v60 (15.12.2026): секциите са във ФОРМАТА — споделеният компонент TicketSettingsFields.
const panels = src("../components/TicketSettingsFields.jsx");
const forms = src("../pages/FormsPage.jsx");
const picker = src("../components/DiscordPicker.jsx");

describe("форма — кого тагва ботът при нов тикет", () => {
  it("секцията „Екип и тагване“ е отворена и е преди каналите", () => {
    expect(panels).toMatch(/<details open[^>]*>\s*<summary[^>]*>\{t\("panels\.sec\.team"\)\}/);
    expect(panels.indexOf("<TeamPingSection")).toBeLessThan(panels.indexOf('t("panels.sec.channels")'));
  });

  it("трите режима и избор на роли при CUSTOM", () => {
    expect(panels).toMatch(/PING_MODES = \["SUPPORT", "CUSTOM", "NONE"\]/);
    expect(panels).toMatch(/mode === "CUSTOM" && \(/);
    expect(panels).toMatch(/value=\{value\.pingRoleIds\}/);
  });

  it("ролите за поддръжка и наблюдателите не са останали в „Приветствие“", () => {
    expect(panels.match(/value=\{value\.supportRoleIds\}/g)).toHaveLength(1);
    expect(panels.match(/value=\{value\.observerRoleIds\}/g)).toHaveLength(1);
    const welcome = panels.slice(panels.indexOf('t("panels.sec.welcome")'), panels.indexOf('t("panels.sec.close")'));
    expect(welcome).not.toMatch(/supportRoleIds|observerRoleIds/);
  });

  it("режимът и ролите стигат до API-то, заварена форма е SUPPORT", () => {
    const lib = src("../components/ticketSettings.js");
    expect(lib).toMatch(/pingMode: "SUPPORT"/);
    expect(lib).toMatch(/pingRoleIds: csv\(ui\.pingRoleIds\)\.filter/);
  });

  it("предупреждава, когато никой няма да бъде известен или тагнатите не виждат тикета", () => {
    for (const k of ["panels.ping.noSupport", "panels.ping.customEmpty", "panels.ping.outside"]) {
      expect(panels).toContain(`t("${k}")`);
    }
  });

  it("наблюдателите броят като достъп (виждат канала на тикета)", () => {
    expect(panels).toMatch(/!support\.includes\(id\) && !observers\.includes\(id\)/);
  });

  it("таг само към наблюдател предупреждава за панел с нишки (там ботът тагва само поддръжката)", () => {
    // Формата може да е в няколко панела с различен вид — бележката е отделна, не скрита.
    expect(panels).toMatch(/const observerOnly = mode === "CUSTOM" && !outside\s+&& custom\.some\(\(id\) => !support\.includes\(id\)\)/);
    expect(panels).toContain('{observerOnly && <PingWarn>{t("panels.ping.outsideThread")}</PingWarn>}');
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
    const list = (n) => Array.from({ length: n }, (_, i) => `o${i}`).join("\n");
    expect(choicesOverLimit(list(25))).toBe(false);
    expect(choicesOverLimit(list(26))).toBe(true);
    expect(choicesOverLimit("x".repeat(100))).toBe(false);
    expect(choicesOverLimit("x".repeat(101))).toBe(true);
    expect(choicesOverLimit(`${"x".repeat(100)}a\n${"x".repeat(100)}b`)).toBe(true);
    expect(forms).toMatch(/choicesOverLimit\(q\._choicesText\)/);
    expect(forms).toContain('t("forms.choicesLimit")');
  });
});
