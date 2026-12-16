// Списъкът с подизпълнители в таблото е договорният списък по DPA §4.3
// („published at the Customer's dashboard under Privacy Settings“). Затова
// всеки подизпълнител от Политиката §5 трябва да е и там — 3.16.0 откри, че
// Sentry липсваше (одит на Правния Разбирач, 16.12.2026).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(path.join(here, "..", rel), "utf8");
const policy = read("pages/PrivacyPage.jsx");
const dashboard = read("pages/PrivacySettingsPage.jsx");
const dpa = readFileSync(path.join(here, "../../../legal/DPA.md"), "utf8");

const PROCESSORS = ["netcup GmbH", "Discord", "Stripe Payments Europe", "Sentry"];

describe("подизпълнителите — едни и същи в Политиката, DPA и таблото", () => {
  it.each(PROCESSORS)("%s е в Политиката §5, в DPA и в таблото", (name) => {
    expect(policy, "Политика").toContain(name);
    expect(dpa, "DPA").toContain(name);
    expect(dashboard, "таблото").toContain(name);
  });

  it("таблото има етикет за всеки ред (privacy.sub.*) и Discord е посочен като продавач", () => {
    for (const k of ["netcup", "stripe", "discord", "sentry"]) {
      expect(dashboard).toContain(`t("privacy.sub.${k}")`);
    }
    const en = read("i18n/dashboard/en.js");
    expect(en).toMatch(/"privacy\.sub\.discord": "[^"]*seller of record/);
    expect(en).toMatch(/"privacy\.sub\.stripe": "[^"]*legacy subscriptions only/);
  });
});
