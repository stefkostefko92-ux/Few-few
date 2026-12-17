// frontend/src/__tests__/buildEnvGuard.test.js
// Одит за готовност (14.12.2026): `cp frontend/.env.example frontend/.env` + билд вграждаше
// „YourCompanyName“ и „legal@yourdomain.com“ в правните страници (администратор на данните
// по GDPR чл. 13!) и `client_id=YOUR_DISCORD_CLIENT_ID` в поканата на бота. Проверката в
// deploy.sh беше case-sensitive и не ги хващаше, а `docker compose up` изобщо я заобикаля —
// затова продукционният билд сам отказва примерни стойности.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildEnvProblems } from "../../scripts/env-guard.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function exampleEnv() {
  const env = {};
  for (const line of readFileSync(join(ROOT, ".env.example"), "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return env;
}

describe("продукционният билд отказва примерни стойности", () => {
  it("примерните стойности от .env.example се хващат", () => {
    const p = buildEnvProblems(exampleEnv()).join(" | ");
    expect(p).toContain("VITE_COMPANY_NAME");
    expect(p).toContain("VITE_CONTACT_EMAIL");
    expect(p).toContain("VITE_CLIENT_ID");
  });
  it("истински стойности и липсващи (вградените по подразбиране) минават", () => {
    expect(buildEnvProblems({ VITE_COMPANY_NAME: "Carbon Stealth VCC", VITE_CONTACT_EMAIL: "info@carbonstealth.eu", VITE_CLIENT_ID: "1234567890123456789" })).toEqual([]);
    expect(buildEnvProblems({})).toEqual([]);
  });
  it("малки букви и варианти също се хващат (grep-ът в deploy.sh беше case-sensitive)", () => {
    expect(buildEnvProblems({ VITE_CONTACT_EMAIL: "legal@YOURDOMAIN.com" })).toHaveLength(1);
    expect(buildEnvProblems({ VITE_COMPANY_NAME: "yourcompanyname" })).toHaveLength(1);
    expect(buildEnvProblems({ VITE_CLIENT_ID: "not-a-snowflake" })).toHaveLength(1);
  });
  it("vite.config.js спира продукционния билд при находка", () => {
    const src = readFileSync(join(ROOT, "vite.config.js"), "utf8");
    expect(src).toMatch(/buildEnvProblems\(/);
    expect(src).toMatch(/command === "build"[\s\S]{0,300}throw new Error/);
  });
  it("deploy.sh хваща примерните стойности без значение от регистъра", () => {
    const sh = readFileSync(join(ROOT, "..", "deploy.sh"), "utf8");
    expect(sh).toMatch(/grep -qi "[^"]*yourdomain[^"]*" frontend\/\.env/i);
  });
});
