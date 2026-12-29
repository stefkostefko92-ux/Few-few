// frontend/src/components/ticketSettings.js
// v60 — настройките на тикета живеят във ФОРМАТА (docs/FORM_TICKET_SETTINGS_SPEC.md).
// Преобразуване между записа (`form.ticketSettings`, типовете на API-то) и полетата
// в таблото (роли като CSV, празно число като ""). Подразбиранията са тези на панела.

const SNOWFLAKE = /^\d{17,20}$/;

/** Колко роли приема полето — същите числа като в backend/src/lib/ticketSettings.js (тест ги сверява). */
export const ROLE_LIMITS = Object.freeze({ list: 50, ping: 25 });

export const TICKET_SETTING_KEYS = Object.freeze([
  "supportRoleIds", "observerRoleIds", "pingMode", "pingRoleIds",
  "maxOpenPerUser", "maxOpenPerUserPanel", "namingTemplate",
  "categoryOpenId", "categoryClosedId", "logChannelId", "transcriptChannelId",
  "channelNamePrefix", "counterPadding",
  "welcomeMessage", "welcomeEmbedColor",
  "closeAskEnabled", "closeAskMessage",
  "dmOnOpen", "dmOnOpenMessage", "dmOnClose", "dmOnCloseMessage",
  "inactivityCloseHours", "autoCloseOnLeave", "feedbackEnabled",
  "requireVerifiedRoleIds", "blockedRoleIds", "verificationDeniedMessage",
  "defaultPriority", "slaFirstResponseMinutes", "slaResolutionMinutes",
  "autoPriorityUrgentRoleIds", "autoPriorityHighRoleIds", "autoPriorityNormalRoleIds", "autoPriorityLowRoleIds",
  "priorityPingUrgentRoleIds", "priorityPingHighRoleIds", "priorityPingNormalRoleIds", "priorityPingLowRoleIds",
  "priorityCategoryUrgentId", "priorityCategoryHighId", "priorityCategoryNormalId", "priorityCategoryLowId",
]);

/** „Приоритет и роли“ — двата списъка на всеки приоритет и категорията му (3.25.0), от най-високия. */
export const PRIORITY_LEVELS = Object.freeze([
  { value: "URGENT", autoKey: "autoPriorityUrgentRoleIds", pingKey: "priorityPingUrgentRoleIds", categoryKey: "priorityCategoryUrgentId" },
  { value: "HIGH", autoKey: "autoPriorityHighRoleIds", pingKey: "priorityPingHighRoleIds", categoryKey: "priorityCategoryHighId" },
  { value: "NORMAL", autoKey: "autoPriorityNormalRoleIds", pingKey: "priorityPingNormalRoleIds", categoryKey: "priorityCategoryNormalId" },
  { value: "LOW", autoKey: "autoPriorityLowRoleIds", pingKey: "priorityPingLowRoleIds", categoryKey: "priorityCategoryLowId" },
]);
const PRIORITY_ROLE_KEYS = PRIORITY_LEVELS.flatMap((p) => [p.autoKey, p.pingKey]);
const PRIORITY_CATEGORY_KEYS = PRIORITY_LEVELS.map((p) => p.categoryKey);

const ROLE_KEYS = ["supportRoleIds", "observerRoleIds", "pingRoleIds", "requireVerifiedRoleIds", "blockedRoleIds", ...PRIORITY_ROLE_KEYS];
const TEXT_KEYS = ["welcomeMessage", "closeAskMessage", "dmOnOpenMessage", "dmOnCloseMessage", "verificationDeniedMessage"];
const CHANNEL_KEYS = ["categoryOpenId", "categoryClosedId", "logChannelId", "transcriptChannelId", ...PRIORITY_CATEGORY_KEYS];
const OPTIONAL_INT_KEYS = ["maxOpenPerUserPanel", "inactivityCloseHours", "slaFirstResponseMinutes", "slaResolutionMinutes"];
const BOOL_KEYS = ["closeAskEnabled", "dmOnOpen", "dmOnClose", "autoCloseOnLeave", "feedbackEnabled"];

/** Полетата на нова форма — подразбиранията на панела. */
export const TICKET_UI_DEFAULTS = Object.freeze({
  supportRoleIds: "",
  observerRoleIds: "",
  pingMode: "SUPPORT",
  pingRoleIds: "",
  maxOpenPerUser: 1,
  maxOpenPerUserPanel: "",
  namingTemplate: "ticket-{username}",
  categoryOpenId: "",
  categoryClosedId: "",
  logChannelId: "",
  transcriptChannelId: "",
  channelNamePrefix: "ticket",
  counterPadding: 4,
  welcomeMessage: "",
  welcomeEmbedColor: "#00e5ff",
  closeAskEnabled: true,
  closeAskMessage: "",
  dmOnOpen: false,
  dmOnOpenMessage: "",
  dmOnClose: false,
  dmOnCloseMessage: "",
  inactivityCloseHours: "",
  autoCloseOnLeave: false,
  feedbackEnabled: false,
  requireVerifiedRoleIds: "",
  blockedRoleIds: "",
  verificationDeniedMessage: "",
  defaultPriority: "NORMAL",
  slaFirstResponseMinutes: "",
  slaResolutionMinutes: "",
  ...Object.fromEntries([...PRIORITY_ROLE_KEYS, ...PRIORITY_CATEGORY_KEYS].map((key) => [key, ""])),
});

