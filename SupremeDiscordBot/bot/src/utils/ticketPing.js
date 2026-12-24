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

const SNOWFLAKE = /^\d{17,20}$/;
// Discord приема най-много 100 id-та в allowed_mentions.roles.
const MAX_ROLES = 100;

/**
 * @param {object|null} panel
 * @param {{ hasRole?: (id: string) => boolean, guildId?: string, restrictTo?: string[] }} [opts]
 *   restrictTo — тагва само роли от този списък. THREAD режим: таг в частна нишка
 *   може да добави хора в нея, а тагът не бива да дава достъп → само поддръжката.
 * @returns {string[]}
 */
export function ticketPingRoleIds(panel, { hasRole, guildId, restrictTo } = {}) {
  if (!panel) return [];
  const mode = PING_MODES.includes(panel.pingMode) ? panel.pingMode : "SUPPORT";
  if (mode === "NONE") return [];
  const source = mode === "CUSTOM" ? panel.pingRoleIds : panel.supportRoleIds;
  const out = [];
  for (const id of Array.isArray(source) ? source : []) {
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
 * Частта от съобщението, която тагва.
 * @returns {{ content?: string, allowedMentions: object }}
 */
export function ticketPingPayload(panel, opts) {
  const roles = ticketPingRoleIds(panel, opts);
  if (!roles.length) return { content: undefined, allowedMentions: { parse: [] } };
  return {
    content: roles.map((id) => `<@&${id}>`).join(" "),
    allowedMentions: { roles },
  };
}
