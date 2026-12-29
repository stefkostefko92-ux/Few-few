// backend/src/lib/ticketSettings.js
// v60 — настройките на тикета живеят във ФОРМАТА (docs/FORM_TICKET_SETTINGS_SPEC.md).
//
// Заявка на собственика (15.12.2026): „различна форма може да трябва да тагва различни
// роли“. Затова екипът, тагът, категориите, съобщенията, автоматизацията и вратата
// за верификация вече са на формата (`forms.ticketSettings`, JSONB), а не на панела.
//
// Правилото е едно и е тук:
//   тикет с formId   → настройките на ФОРМАТА (липсващ ключ → подразбиране)
//   тикет без formId → колоните на панела (бутон без форма, контекстни менюта, /new)
// Настройките на панела НЕ изтичат във формата: празно във формата значи празно.
import { z } from "zod/v3";
import { sanitizePanelForTier } from "./premium.js";

const SNOWFLAKE = /^\d{17,20}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
const ROLE_MAX = 50;
const PING_MAX = 25;

// Подразбиранията са тези на колоните на панела (schema.prisma, model Panel).
export const TICKET_SETTING_DEFAULTS = Object.freeze({
  supportRoleIds: [],
  observerRoleIds: [],
  pingMode: "SUPPORT",
  pingRoleIds: [],
  maxOpenPerUser: 1,
  maxOpenPerUserPanel: null,
  namingTemplate: "ticket-{username}",
  categoryOpenId: null,
  categoryClosedId: null,
  logChannelId: null,
  transcriptChannelId: null,
  channelNamePrefix: "ticket",
  counterPadding: 4,
  welcomeMessage: null,
  welcomeEmbedColor: "#00e5ff",
  closeAskEnabled: true,
  closeAskMessage: null,
  dmOnOpen: false,
  dmOnOpenMessage: null,
  dmOnClose: false,
  dmOnCloseMessage: null,
  inactivityCloseHours: null,
  autoCloseOnLeave: false,
  feedbackEnabled: false,
  requireVerifiedRoleIds: [],
  // 3.12 — член с КОЯТО И ДА Е от тези роли не може да ползва формата (docs/BLOCKED_ROLES_SPEC.md).
  blockedRoleIds: [],
  verificationDeniedMessage: null,
  defaultPriority: "NORMAL",
  slaFirstResponseMinutes: null,
  slaResolutionMinutes: null,
  // 3.24.0 — приоритет и роля в двете посоки (docs/TICKET_MOVE_PRIORITY_SPEC.md, §2).
  autoPriorityUrgentRoleIds: [],
  autoPriorityHighRoleIds: [],
  autoPriorityNormalRoleIds: [],
  autoPriorityLowRoleIds: [],
  priorityPingUrgentRoleIds: [],
  priorityPingHighRoleIds: [],
  priorityPingNormalRoleIds: [],
  priorityPingLowRoleIds: [],
  // 3.25.0 — тикет с този приоритет се мести в категорията, с нейните права (същото като /ticket move).
  priorityCategoryUrgentId: null,
  priorityCategoryHighId: null,
  priorityCategoryNormalId: null,
  priorityCategoryLowId: null,
});

// От най-високия: при няколко съвпадащи роли печели първият.
const PRIORITY_KEYS = Object.freeze([
  { priority: "URGENT", auto: "autoPriorityUrgentRoleIds", ping: "priorityPingUrgentRoleIds", category: "priorityCategoryUrgentId" },
  { priority: "HIGH", auto: "autoPriorityHighRoleIds", ping: "priorityPingHighRoleIds", category: "priorityCategoryHighId" },
  { priority: "NORMAL", auto: "autoPriorityNormalRoleIds", ping: "priorityPingNormalRoleIds", category: "priorityCategoryNormalId" },
  { priority: "LOW", auto: "autoPriorityLowRoleIds", ping: "priorityPingLowRoleIds", category: "priorityCategoryLowId" },
]);

