// backend/src/__tests__/formTicketSettings.test.js
// Настройките на тикета живеят във ФОРМАТА (docs/FORM_TICKET_SETTINGS_SPEC.md, v60).
// Чисти функции: нормализиране (К1), схема (К2), правилото за ефективните настройки,
// изчистването по план (К4). Живите пътища са в integration/formTicketSettings.integration.test.js.
import { describe, it, expect, vi } from "vitest";

vi.mock("../lib/prisma.js", () => ({ prisma: {} }));

const {
  TICKET_SETTING_KEYS, TICKET_SETTING_DEFAULTS, ticketSettingsSchema, TICKET_SETTINGS_PREMIUM_FIELDS,
  normalizeTicketSettings, panelTicketSettings, mergeFormTicketSettings, prepareFormTicketSettings,
  changedTicketSettings,
} = await import("../lib/ticketSettings.js");
const { PANEL_PREMIUM_FIELDS } = await import("../routes/panels.js");

const A = "111111111111111111";
const B = "222222222222222222";
const C = "333333333333333333";

describe("ключовете — точно секциите от редактора на панела", () => {
  it("42 ключа (3.25.0: + 4 категории по приоритет), без дубли, всеки има подразбиране", () => {
    expect(TICKET_SETTING_KEYS).toHaveLength(42);
    expect(new Set(TICKET_SETTING_KEYS).size).toBe(42);
    for (const k of TICKET_SETTING_KEYS) expect(TICKET_SETTING_DEFAULTS, k).toHaveProperty(k);
    expect(Object.keys(TICKET_SETTING_DEFAULTS).sort()).toEqual([...TICKET_SETTING_KEYS].sort());
  });
  it("подразбиранията са тези на колоните на панела (schema.prisma)", () => {
    expect(TICKET_SETTING_DEFAULTS).toMatchObject({
      supportRoleIds: [], observerRoleIds: [], pingMode: "SUPPORT", pingRoleIds: [],
      maxOpenPerUser: 1, maxOpenPerUserPanel: null, namingTemplate: "ticket-{username}",
      channelNamePrefix: "ticket", counterPadding: 4, welcomeEmbedColor: "#00e5ff",
      closeAskEnabled: true, dmOnOpen: false, dmOnClose: false, autoCloseOnLeave: false,
      feedbackEnabled: false, requireVerifiedRoleIds: [], defaultPriority: "NORMAL",
      inactivityCloseHours: null, slaFirstResponseMinutes: null, slaResolutionMinutes: null,
      categoryOpenId: null, categoryClosedId: null, logChannelId: null, transcriptChannelId: null,
    });
  });
  it("бройячът и външният вид НЕ са настройка на формата", () => {
    for (const k of ["ticketCounter", "buttonStyle", "title", "color", "name", "categoryId"]) {
      expect(TICKET_SETTING_KEYS).not.toContain(k);
    }
  });
  it("премиум картата е тази на панела + категориите по приоритет, които панелът няма (3.25.0)", () => {
    const { priorityCategoryUrgentId, priorityCategoryHighId, priorityCategoryNormalId, priorityCategoryLowId, ...shared } = TICKET_SETTINGS_PREMIUM_FIELDS;
    expect(shared).toEqual(PANEL_PREMIUM_FIELDS);
    expect([priorityCategoryUrgentId, priorityCategoryHighId, priorityCategoryNormalId, priorityCategoryLowId]).toEqual(Array(4).fill("ticket.escalate"));
  });
});

