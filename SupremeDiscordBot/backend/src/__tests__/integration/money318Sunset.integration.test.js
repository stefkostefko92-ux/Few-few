// backend/src/__tests__/integration/money318Sunset.integration.test.js
// 3.18.0, кръг 2 (VP1) срещу ЖИВ Postgres: `node scripts/agency-sunset.mjs --check`
// на вече мигрирана база (v65 е махнала таблицата agencies) излиза с 0, всеки ред
// почва с „[agency-sunset:check]“ и ключът не се печата. Само четене — тестът не
// пипа схемата и редовете на общата база.
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "scripts", "agency-sunset.mjs");
const FAKE_KEY = ["sk", "test", "m318" + "Q".repeat(20)].join("_");

describe("agency-sunset --check срещу мигрирана база", () => {
  it("таблицата agencies я няма → изход 0, редове с префикса, без ключ", () => {
    const r = spawnSync(process.execPath, [SCRIPT, "--check"], {
      encoding: "utf8",
      timeout: 60_000,
      env: { PATH: process.env.PATH, DATABASE_URL: process.env.DATABASE_URL, STRIPE_SECRET_KEY: FAKE_KEY },
    });
    const out = `${r.stdout}${r.stderr}`;
    expect(r.status, out).toBe(0);
    expect(out).not.toContain(FAKE_KEY);
    const lines = out.split("\n").filter((l) => l.trim());
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.startsWith("[agency-sunset:check]"), line).toBe(true);
  }, 70_000);
});