const csv = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);

/** Запис → полета. Липсващ ключ → подразбирането. */
export function settingsToUi(raw) {
  const s = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const ui = { ...TICKET_UI_DEFAULTS };
  for (const key of TICKET_SETTING_KEYS) {
    if (!(key in s) || s[key] === undefined) continue;
    const v = s[key];
    if (ROLE_KEYS.includes(key)) ui[key] = Array.isArray(v) ? v.join(",") : "";
    else if (TEXT_KEYS.includes(key) || CHANNEL_KEYS.includes(key)) ui[key] = v || "";
    else if (OPTIONAL_INT_KEYS.includes(key)) ui[key] = v ?? "";
    else if (BOOL_KEYS.includes(key)) ui[key] = !!v;
    else ui[key] = v ?? TICKET_UI_DEFAULTS[key];
  }
  return ui;
}

/** Полета → запис (типовете, които API-то приема — lib/ticketSettings.js). */
export function uiToSettings(raw) {
  const ui = { ...TICKET_UI_DEFAULTS, ...(raw || {}) };
  const num = (v, d) => (Number.isFinite(Number(v)) && String(v) !== "" ? Number(v) : d);
  return {
    supportRoleIds: csv(ui.supportRoleIds),
    observerRoleIds: csv(ui.observerRoleIds),
    pingMode: ui.pingMode,
    // Само snowflake-и: скритото поле (режим ≠ CUSTOM) не бива да чупи записа с 400.
    pingRoleIds: csv(ui.pingRoleIds).filter((x) => SNOWFLAKE.test(x)),
    maxOpenPerUser: num(ui.maxOpenPerUser, 1),
    maxOpenPerUserPanel: ui.maxOpenPerUserPanel === "" ? null : num(ui.maxOpenPerUserPanel, null),
    namingTemplate: ui.namingTemplate ?? "",
    categoryOpenId: ui.categoryOpenId || null,
    categoryClosedId: ui.categoryClosedId || null,
    logChannelId: ui.logChannelId || null,
    transcriptChannelId: ui.transcriptChannelId || null,
    channelNamePrefix: ui.channelNamePrefix ?? "",
    counterPadding: num(ui.counterPadding, 4),
    welcomeMessage: ui.welcomeMessage || null,
    welcomeEmbedColor: ui.welcomeEmbedColor || "#00e5ff",
    closeAskEnabled: !!ui.closeAskEnabled,
    closeAskMessage: ui.closeAskMessage || null,
    dmOnOpen: !!ui.dmOnOpen,
    dmOnOpenMessage: ui.dmOnOpenMessage || null,
    dmOnClose: !!ui.dmOnClose,
    dmOnCloseMessage: ui.dmOnCloseMessage || null,
    inactivityCloseHours: ui.inactivityCloseHours === "" ? null : num(ui.inactivityCloseHours, null),
    autoCloseOnLeave: !!ui.autoCloseOnLeave,
    feedbackEnabled: !!ui.feedbackEnabled,
    requireVerifiedRoleIds: csv(ui.requireVerifiedRoleIds),
    blockedRoleIds: csv(ui.blockedRoleIds),
    verificationDeniedMessage: ui.verificationDeniedMessage || null,
    defaultPriority: ui.defaultPriority || "NORMAL",
    slaFirstResponseMinutes: ui.slaFirstResponseMinutes === "" ? null : num(ui.slaFirstResponseMinutes, null),
    slaResolutionMinutes: ui.slaResolutionMinutes === "" ? null : num(ui.slaResolutionMinutes, null),
    ...Object.fromEntries(PRIORITY_ROLE_KEYS.map((key) => [key, csv(ui[key]).filter((x) => SNOWFLAKE.test(x))])),
    ...Object.fromEntries(PRIORITY_CATEGORY_KEYS.map((key) => [key, ui[key] || null])),
  };
}

/** 3.12: роли, които са и изискани, и забранени — с тях никой не минава (предупреждение). */
export function gateRoleOverlap(ui) {
  const blocked = new Set(csv(ui?.blockedRoleIds));
  return csv(ui?.requireVerifiedRoleIds).filter((r) => blocked.has(r));
}

/**
 * 3.24.0: роли, които приоритетът тагва, без да виждат тикета (предупреждение — тагът не дава достъп).
 * Приоритет с категория се пропуска (3.25.0): там достъпът идва от нея, а таблото не знае правата ѝ. Без Premium
 * категорията не важи и тикетът не се мести → предупреждението остава.
 */
export function priorityPingOutside(ui, { isPremium = true } = {}) {
  const team = new Set([...csv(ui?.supportRoleIds), ...csv(ui?.observerRoleIds)]);
  const pinged = PRIORITY_LEVELS.filter((p) => !(isPremium && ui?.[p.categoryKey])).flatMap((p) => csv(ui?.[p.pingKey]));
  return [...new Set(pinged)].filter((r) => !team.has(r));
}
