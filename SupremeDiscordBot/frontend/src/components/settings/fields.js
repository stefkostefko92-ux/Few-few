// frontend/src/components/settings/fields.js
// Настройките на сървъра, разделени на части. Едно `PUT /servers/:id` приема
// частично тяло (бекендът пипа само полетата, които присъстват), затова всяка
// страница праща САМО своите части: „Запазване на роли“ не може да презапише
// езика на бота, отворен в друг раздел преди час.
//
// Платените полета се пращат само при план, който ги носи: бекендът отказва с
// 403, щом полето ПРИСЪСТВА в тялото, а `null` е присъствие (одит 07.08.2026).
const fromList = (a) => (a || []).join(",");
const toList = (s) => (s || "").split(",").map((x) => x.trim()).filter(Boolean);
// Стара невалидна стойност (от админ конзолата) се чете като празна, както я показва избирачът: иначе бекендът
// отказваше записа на цялата страница, а собственикът не виждаше защо (3.22.1).
const channelId = (v) => (/^\d{17,20}$/.test((v || "").trim()) ? v.trim() : "");

export const LOG_CATEGORIES = ["voice", "members", "moderation", "messages", "server"];

// Същите стойности като в backend/src/routes/servers.js (RETENTION_FREE/PAID).
export const RETENTION_FREE = [7, 14, 30];
export const RETENTION_PAID_EXTRA = [90, 180, 365];
export const RETENTION_FOREVER = "forever";

/**
 * Стойност от формата, която бекендът приема (servers.js RETENTION_PAID): 7/14/30, 90/180/365
 * или „без срок“. KD2 (финално ревю): админ конзолата приема всеки срок 1–3650 — такъв не
 * се праща, иначе PATCH връща 400 и блокира записа на цялата страница.
 */
export function isStandardRetention(value) {
  if (value === RETENTION_FOREVER) return true;
  const n = Number(value);
  return RETENTION_FREE.includes(n) || RETENTION_PAID_EXTRA.includes(n);
}
export const ROUND_ROBIN_MAX = 25;

