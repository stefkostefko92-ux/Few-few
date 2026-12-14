// backend/src/lib/envGuard.js — отказ при старт с примерни тайни (одит за готовност, 14.12.2026).
//
// Защо: index.js проверяваше само дали задължителните променливи съществуват. С всички
// примерни стойности от .env.example сървърът тръгваше „здрав“ (/api/health → ok), входът
// през Discord падаше тихо при първото шифроване, а публично известният примерен
// API_SECRET отваряше вътрешните /api/bot/* маршрути (вкл. entitlement → безплатен Premium).
// Проверката беше само в deploy.sh, а `docker compose up` я заобикаля.
//
// Фатално е само това, което НЕ може да е истинска стойност: примерен маркер от
// .env.example, ENCRYPTION_KEY извън 64 hex, Discord ID с букви. Къса, но истинска тайна е
// предупреждение — работещ сървър не бива да спре при следващия деплой заради нея.

const PLACEHOLDER = /CHANGE_THIS|PASTE_|YOUR_|changeme/i;

const CHECKED = [
  "SESSION_SECRET", "API_SECRET", "ENCRYPTION_KEY", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET",
  "DISCORD_REDIRECT_URI", "MAIN_OWNER_ID", "FRONTEND_URL",
];
const SNOWFLAKE = /^\d{15,22}$/;

/** @returns {{ fatal: string[], warn: string[] }} */
export function envProblems(env = {}) {
  const fatal = [];
  const warn = [];
  for (const k of CHECKED) {
    if (env[k] && PLACEHOLDER.test(env[k])) fatal.push(`${k} е примерната стойност от .env.example`);
  }
  if (env.ENCRYPTION_KEY && !PLACEHOLDER.test(env.ENCRYPTION_KEY) && !/^[0-9a-f]{64}$/i.test(env.ENCRYPTION_KEY)) {
    fatal.push("ENCRYPTION_KEY трябва да е точно 64 hex знака (openssl rand -hex 32)");
  }
  for (const k of ["DISCORD_CLIENT_ID", "MAIN_OWNER_ID"]) {
    if (env[k] && !PLACEHOLDER.test(env[k]) && !SNOWFLAKE.test(env[k])) fatal.push(`${k} трябва да е Discord ID (само цифри)`);
  }
  for (const k of ["SESSION_SECRET", "API_SECRET"]) {
    if (env[k] && !PLACEHOLDER.test(env[k]) && env[k].length < 32) warn.push(`${k} е по-къс от 32 знака — сменете го с дълъг случаен низ (openssl rand -hex 32)`);
  }
  return { fatal, warn };
}