describe("К1 — normalizeTicketSettings никога не хвърля и винаги дава всички ключове", () => {
  it("празно / null / низ / масив → подразбиранията", () => {
    for (const raw of [undefined, null, {}, "x", 42, [1, 2]]) {
      expect(normalizeTicketSettings(raw)).toEqual(TICKET_SETTING_DEFAULTS);
    }
  });
  it("пази валидните стойности", () => {
    const s = normalizeTicketSettings({
      supportRoleIds: [A, B], pingMode: "CUSTOM", pingRoleIds: [C], maxOpenPerUser: 3,
      categoryOpenId: A, welcomeMessage: "Здрасти {user}", defaultPriority: "HIGH",
      inactivityCloseHours: 48, slaFirstResponseMinutes: 30, closeAskEnabled: false, namingTemplate: "",
    });
    expect(s).toMatchObject({
      supportRoleIds: [A, B], pingMode: "CUSTOM", pingRoleIds: [C], maxOpenPerUser: 3,
      categoryOpenId: A, welcomeMessage: "Здрасти {user}", defaultPriority: "HIGH",
      inactivityCloseHours: 48, slaFirstResponseMinutes: 30, closeAskEnabled: false, namingTemplate: "",
    });
  });
  it("грешен тип или извън границите → подразбирането на този ключ", () => {
    const s = normalizeTicketSettings({
      pingMode: "EVERYONE", maxOpenPerUser: 99, counterPadding: "4", defaultPriority: "low",
      welcomeEmbedColor: "red", inactivityCloseHours: -1, slaResolutionMinutes: 1e9, dmOnOpen: "yes",
      categoryOpenId: "not-a-snowflake",
    });
    expect(s.pingMode).toBe("SUPPORT");
    expect(s.maxOpenPerUser).toBe(1);
    expect(s.counterPadding).toBe(4);
    expect(s.defaultPriority).toBe("NORMAL");
    expect(s.welcomeEmbedColor).toBe("#00e5ff");
    expect(s.inactivityCloseHours).toBeNull();
    expect(s.slaResolutionMinutes).toBeNull();
    expect(s.dmOnOpen).toBe(false);
    expect(s.categoryOpenId).toBeNull();
  });
  it("ролите: само snowflake-и, без дубли; „@everyone“ като текст не минава", () => {
    const s = normalizeTicketSettings({ supportRoleIds: [A, "abc", A, "<@&111111111111111111>", B] });
    expect(s.supportRoleIds).toEqual([A, B]);
  });
  it("празен низ в текст/канал → null (както таблото праща празно поле)", () => {
    const s = normalizeTicketSettings({ welcomeMessage: "", logChannelId: "", closeAskMessage: "" });
    expect(s.welcomeMessage).toBeNull();
    expect(s.logChannelId).toBeNull();
    expect(s.closeAskMessage).toBeNull();
  });
  it("непознат ключ не излиза навън", () => {
    expect(normalizeTicketSettings({ isPremium: true, serverId: "x" })).not.toHaveProperty("isPremium");
  });
});

describe("К2 — ticketSettingsSchema (вход от таблото)", () => {
  const ok = (v) => ticketSettingsSchema.safeParse(v).success;
  it("празен обект и пълен валиден обект минават", () => {
    expect(ok({})).toBe(true);
    expect(ok({ ...TICKET_SETTING_DEFAULTS, supportRoleIds: [A], pingMode: "NONE" })).toBe(true);
  });
  it("празен низ за канал/текст се превръща в null", () => {
    const r = ticketSettingsSchema.safeParse({ categoryOpenId: "", welcomeMessage: "" });
    expect(r.success).toBe(true);
    expect(r.data.categoryOpenId).toBeNull();
    expect(r.data.welcomeMessage).toBeNull();
  });
  it("отхвърля непознат ключ", () => {
    expect(ok({ buttonStyle: "THREAD" })).toBe(false);
    expect(ok({ ticketCounter: 5 })).toBe(false);
  });
  it("отхвърля роля, която не е snowflake", () => {
    for (const bad of ["abc", "@everyone", "<@&111111111111111111>", "123"]) {
      expect(ok({ supportRoleIds: [bad] }), bad).toBe(false);
      expect(ok({ pingRoleIds: [bad] }), bad).toBe(false);
    }
  });
  it("pingMode само SUPPORT | CUSTOM | NONE", () => {
    for (const m of ["SUPPORT", "CUSTOM", "NONE"]) expect(ok({ pingMode: m })).toBe(true);
    expect(ok({ pingMode: "EVERYONE" })).toBe(false);
  });
  it("до 25 роли за таг", () => {
    const max = Array.from({ length: 25 }, (_, i) => String(100000000000000000n + BigInt(i)));
    expect(ok({ pingRoleIds: max })).toBe(true);
    expect(ok({ pingRoleIds: [...max, A] })).toBe(false);
  });
  it("числата в границите на панела", () => {
    expect(ok({ maxOpenPerUser: 0 })).toBe(false);
    expect(ok({ maxOpenPerUser: 11 })).toBe(false);
    expect(ok({ counterPadding: 9 })).toBe(false);
    expect(ok({ inactivityCloseHours: 24 * 31 })).toBe(false);
    expect(ok({ slaFirstResponseMinutes: 20161 })).toBe(false);
    expect(ok({ maxOpenPerUserPanel: null, inactivityCloseHours: null })).toBe(true);
  });
});

