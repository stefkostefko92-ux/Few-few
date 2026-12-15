// backend/src/__tests__/envGuard.test.js
// Одит за готовност (14.12.2026): с всички примерни стойности от backend/.env.example
// бекендът тръгваше „здрав“ (/api/health → ok), входът през Discord падаше тихо, а
// известният примерен API_SECRET отваряше вътрешните /api/bot/* маршрути. Проверката
// за примерни стойности беше само в deploy.sh — `docker compose up` я заобикаляше.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { envProblems } from "../lib/envGuard.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Стойностите от .env.example (без да се пускат през shell). */
function exampleEnv() {
  const env = {};
  for (const line of readFileSync(join(ROOT, ".env.example"), "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return env;
}

const GOOD = {
  SESSION_SECRET: "x".repeat(48),
  API_SECRET: "y".repeat(48),
  ENCRYPTION_KEY: "ab".repeat(32),
  DISCORD_CLIENT_ID: "1234567890123456789",
  DISCORD_CLIENT_SECRET: "s3cr3tValueFromTheDevPortal",
  DISCORD_REDIRECT_URI: "https://bot.example.org/api/auth/callback",
  MAIN_OWNER_ID: "987654321098765432",
  FRONTEND_URL: "https://bot.example.org",
};

describe("отказ при старт с примерни тайни", () => {
  it("всички стойности от .env.example са фатални", () => {
    const { fatal } = envProblems(exampleEnv());
    const joined = fatal.join(" | ");
    for (const k of ["SESSION_SECRET", "API_SECRET", "ENCRYPTION_KEY", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "MAIN_OWNER_ID", "DISCORD_REDIRECT_URI", "FRONTEND_URL"]) {
      expect(joined, k).toContain(k);
    }
  });
  it("истинска конфигурация минава без фатални и без предупреждения", () => {
    expect(envProblems(GOOD)).toEqual({ fatal: [], warn: [] });
  });
  it("ENCRYPTION_KEY, който не е 64 hex, е фатален (иначе шифроването пада при първия вход)", () => {
    expect(envProblems({ ...GOOD, ENCRYPTION_KEY: "short" }).fatal.join()).toContain("ENCRYPTION_KEY");
    expect(envProblems({ ...GOOD, ENCRYPTION_KEY: "zz".repeat(32) }).fatal.join()).toContain("ENCRYPTION_KEY");
  });
  it("Discord ID, които не са само цифри, са фатални", () => {
    expect(envProblems({ ...GOOD, MAIN_OWNER_ID: "me" }).fatal.join()).toContain("MAIN_OWNER_ID");
    expect(envProblems({ ...GOOD, DISCORD_CLIENT_ID: "abc123" }).fatal.join()).toContain("DISCORD_CLIENT_ID");
  });
  it("къса, но истинска тайна е само предупреждение — не спира работещ сървър при деплой", () => {
    const r = envProblems({ ...GOOD, API_SECRET: "short-but-real" });
    expect(r.fatal).toEqual([]);
    expect(r.warn.join()).toContain("API_SECRET");
  });
  it("истински домейн, който съдържа „changeme“ (exchangemedia), НЕ спира сървъра (червен екип F6)", () => {
    const r = envProblems({ ...GOOD, FRONTEND_URL: "https://dash.exchangemedia.bg", DISCORD_REDIRECT_URI: "https://dash.exchangemedia.bg/api/auth/callback" });
    expect(r.fatal).toEqual([]);
    expect(envProblems({ ...GOOD, API_SECRET: "changeme" }).fatal.join()).toContain("API_SECRET");
  });
  it("index.js вика проверката и спира процеса при фатална находка", () => {
    const src = readFileSync(join(ROOT, "src", "index.js"), "utf8");
    expect(src).toMatch(/envProblems\(process\.env\)/);
    expect(src).toMatch(/envCheck\.fatal\.length[\s\S]{0,200}process\.exit\(1\)/);
  });
});
