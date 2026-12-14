// frontend/scripts/env-guard.mjs — примерни стойности не стигат до продукционния билд
// (одит за готовност, 14.12.2026).
//
// Vite вгражда VITE_* при билд. Копиран без промяна frontend/.env.example слагаше
// „YourCompanyName“ и „legal@yourdomain.com“ в правните страници (администраторът на
// данните по GDPR чл. 13) и client_id=YOUR_DISCORD_CLIENT_ID в поканата на бота.
// Липсваща стойност НЕ е грешка — тогава важат вградените по подразбиране в страниците.

const PLACEHOLDER = /your_?company_?name|yourdomain|YOUR_|CHANGE_THIS|example\.com/i;
const SNOWFLAKE = /^\d{15,22}$/;

/** @returns {string[]} описания на проблемите (празно = наред) */
export function buildEnvProblems(env = {}) {
  const out = [];
  for (const k of ["VITE_COMPANY_NAME", "VITE_CONTACT_EMAIL"]) {
    if (env[k] && PLACEHOLDER.test(env[k])) out.push(`${k}="${env[k]}" е примерна стойност — задайте истинското юридическо лице/имейл (виждат се в правните страници)`);
  }
  const id = env.VITE_CLIENT_ID;
  if (id && (PLACEHOLDER.test(id) || !SNOWFLAKE.test(id))) out.push(`VITE_CLIENT_ID="${id}" не е Discord Application ID (само цифри) — поканата на бота няма да работи`);
  return out;
}