export const TICKET_SETTING_KEYS = Object.freeze(Object.keys(TICKET_SETTING_DEFAULTS));

// Картата на панела (PANEL_PREMIUM_FIELDS в routes/panels.js, тест я сверява) + категориите по приоритет: те
// са само във формата и местят тикета, затова са под правото на /ticket move.
export const TICKET_SETTINGS_PREMIUM_FIELDS = Object.freeze({
  observerRoleIds:      "panel.observerRoles",
  dmOnOpen:             "panel.dmOnOpen",
  dmOnOpenMessage:      "panel.dmOnOpen",
  dmOnClose:            "panel.dmOnClose",
  dmOnCloseMessage:     "panel.dmOnClose",
  closeAskMessage:      "panel.closeAskMessage",
  feedbackEnabled:      "panel.feedbackEnabled",
  inactivityCloseHours: "panel.inactivityAutoClose",
  autoCloseOnLeave:     "panel.autoCloseOnLeave",
  categoryClosedId:     "panel.multipleCategories",
  slaFirstResponseMinutes: "panel.sla",
  slaResolutionMinutes:    "panel.sla",
  ...Object.fromEntries(PRIORITY_KEYS.map(({ category }) => [category, "ticket.escalate"])),
});

// ─── Вход от таблото (строг) ────────────────────────────────────────────────
const roleList = (max) => z.array(z.string().regex(SNOWFLAKE)).max(max);
const channelOrNull = z.union([z.string().regex(SNOWFLAKE), z.literal(""), z.null()]).transform((v) => v || null);
const textOrNull = (max) => z.union([z.string().max(max), z.null()]).transform((v) => (v === "" ? null : v));
const intOrNull = (min, max) => z.number().int().min(min).max(max).nullable();

export const ticketSettingsSchema = z.object({
  supportRoleIds:         roleList(ROLE_MAX),
  observerRoleIds:        roleList(ROLE_MAX),
  pingMode:               z.enum(["SUPPORT", "CUSTOM", "NONE"]),
  pingRoleIds:            roleList(PING_MAX),
  maxOpenPerUser:         z.number().int().min(1).max(10),
  maxOpenPerUserPanel:    intOrNull(0, 100),
  namingTemplate:         z.string().max(100),
  categoryOpenId:         channelOrNull,
  categoryClosedId:       channelOrNull,
  logChannelId:           channelOrNull,
  transcriptChannelId:    channelOrNull,
  channelNamePrefix:      z.string().max(30),
  counterPadding:         z.number().int().min(1).max(8),
  welcomeMessage:         textOrNull(4000),
  welcomeEmbedColor:      z.string().regex(HEX),
  closeAskEnabled:        z.boolean(),
  closeAskMessage:        textOrNull(2000),
  dmOnOpen:               z.boolean(),
  dmOnOpenMessage:        textOrNull(2000),
  dmOnClose:              z.boolean(),
  dmOnCloseMessage:       textOrNull(2000),
  inactivityCloseHours:   intOrNull(1, 24 * 30),
  autoCloseOnLeave:       z.boolean(),
  feedbackEnabled:        z.boolean(),
  requireVerifiedRoleIds: roleList(ROLE_MAX),
  blockedRoleIds:         roleList(ROLE_MAX),
  verificationDeniedMessage: textOrNull(2000),
  defaultPriority:        z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
  slaFirstResponseMinutes: intOrNull(1, 20160),
  slaResolutionMinutes:    intOrNull(1, 20160),
  ...Object.fromEntries(PRIORITY_KEYS.flatMap(({ auto, ping, category }) => [
    [auto, roleList(PING_MAX)], [ping, roleList(PING_MAX)], [category, channelOrNull],
  ])),
}).partial().strict();

