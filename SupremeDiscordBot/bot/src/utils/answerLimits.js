// bot/src/utils/answerLimits.js
// 3.22.1 — границите за дължина на отговора, еднакви в прозореца и в ЛС. Таблото вече не записва
// неизпълними, но заварена форма (минимум над максимума) спираше всеки, който я попълва.
const DISCORD_MAX = 4000; // таванът и на полето в прозорец, и на съобщението

/** @returns {{ min: number, max: number }} винаги 0 ≤ min ≤ max, 1 ≤ max ≤ 4000. */
export function answerLimits({ minLength, maxLength }, fallbackMax = DISCORD_MAX) {
  const min = Math.min(Math.max(minLength || 0, 0), DISCORD_MAX);
  return { min, max: Math.min(Math.max(maxLength || fallbackMax, min, 1), DISCORD_MAX) };
}
