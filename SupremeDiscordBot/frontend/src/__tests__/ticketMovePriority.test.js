// frontend/src/__tests__/ticketMovePriority.test.js
// 3.24.0 в таблото (docs/TICKET_MOVE_PRIORITY_SPEC.md, М27, П1, П7): „Приоритет и роли“ във формата и
// „Премести в категория“ в „Управлявай“.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { TICKET_UI_DEFAULTS, TICKET_SETTING_KEYS, settingsToUi, uiToSettings, priorityPingOutside, PRIORITY_LEVELS } from "../components/ticketSettings.js";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const fields = src("../components/TicketSettingsFields.jsx");
const dialog = src("../components/tickets/TicketManageDialog.jsx");
const api = src("../api/index.js");
const LANGS = ["bg", "en", "de", "es", "fr", "it", "nl", "pl"];
const A = "111111111111111111", B = "222222222222222222";
const KEYS = PRIORITY_LEVELS.flatMap((p) => [p.autoKey, p.pingKey]);

describe("П1 — осемте ключа минават през таблото без загуба", () => {
  it("по два на приоритет, празни по подразбиране", () => {
    expect(PRIORITY_LEVELS.map((p) => p.value)).toEqual(["URGENT", "HIGH", "NORMAL", "LOW"]);
    expect(new Set(KEYS).size).toBe(8);
    for (const k of KEYS) {
      expect(TICKET_SETTING_KEYS, k).toContain(k);
      expect(TICKET_UI_DEFAULTS[k], k).toBe("");
    }
  });
  it("запис → четене → запис", () => {
    for (const k of KEYS) {
      const saved = uiToSettings({ ...TICKET_UI_DEFAULTS, [k]: `${A},${B}` });
      expect(saved[k], k).toEqual([A, B]);
      expect(settingsToUi(saved)[k], k).toBe(`${A},${B}`);
    }
  });
});

describe("П7 — предупреждение за роля извън екипа", () => {
  it("роля, която не вижда тикета, се посочва; поддръжка и наблюдател — не", () => {
    const ui = { ...TICKET_UI_DEFAULTS, supportRoleIds: A, priorityPingUrgentRoleIds: `${A},${B}` };
    expect(priorityPingOutside(ui)).toEqual([B]);
    expect(priorityPingOutside({ ...ui, observerRoleIds: B })).toEqual([]);
    expect(priorityPingOutside(TICKET_UI_DEFAULTS)).toEqual([]);
  });
  it("секцията показва двата списъка за всеки приоритет и иска роля, която Discord известява", () => {
    const at = fields.indexOf("function PriorityRolesSection");
    const section = fields.slice(at, fields.indexOf("\nfunction ", at + 10));
    expect(section).toContain("PRIORITY_LEVELS.map(");
    expect(section).toMatch(/multi value=\{value\[p\.autoKey\]\}/);
    expect(section).toMatch(/multi value=\{value\[p\.pingKey\]\}[\s\S]*?requireMentionable/);
    expect(section).toContain("priorityPingOutside(value");
    expect(fields).toMatch(/<PriorityRolesSection value=\{value\} set=\{set\} t=\{t\}/);
  });
});

