// bot/src/utils/discordErrors.js
// Кодовете на Discord, по които решаваме какво да кажем на човека. Едно място — иначе всяко място
// проверява своя подмножество (3.18.2: формулярът и правилата при влизане знаеха само 50007).

/**
 * „Не мога да пиша на този човек“ — затворени ЛС от сървъра, блокиран бот, или няма общ сървър.
 * Discord ползва ДВА кода за това; discord-api-types ги изнася като CannotSendMessagesToThisUserErrorCodes:
 * 50007 CannotSendMessagesToThisUser · 50278 CannotSendMessagesToThisUserDueToHavingNoMutualGuilds.
 */
export const DM_CLOSED_CODES = Object.freeze([50007, 50278]);

/** Истина САМО когато Discord е казал, че ЛС до човека са затворени — тогава „разреши ЛС“ е верният съвет. */
export function isDmClosedError(err) {
  return DM_CLOSED_CODES.includes(Number(err?.code));
}