describe("правилото: тикет от форма = настройките на ФОРМАТА върху панела", () => {
  const panel = {
    id: "p1", serverId: "s1", name: "Поддръжка", buttonStyle: "DROPDOWN", ticketCounter: 7,
    supportRoleIds: [A], pingMode: "SUPPORT", welcomeMessage: "от панела", categoryId: B,
    categoryOpenId: B, inactivityCloseHours: 24, logChannelId: C,
  };
  it("ключ на формата побеждава; панелът не изтича (празно във формата = празно)", () => {
    const eff = mergeFormTicketSettings(panel, { id: "f1", name: "NLR Report", ticketSettings: { supportRoleIds: [B] } });
    expect(eff.supportRoleIds).toEqual([B]);
    expect(eff.welcomeMessage).toBeNull();
    expect(eff.inactivityCloseHours).toBeNull();
    expect(eff.logChannelId).toBeNull();
    expect(eff.categoryOpenId).toBeNull();
    expect(eff.categoryId).toBeNull(); // старата колона не изтича в обхода `categoryOpenId || categoryId`
  });
  it("останалото от панела остава (име, вид, брояч, id)", () => {
    const eff = mergeFormTicketSettings(panel, { id: "f1", name: "NLR Report", ticketSettings: {} });
    expect(eff).toMatchObject({ id: "p1", serverId: "s1", name: "Поддръжка", buttonStyle: "DROPDOWN", ticketCounter: 7 });
    expect(eff.formId).toBe("f1");
  });
  it("categoryId = categoryOpenId на формата", () => {
    const eff = mergeFormTicketSettings(panel, { id: "f1", ticketSettings: { categoryOpenId: C } });
    expect(eff.categoryId).toBe(C);
    expect(eff.categoryOpenId).toBe(C);
  });
  it("без панел (изтрит) → настройките на формата върху празна основа", () => {
    const eff = mergeFormTicketSettings(null, { id: "f1", serverId: "s1", name: "NLR Gang", ticketSettings: { supportRoleIds: [A] } });
    expect(eff).toMatchObject({ id: null, serverId: "s1", name: "NLR Gang", formId: "f1", supportRoleIds: [A] });
  });
  it("не мутира входа", () => {
    const form = { id: "f1", ticketSettings: { supportRoleIds: [B] } };
    const before = JSON.stringify(panel);
    mergeFormTicketSettings(panel, form);
    expect(JSON.stringify(panel)).toBe(before);
  });
  it("panelTicketSettings взима ключовете от реда на панела; categoryOpenId пада на старата колона", () => {
    const s = panelTicketSettings({ ...panel, categoryOpenId: null, categoryId: B });
    expect(s.categoryOpenId).toBe(B);
    expect(s.supportRoleIds).toEqual([A]);
    expect(Object.keys(s).sort()).toEqual([...TICKET_SETTING_KEYS].sort());
  });
});

describe("К4 — prepareFormTicketSettings: нормализира, чисти по план, резервен лог канал", () => {
  const raw = {
    dmOnOpen: true, dmOnOpenMessage: "Здрасти", feedbackEnabled: true, inactivityCloseHours: 12,
    observerRoleIds: [A], slaFirstResponseMinutes: 15, categoryClosedId: B, supportRoleIds: [C],
  };
  it("free: премиум ключовете падат, базовите остават", () => {
    const s = prepareFormTicketSettings(raw, { plan: "free" });
    expect(s).toMatchObject({
      dmOnOpen: false, dmOnOpenMessage: null, feedbackEnabled: false, inactivityCloseHours: null,
      observerRoleIds: [], slaFirstResponseMinutes: null, categoryClosedId: null, supportRoleIds: [C],
    });
  });
  it("premium: всичко остава", () => {
    const s = prepareFormTicketSettings(raw, { plan: "premium" });
    expect(s).toMatchObject({ dmOnOpen: true, feedbackEnabled: true, inactivityCloseHours: 12, observerRoleIds: [A] });
  });
  it("незнаен план (null) → не чисти (същото правило като за панела)", () => {
    expect(prepareFormTicketSettings(raw, { plan: null }).dmOnOpen).toBe(true);
  });
  it("лог каналът на сървъра е резервен; собственият печели", () => {
    expect(prepareFormTicketSettings({}, { plan: "free", serverLogChannelId: A }).logChannelId).toBe(A);
    expect(prepareFormTicketSettings({ logChannelId: B }, { plan: "free", serverLogChannelId: A }).logChannelId).toBe(B);
  });
});

describe("К3 — при редакция се проверяват само ПРОМЕНЕНИТЕ премиум ключове", () => {
  it("непроменен стар премиум ключ не блокира записа на свален сървър", () => {
    const stored = { feedbackEnabled: true, supportRoleIds: [A] };
    expect(changedTicketSettings(stored, { feedbackEnabled: true, supportRoleIds: [A, B] }))
      .toEqual({ supportRoleIds: [A, B] });
  });
  it("нов или сменен ключ се връща", () => {
    expect(changedTicketSettings({}, { dmOnOpen: true })).toEqual({ dmOnOpen: true });
    expect(changedTicketSettings({ inactivityCloseHours: 12 }, { inactivityCloseHours: 24 }))
      .toEqual({ inactivityCloseHours: 24 });
  });
  it("стойност, равна на подразбирането, срещу липсващ ключ не е промяна", () => {
    expect(changedTicketSettings({}, { dmOnOpen: false, observerRoleIds: [] })).toEqual({});
  });
});