export const SECTIONS = {
  general: {
    toForm: (s) => ({ logChannelId: channelId(s.logChannelId), archiveChannelId: channelId(s.archiveChannelId) }),
    toPayload: (f) => ({ logChannelId: f.logChannelId || null, archiveChannelId: f.archiveChannelId || null }),
  },

  // Език на бота за сървъра (резервен за членове с неподдържан език в Discord).
  language: {
    toForm: (s) => ({ language: s.language || "en" }),
    toPayload: (f) => ({ language: f.language }),
  },

  // Р3.2 (3.17.0): изричен списък с хора вместо роля — бекендът проверява
  // всеки човек поотделно (Get Guild Member), без списък на членовете.
  // Старата роля се чете само за подканата за преминаване и не се праща.
  roundRobin: {
    toForm: (s) => ({
      roundRobinEnabled: s.roundRobinEnabled || false,
      roundRobinStaffIds: Array.isArray(s.roundRobinStaffIds) ? s.roundRobinStaffIds.map(String) : [],
      roundRobinLegacyRole: !!s.roundRobinRoleId,
    }),
    toPayload: (f, s) => (s.isPremium
      ? { roundRobinEnabled: f.roundRobinEnabled, roundRobinStaffIds: f.roundRobinStaffIds }
      : {}),
  },

  // Р3.3 (3.17.0): срок за транскриптите. null = без срок (само платен план).
  // На Free стойност извън 7/14/30 не се праща — бекендът би отказал с 403.
  retention: {
    toForm: (s) => ({
      archiveRetentionDays: s.archiveRetentionDays === null ? RETENTION_FOREVER : String(s.archiveRetentionDays ?? 30),
    }),
    toPayload: (f, s) => {
      if (!isStandardRetention(f.archiveRetentionDays)) return {}; // KD2: нестандартен срок от админ конзолата остава непипнат
      const v = f.archiveRetentionDays === RETENTION_FOREVER ? null : Number(f.archiveRetentionDays);
      if (!s.isPremium && !RETENTION_FREE.includes(v)) return {};
      return { archiveRetentionDays: v };
    },
  },

  whiteLabel: {
    // Токенът никога не се зарежда във формата и се праща само когато е въведен нов.
    toForm: (s) => ({ customBotName: s.customBotName || "", customBotAvatar: s.customBotAvatar || "", customBotToken: "" }),
    toPayload: (f, s) => (s.hasWhiteLabel
      ? {
          customBotName: f.customBotName || null,
          customBotAvatar: f.customBotAvatar || null,
          ...(f.customBotToken && { customBotToken: f.customBotToken }),
        }
      : {}),
  },

  welcome: {
    toForm: (s) => ({
      welcomerEnabled: s.welcomerEnabled || false,
      welcomerChannelId: channelId(s.welcomerChannelId),
      welcomerMessage: s.welcomerMessage || "",
      welcomerEmbedColor: s.welcomerEmbedColor || "#8fe600",
      welcomerDmEnabled: s.welcomerDmEnabled || false,
      welcomerDmMessage: s.welcomerDmMessage || "",
    }),
    toPayload: (f) => ({
      welcomerEnabled: f.welcomerEnabled,
      welcomerChannelId: f.welcomerChannelId || null,
      welcomerMessage: f.welcomerMessage || null,
      welcomerEmbedColor: f.welcomerEmbedColor,
      welcomerDmEnabled: f.welcomerDmEnabled,
      welcomerDmMessage: f.welcomerDmMessage || null,
    }),
  },

  autoroles: {
    toForm: (s) => ({ autoroleIds: fromList(s.autoroleIds), autoroleBotIds: fromList(s.autoroleBotIds) }),
    toPayload: (f) => ({ autoroleIds: toList(f.autoroleIds), autoroleBotIds: toList(f.autoroleBotIds) }),
  },

  // „Запазване на роли“ (в базата: stickyRolesEnabled, миграция v45).
  roleSaver: {
    toForm: (s) => ({ stickyRolesEnabled: s.stickyRolesEnabled || false }),
    toPayload: (f) => ({ stickyRolesEnabled: f.stickyRolesEnabled }),
  },

  activityLog: {
    toForm: (s) => ({
      eventLogEnabled: s.eventLogEnabled || false,
      eventLogChannelId: channelId(s.eventLogChannelId),
      ...Object.fromEntries(LOG_CATEGORIES.flatMap((cat) => [
        [`eventLogCat_${cat}`, (s.eventLogCategories || []).includes(cat)],
        // v37 — по избор СВОЙ канал за всяка категория (празно = общият канал).
        [`eventLogCh_${cat}`, s.eventLogChannels?.[cat] || ""],
      ])),
    }),
    toPayload: (f) => ({
      eventLogEnabled: f.eventLogEnabled,
      eventLogChannelId: f.eventLogChannelId || null,
      eventLogCategories: LOG_CATEGORIES.filter((cat) => f[`eventLogCat_${cat}`]),
      // Канал само за ВКЛЮЧЕНИ категории с попълнена стойност — иначе изключена
      // категория би оставила висящ канал в базата.
      eventLogChannels: Object.fromEntries(
        LOG_CATEGORIES
          .filter((cat) => f[`eventLogCat_${cat}`] && (f[`eventLogCh_${cat}`] || "").trim())
          .map((cat) => [cat, f[`eventLogCh_${cat}`].trim()]),
      ),
    }),
  },
};

/** Формата за частите `keys`, попълнена от сървъра. */
export function buildForm(server, keys) {
  return Object.assign({}, ...keys.map((k) => SECTIONS[k].toForm(server)));
}

/** Тялото за `PUT /servers/:id` — само полетата на частите `keys`. */
export function buildPayload(form, server, keys) {
  return Object.assign({}, ...keys.map((k) => SECTIONS[k].toPayload(form, server)));
}