// ─── Четене от базата (търпеливо) ───────────────────────────────────────────
// Записаното може да е от миграцията или от по-стара версия — нормализираме по
// ключ: валидно → остава, иначе подразбиране. Никога не хвърля.
const SHORT_ROLE_LISTS = new Set(["pingRoleIds", ...PRIORITY_KEYS.flatMap(({ auto, ping }) => [auto, ping])]);
const SHAPE = ticketSettingsSchema._def.schema?.shape || ticketSettingsSchema.shape;

function normalizeKey(key, value) {
  const def = TICKET_SETTING_DEFAULTS[key];
  if (Array.isArray(def)) {
    if (!Array.isArray(value)) return [];
    const max = SHORT_ROLE_LISTS.has(key) ? PING_MAX : ROLE_MAX;
    return [...new Set(value.filter((v) => typeof v === "string" && SNOWFLAKE.test(v)))].slice(0, max);
  }
  const field = SHAPE[key];
  const r = field.safeParse(value);
  return r.success && r.data !== undefined ? r.data : def;
}

export function normalizeTicketSettings(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const key of TICKET_SETTING_KEYS) {
    out[key] = key in src ? normalizeKey(key, src[key]) : cloneDefault(key);
  }
  return out;
}

function cloneDefault(key) {
  const d = TICKET_SETTING_DEFAULTS[key];
  return Array.isArray(d) ? [] : d;
}

/** Ключовете на тикета от ред на панела (старата колона `categoryId` е резервна). */
export function panelTicketSettings(panel) {
  const raw = {};
  for (const key of TICKET_SETTING_KEYS) if (panel && key in panel) raw[key] = panel[key];
  raw.categoryOpenId = panel?.categoryOpenId || panel?.categoryId || null;
  return normalizeTicketSettings(raw);
}

/**
 * Ефективният „панел“ за тикет от форма: настройките на формата върху всичко
 * останало от панела (име, вид, брояч, бутони). Не мутира входа.
 * Без панел (изтрит) — празна основа с името на формата.
 */
export function mergeFormTicketSettings(panel, form) {
  const s = normalizeTicketSettings(form?.ticketSettings);
  const base = panel ? { ...panel } : { id: null, serverId: form?.serverId ?? null, name: form?.name ?? null };
  return { ...base, ...s, categoryId: s.categoryOpenId, formId: form?.id ?? null };
}

/** Премиум ключовете падат по плана — същата таблица като за панела (lib/premium.js). */
function stripForPlan(settings, plan) {
  return sanitizePanelForTier({ ...settings }, plan);
}

/**
 * Настройките, които ботът получава: нормализирани, изчистени по план (само при
 * ЗНАЕН план — `null` значи „не знаем“, виж GET /bot/panel/:id) и с резервния лог
 * канал на сървъра (Т19).
 */
export function prepareFormTicketSettings(raw, { plan = null, serverLogChannelId = null } = {}) {
  let s = normalizeTicketSettings(raw);
  if (plan) s = stripForPlan(s, plan);
  if (!s.logChannelId) s.logChannelId = serverLogChannelId || null;
  return s;
}

/**
 * Само ПРОМЕНЕНИТЕ ключове спрямо записаното (по нормализирани стойности).
 * Премиум проверката при редакция гледа тях: стар ключ от платения период, който
 * клиентът не пипа, не бива да блокира записа на свален сървър — ботът и без това
 * го изчиства при четене.
 */
export function changedTicketSettings(stored, incoming) {
  const a = normalizeTicketSettings(stored);
  const b = normalizeTicketSettings(incoming);
  const out = {};
  for (const key of Object.keys(incoming || {})) {
    if (!TICKET_SETTING_KEYS.includes(key)) continue;
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) out[key] = incoming[key];
  }
  return out;
}

// ─── Приоритет и роля (3.24.0) ──────────────────────────────────────────────

