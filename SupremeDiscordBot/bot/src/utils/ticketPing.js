// bot/src/utils/ticketPing.js
// Кого тагва ботът при нов тикет (15.12.2026).
//
// Режимите идват от панела (таблото → „Екип и тагване“):
//   SUPPORT — ролите за поддръжка (поведението отпреди; и за заварени панели);
//   CUSTOM  — избраните роли за таг (pingRoleIds); празен списък = без таг;
//   NONE    — без таг.
// Тагът е чист `content`; известие получава САМО точният списък
// (`allowedMentions.roles`), никога `parse: ["roles"]`.

export const PING_MODES = ["SUPPORT", "CUSTOM", "NONE"];

// 3.24.0: приоритетът също тагва роля (docs/TICKET_MOVE_PRIORITY_SPEC.md, §2).
const PRIORITY_KEYS = {
  LOW: "priorityPingLowRoleIds", NORMAL: "priorityPingNormalRoleIds",
  HIGH: "priorityPingHighRoleIds", URGENT: "priorityPingUrgentRoleIds",
};

const SNOWFLAKE = /^\d{17,20}$/;
// Discord приема най-много 100 id-та в allowed_mentions.roles.
const MAX_ROLES = 100;

const listOf = (v) => (Array.isArray(v) ? v : []);
const priorityRoles = (panel, priority) => listOf(panel?.[PRIORITY_KEYS[priority]]);

/** Само валидни, съществуващи роли — без @everyone и без повторение. */
function cleanRoleIds(source, { hasRole, guildId, restrictTo } = {}) {
  const out = [];
  for (const id of listOf(source)) {
    if (typeof id !== "string" || !SNOWFLAKE.test(id)) continue;
    if (guildId && id === guildId) continue; // @everyone
    if (hasRole && !hasRole(id)) continue; // изтрита роля
    if (Array.isArray(restrictTo) && !restrictTo.includes(id)) continue;
    if (out.includes(id)) continue;
    out.push(id);
    if (out.length >= MAX_ROLES) break;
  }
  return out;
}

/**
 * @param {object|null} panel
 * @param {{ hasRole?: (id: string) => boolean, guildId?: string, restrictTo?: string[], priority?: string }} [opts]
 *   restrictTo — тагва само роли от този списък. THREAD режим: таг в частна нишка
 *   може да добави хора в нея, а тагът не бива да дава достъп → само поддръжката.
 *   priority — приоритетът на новия тикет: ролите му се тагват заедно с останалите
 *   (и при „без таг“ — изборът им е отделен и изричен).
 * @returns {string[]}
 */
export function ticketPingRoleIds(panel, opts = {}) {
  if (!panel) return [];
  const mode = PING_MODES.includes(panel.pingMode) ? panel.pingMode : "SUPPORT";
  const byMode = mode === "NONE" ? [] : mode === "CUSTOM" ? panel.pingRoleIds : panel.supportRoleIds;
  return cleanRoleIds([...listOf(byMode), ...priorityRoles(panel, opts.priority)], opts);
}

/**
 * Частта от съобщението, която тагва подадените роли (след проверка).
 * @returns {{ content?: string, allowedMentions: object }}
 */
export function rolePingPayload(roleIds, opts) {
  const roles = cleanRoleIds(roleIds, opts);
  if (!roles.length) return { content: undefined, allowedMentions: { parse: [] } };
  return {
    content: roles.map((id) => `<@&${id}>`).join(" "),
    allowedMentions: { roles },
  };
}

/** Тагът при нов тикет. */
export const ticketPingPayload = (panel, opts) => rolePingPayload(ticketPingRoleIds(panel, opts), opts);

/** Тагът при смяна на приоритета: само ролите на новия. */
export const priorityPingPayload = (panel, priority, opts) => rolePingPayload(priorityRoles(panel, priority), opts);
