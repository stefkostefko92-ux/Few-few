// bot/src/utils/ticketSettings.js
// v60 — настройките на тикета живеят във ФОРМАТА (docs/FORM_TICKET_SETTINGS_SPEC.md).
// Бекендът (backend/src/lib/ticketSettings.js) праща `buttons[].form.ticketSettings`
// вече нормализирани, изчистени по плана и с резервния лог канал. Тук само ги слагаме
// върху панела — едно място, ползвано от клика, модала и DM сесията.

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

/**
 * Ефективният панел за тикет от форма: настройките на формата върху панела
 * (име, вид, бутони остават). Не мутира входа. Форма без `ticketSettings`
 * (по-стар бекенд по време на деплой) → панелът без промяна.
 */
export function effectivePanelForForm(panel, form) {
  const s = form?.ticketSettings;
  if (!panel || !s || typeof s !== "object") return panel;
  const out = { ...panel };
  for (const key of TICKET_SETTING_KEYS) if (key in s) out[key] = s[key];
  out.categoryId = out.categoryOpenId ?? null;
  out.formId = form.id;
  return out;
}
