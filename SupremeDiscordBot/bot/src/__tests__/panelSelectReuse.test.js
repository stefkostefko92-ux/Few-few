// bot/src/__tests__/panelSelectReuse.test.js
// Собственикът (15.12.2026), панел в режим „падащо меню“ с една опция „Open ticket“:
// „Тук това не трябва да е селект, а всеки път да мога да кликвам върху него.“
//   1) Една опция → бутон: меню с един избор е излишна стъпка.
//   2) Меню с няколко опции: Discord НЕ праща interaction, когато избереш вече
//      маркираната опция — тя „заключва“, докато не избереш друга. Затова след
//      всеки избор съобщението се преизпраща със същите компоненти и менюто се
//      връща към „Select a ticket type…“.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPanelMessage, buildMultiPanelMessage } from "../utils/embed.js";
import { resetSelectMenu } from "../utils/selectReset.js";

const one = [{ id: "b1", label: "Open ticket", emoji: "🎫", style: "PRIMARY" }];
const two = [...one, { id: "b2", label: "Billing", emoji: "", style: "SECONDARY" }];
const panel = (buttons, over = {}) => ({ id: "p1", name: "Support", title: "T", buttonStyle: "DROPDOWN", buttons, ...over });
const firstComponent = (built) => built.components[0].toJSON().components[0];

describe("падащо меню с една опция се показва като бутон", () => {
  it("DROPDOWN + 1 опция → бутон със същия етикет, емоджи и customId на бутон", () => {
    const c = firstComponent(buildPanelMessage(panel(one)));
    expect(c.type).toBe(2); // Button
    expect(c.custom_id).toBe("panel_button:p1:b1");
    expect(c.label).toBe("Open ticket");
    expect(c.emoji).toEqual({ name: "🎫" });
  });
  it("DROPDOWN + 2 опции → остава меню", () => {
    const c = firstComponent(buildPanelMessage(panel(two)));
    expect(c.type).toBe(3); // StringSelect
    expect(c.options.map((o) => o.value)).toEqual(["b1", "b2"]);
  });
  it("слято групово меню с обща 1 опция → бутон; с повече → меню", () => {
    expect(firstComponent(buildMultiPanelMessage([panel(one)], { mode: "DROPDOWN" })).custom_id).toBe("panel_button:p1:b1");
    expect(firstComponent(buildMultiPanelMessage([panel(one), panel(one, { id: "p2" })], { mode: "DROPDOWN" })).type).toBe(3);
  });
});

describe("resetSelectMenu — менюто се връща към празно след избор", () => {
  const msg = (edit = vi.fn(async () => ({}))) => ({ id: "m1", components: [{ type: 1 }], edit });

  it("преизпраща съобщението със същите компоненти", async () => {
    const m = msg();
    expect(await resetSelectMenu({ message: m })).toBe(true);
    expect(m.edit).toHaveBeenCalledWith({ components: m.components });
  });
  it("едновременни избори на едно съобщение → една редакция", async () => {
    let release;
    const m = msg(vi.fn(() => new Promise((r) => { release = r; })));
    const a = resetSelectMenu({ message: m });
    const b = resetSelectMenu({ message: m });
    release({});
    expect([await a, await b]).toEqual([true, false]);
    expect(m.edit).toHaveBeenCalledTimes(1);
    // след като приключи, следващият избор пак нулира
    expect(await resetSelectMenu({ message: msg() })).toBe(true);
  });
  it("провал на редакцията (няма права, чуждо съобщение) не хвърля", async () => {
    const m = msg(vi.fn(async () => { throw new Error("Missing Access"); }));
    expect(await resetSelectMenu({ message: m })).toBe(false);
    expect(await resetSelectMenu({})).toBe(false);
  });
});

describe("interactionCreate нулира и двете менюта на панелите", () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../events/interactionCreate.js"), "utf8");
  it("panel_select: и panel_select_multi минават през resetSelectMenu", () => {
    for (const id of ['customId.startsWith("panel_select:")', 'customId === "panel_select_multi"']) {
      const at = src.indexOf(id);
      expect(at, id).toBeGreaterThan(-1);
      expect(src.slice(at, at + 700), id).toMatch(/resetSelectMenu\(interaction\)/);
    }
  });
});
