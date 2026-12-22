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

// Имената се четат от самите документи, не от списък в теста: първата клетка на всеки ред
// в таблицата на §5 и удебелените имена в списъка на таблото. Сравнението е двупосочно —
// нов подизпълнител в Политиката, който липсва в таблото (или обратно), чупи теста
// (ревю на Кодаджията 16.12.2026: твърдо кодираният списък и „Discord“ навсякъде в текста
// правеха проверката отчасти тавтология). Пунктуацията и уточненията в скоби не са част
// от името: „Discord, Inc. (seller of record)“ и „Discord Inc.“ са едно и също дружество.
const norm = (s) => s.replace(/\([^)]*\)/g, "").replace(/[.,]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

function policyProcessors() {
  const from = policy.indexOf("5. Third-Party Processors");
  expect(from, "заглавието на §5").toBeGreaterThan(-1);
  const section = policy.slice(from);
  const table = section.slice(0, section.indexOf("</table>"));
  return [...new Set([...table.matchAll(/<Tr>\s*<Td>([^<]+)<\/Td>/g)].map((m) => norm(m[1])))];
}

function dashboardProcessors() {
  const from = dashboard.indexOf('t("privacy.subprocessorsTitle")');
  expect(from, "секцията с подизпълнителите в таблото").toBeGreaterThan(-1);
  const section = dashboard.slice(from);
  const list = section.slice(0, section.indexOf("</ul>"));
  return [...list.matchAll(/<strong[^>]*>([^<]+)<\/strong>/g)].map((m) => norm(m[1]));
}

describe("подизпълнителите — едни и същи в Политиката, DPA и таблото", () => {
  it("таблицата в §5 и списъкът в таблото съдържат точно едни и същи дружества", () => {
    const fromPolicy = policyProcessors();
    const fromDashboard = dashboardProcessors();
    expect(fromPolicy.length).toBeGreaterThanOrEqual(4);
    expect([...fromDashboard].sort()).toEqual([...fromPolicy].sort());
  });

  it("всяко дружество от §5 е и в DPA", () => {
    const text = norm(dpa);
    for (const name of policyProcessors()) expect(text, name).toContain(name);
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