describe("П9/П14/П19 — категория на приоритета (3.25.0)", () => {
  const CATEGORY_KEYS = PRIORITY_LEVELS.map((p) => p.categoryKey);
  const at = fields.indexOf("function PriorityRolesSection");
  const section = fields.slice(at, fields.indexOf("\nfunction ", at + 10));
  it("по една на приоритет; празно = null, запис → четене → запис без загуба", () => {
    expect(CATEGORY_KEYS).toEqual(["priorityCategoryUrgentId", "priorityCategoryHighId", "priorityCategoryNormalId", "priorityCategoryLowId"]);
    for (const k of CATEGORY_KEYS) {
      expect(TICKET_SETTING_KEYS, k).toContain(k);
      expect(TICKET_UI_DEFAULTS[k], k).toBe("");
      expect(uiToSettings(TICKET_UI_DEFAULTS)[k], k).toBeNull();
      const saved = uiToSettings({ ...TICKET_UI_DEFAULTS, [k]: A });
      expect(saved[k], k).toBe(A);
      expect(settingsToUi(saved)[k], k).toBe(A);
      expect(settingsToUi({ [k]: null })[k], k).toBe("");
    }
  });
  it("полето е избор на категория с „?“, а на Free носи значката Premium", () => {
    expect(section).toMatch(/<DiscordChannelSelect kind="category" value=\{value\[p\.categoryKey\]\}/);
    expect(section).toContain('k="help.ticket.priorityCategory"');
    expect(section).toContain("!isPremium && <PremiumBadge small />");
    expect(fields).toContain("<PriorityRolesSection value={value} set={set} t={t} isPremium={isPremium} />");
  });
  it("приоритет с категория → без предупреждение „няма да виждат тикета“: достъпът идва от нея", () => {
    const ui = { ...TICKET_UI_DEFAULTS, supportRoleIds: A, priorityPingUrgentRoleIds: B };
    expect(priorityPingOutside(ui)).toEqual([B]);
    expect(priorityPingOutside({ ...ui, priorityCategoryUrgentId: A })).toEqual([]);
    expect(priorityPingOutside({ ...ui, priorityCategoryUrgentId: A, priorityPingLowRoleIds: B })).toEqual([B]);
    // На Free категорията не важи: тикетът не се мести и предупреждението остава вярно.
    expect(priorityPingOutside({ ...ui, priorityCategoryUrgentId: A }, { isPremium: false })).toEqual([B]);
    expect(section).toContain("priorityPingOutside(value, { isPremium })");
  });
  it("„Управлявай“ казва къде е отишъл тикетът или защо е останал", () => {
    for (const k of ["tickets.manage.priorityMoved", "tickets.manage.priorityNotMoved"]) expect(dialog, k).toContain(`t("${k}")`);
  });
});

describe("М27 — „Премести в категория“", () => {
  it("изборът е категория, действието вика маршрута, а бележките и екипът се показват", () => {
    expect(api).toMatch(/moveTicketCategory = \(serverId, ticketId, categoryId\) =>[\s\S]{0,120}\/category`/);
    expect(dialog).toMatch(/<DiscordChannelSelect[^>]*kind="category"/);
    expect(dialog).toContain("moveTicketCategory(serverId, ticket.id, categoryId)");
    for (const code of ["THREAD", "BAD_CATEGORY", "CATEGORY_FULL", "MOVE_NOT_SAVED", "MOVED_CLOSED", "BOT_TIMEOUT"]) expect(dialog, code).toContain(`"${code}"`);
  });
  it("преместен тикет може да се върне в собствения си панел", () => {
    expect(dialog).toMatch(/p\.id !== ticket\.panelId \|\| !!ticket\.movedCategoryId/);
  });
});

describe("8 езика", () => {
  const NEW = [
    "panels.sec.priorityRoles", "panels.prio.intro", "panels.prio.autoFor", "panels.prio.pingFor", "panels.prio.outside", "panels.prio.moveTo", "panels.prio.noMove",
    "help.ticket.autoPriority", "help.ticket.priorityPing", "help.ticket.priorityCategory", "tickets.manage.priorityMoved", "tickets.manage.priorityNotMoved",
    "tickets.manage.category", "tickets.manage.categorySave", "tickets.manage.categoryMoved", "tickets.manage.categoryNoTeam",
    "tickets.manage.categoryThread", "tickets.manage.categoryBad", "tickets.manage.categoryFull", "tickets.manage.categoryNotSaved", "tickets.manage.categoryClosed", "tickets.manage.slow",
    "tickets.manage.warn.people", "tickets.manage.warn.private", "tickets.manage.warn.partial", "tickets.manage.warn.nobody",
    "help.ticketManage.category",
  ];
  it.each(LANGS)("%s: всеки ключ е преведен", async (lang) => {
    const dict = (await import(`../i18n/dashboard/${lang}.js`)).default;
    const en = (await import("../i18n/dashboard/en.js")).default;
    for (const k of NEW) {
      expect(dict[k], `${lang}:${k}`).toBeTruthy();
      if (lang !== "en" && dict[k].length > 24) expect(dict[k], `${lang}:${k} е на английски`).not.toBe(en[k]);
    }
  });
});