/** Приоритетът на нов тикет по ролите на човека: най-високият съвпаднал, иначе подразбирането. */
export function priorityForRoles(settings, roleIds) {
  const mine = new Set(Array.isArray(roleIds) ? roleIds : []);
  const hit = PRIORITY_KEYS.find(({ auto }) => (settings?.[auto] || []).some((r) => mine.has(r)));
  return hit ? hit.priority : settings?.defaultPriority || "NORMAL";
}

/** Кои роли тагва ботът при този приоритет. */
export function priorityPingRoleIds(settings, priority) {
  const row = PRIORITY_KEYS.find((k) => k.priority === priority);
  return row ? [...(settings?.[row.ping] || [])] : [];
}

/** В коя категория отива тикет с този приоритет (3.25.0); null = остава, където е. */
export function priorityCategoryId(settings, priority) {
  const row = PRIORITY_KEYS.find((k) => k.priority === priority);
  return (row && settings?.[row.category]) || null;
}

// ─── Планировчикът ─────────────────────────────────────────────────────────
// Всеки тикет по своите настройки и само веднъж: панелът покрива тикетите БЕЗ
// formId, формата — своите. Връща цели с готов `where` за prisma.ticket.
//
// Само форми с поне един незатворен тикет: планировчикът гледа OPEN/CLAIMED, а
// иначе всеки ход зареждаше всички форми на всички премиум сървъри. Без филтър
// по `isApplication`: форма, сменена на кандидатура след отварянето, пак има
// тикети с нейния formId и те не бива да изпадат (ревю на Кодаджията, 15.12.2026).
const FORM_WITH_OPEN_TICKETS = { tickets: { some: { status: { in: ["OPEN", "CLAIMED"] } } } };

export async function listInactivityTargets(db, serverWhere) {
  const out = [];
  const panels = await db.panel.findMany({
    where: { inactivityCloseHours: { not: null, gt: 0 }, server: serverWhere },
    select: { id: true, name: true, inactivityCloseHours: true },
  });
  for (const p of panels) {
    out.push({ kind: "panel", id: p.id, name: p.name, hours: p.inactivityCloseHours, where: { panelId: p.id, formId: null } });
  }
  const forms = await db.form.findMany({
    where: { ...FORM_WITH_OPEN_TICKETS, server: serverWhere },
    select: { id: true, name: true, ticketSettings: true },
  });
  for (const f of forms) {
    const hours = normalizeTicketSettings(f.ticketSettings).inactivityCloseHours;
    if (hours > 0) out.push({ kind: "form", id: f.id, name: f.name, hours, where: { formId: f.id } });
  }
  return out;
}

export async function listSlaTargets(db, serverWhere) {
  const out = [];
  const panels = await db.panel.findMany({
    where: {
      OR: [{ slaFirstResponseMinutes: { not: null } }, { slaResolutionMinutes: { not: null } }],
      server: serverWhere,
    },
    select: { id: true, name: true, serverId: true, slaFirstResponseMinutes: true, slaResolutionMinutes: true },
  });
  for (const p of panels) {
    out.push({
      kind: "panel", id: p.id, name: p.name,
      firstResponseMinutes: p.slaFirstResponseMinutes ?? null, resolutionMinutes: p.slaResolutionMinutes ?? null,
      where: { panelId: p.id, formId: null },
    });
  }
  const forms = await db.form.findMany({
    where: { ...FORM_WITH_OPEN_TICKETS, server: serverWhere },
    select: { id: true, name: true, ticketSettings: true },
  });
  for (const f of forms) {
    const s = normalizeTicketSettings(f.ticketSettings);
    if (!s.slaFirstResponseMinutes && !s.slaResolutionMinutes) continue;
    out.push({
      kind: "form", id: f.id, name: f.name,
      firstResponseMinutes: s.slaFirstResponseMinutes, resolutionMinutes: s.slaResolutionMinutes,
      where: { formId: f.id },
    });
  }
  return out;
}
