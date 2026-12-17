// frontend/src/__tests__/agencyRemoved.test.js
// 3.18.0 · Е8, Е9, З1 (frontend), З2 — Agency се маха изцяло (docs/AGENCY_REMOVAL_SPEC.md).
// Статични проверки върху сорса (като marketingTruth.test.js): коментарите се махат преди
// съпоставяне, за да не може гейтът да се заобиколи с коментар „AgencyManageCard е махната“.
//
// Договор с реализацията (избрано от тестовете):
//   • ключ в таблото (8 локала):  "premium.grantFreeUntil"  със {date}  (стил: premium.cancelsOn)
//   • PremiumPage го ползва, когато billing.grant е зададен.
// Изрично ПОЗВОЛЕНО да остане: EulaPage 18.7 „No Agency“ и „Carbon Stealth Agency“ в index.html.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DASHBOARD_LOCALES } from "../i18n/dashboard/all";
import { LANDING_TRANSLATIONS } from "../i18n/landing.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = join(SRC, "..");
const GRANT_KEY = "premium.grantFreeUntil";
const LOCALES = Object.keys(DASHBOARD_LOCALES);

// JS/JSX/MJS без коментарите. `//` се маха само след интервал/начало на ред, за да не пипа URL-и.
function code(path) {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "$1");
}
const srcCode = (...p) => code(join(SRC, ...p));
const rootCode = (...p) => code(join(ROOT, ...p));

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "__tests__" ? [] : walk(p);
    return /\.(js|jsx)$/.test(name) ? [p] : [];
  });
}

describe("Е8 — PremiumPage без Agency", () => {
  it("Е8: PremiumPage няма AgencyManageCard", () => {
    expect(srcCode("pages", "PremiumPage.jsx")).not.toMatch(/AgencyManageCard/);
  });

  it("Е8: PremiumPage няма agency5/agency10 (PLAN_LABEL.agency*)", () => {
    expect(srcCode("pages", "PremiumPage.jsx")).not.toMatch(/agency5|agency10/);
  });

  it("Е8: PremiumPage не вика агенционните API функции", () => {
    expect(srcCode("pages", "PremiumPage.jsx"))
      .not.toMatch(/getMyAgency|attachAgencyServer|detachAgencyServer|openAgencyPortal/);
  });

  it("Е8: PremiumPage не ползва ключове agency.*", () => {
    expect(srcCode("pages", "PremiumPage.jsx")).not.toMatch(/["'`]agency\./);
  });

  it("Е8: PremiumPage чете billing.grant", () => {
    expect(srcCode("pages", "PremiumPage.jsx")).toMatch(/\.grant\b|\{[^}]*\bgrant\b[^}]*\}\s*=/);
  });

  it(`Е8: PremiumPage показва реда за гранта през ключа ${GRANT_KEY} с дата`, () => {
    expect(srcCode("pages", "PremiumPage.jsx"))
      .toMatch(/t\(\s*["']premium\.grantFreeUntil["']\s*,\s*\{[^}]*\bdate\b/);
  });
});

describe("Е8 — api/index.js, ServerCrest, Admin без Agency", () => {
  it("Е8: api/index.js няма getMyAgency, attachAgencyServer, detachAgencyServer, openAgencyPortal", () => {
    expect(srcCode("api", "index.js"))
      .not.toMatch(/getMyAgency|attachAgencyServer|detachAgencyServer|openAgencyPortal/);
  });

  it("Е8: api/index.js не вика /agency/ пътища", () => {
    expect(srcCode("api", "index.js")).not.toMatch(/\/agency[/`'"]/);
  });

  it("Е8: ServerCrest няма agency5/agency10/agencySeats", () => {
    expect(srcCode("components", "ServerCrest.jsx")).not.toMatch(/agency5|agency10|agencySeat/);
  });

  it("Е8: ServerCrest не показва брояч на местата (crest.seats)", () => {
    expect(srcCode("components", "ServerCrest.jsx")).not.toMatch(/crest\.seats/);
  });

  it("Е8: AdminPage няма agency5/agency10", () => {
    expect(srcCode("pages", "AdminPage.jsx")).not.toMatch(/agency5|agency10/);
  });

  it("Е8: AdminOpsTabs няма agency5/agency10", () => {
    expect(srcCode("pages", "AdminOpsTabs.jsx")).not.toMatch(/agency5|agency10/);
  });

  it("Е8: AdminPage няма „Legacy agencies“", () => {
    expect(srcCode("pages", "AdminPage.jsx")).not.toMatch(/Legacy agencies/);
  });

  it("Е8: AdminOpsTabs няма таблица „Legacy agencies“", () => {
    expect(srcCode("pages", "AdminOpsTabs.jsx")).not.toMatch(/Legacy agencies/);
  });

  it("Е3/Е8: AdminPage и AdminOpsTabs не четат agencyId (fleet е без него)", () => {
    const both = srcCode("pages", "AdminPage.jsx") + "\n" + srcCode("pages", "AdminOpsTabs.jsx");
    expect(both).not.toMatch(/agencyId/);
  });
});

describe("З1 — никъде във frontend/src (извън тестовете) няма агенционен код", () => {
  const files = walk(SRC);

  it("З1: няма AgencyManageCard и getMyAgency в нито един файл", () => {
    const hits = files.filter((f) => /AgencyManageCard|getMyAgency/.test(code(f)));
    expect(hits).toEqual([]);
  });

  it("З1: нито един компонент не чете ключ agency.*", () => {
    const hits = files
      .filter((f) => !f.includes(join("i18n", "dashboard")))
      .filter((f) => /["'`]agency\.\w/.test(code(f)));
    expect(hits).toEqual([]);
  });
});

describe("Е9 — i18n на таблото: 8 локала, без agency.* и crest агенционни ключове", () => {
  it("Е9: таблото има точно 8-те очаквани локала", () => {
    expect(LOCALES.sort()).toEqual(["bg", "de", "en", "es", "fr", "it", "nl", "pl"]);
  });

  it("Е9: нито един локал няма ключ, започващ с „agency.“", () => {
    const hits = LOCALES.flatMap((loc) =>
      Object.keys(DASHBOARD_LOCALES[loc]).filter((k) => k.startsWith("agency.")).map((k) => `${loc}:${k}`));
    expect(hits).toEqual([]);
  });

  it("Е9: нито един локал няма crest.plan.agency5 и crest.plan.agency10", () => {
    const hits = LOCALES.flatMap((loc) =>
      ["crest.plan.agency5", "crest.plan.agency10"].filter((k) => k in DASHBOARD_LOCALES[loc]).map((k) => `${loc}:${k}`));
    expect(hits).toEqual([]);
  });

  it("Е9: нито един локал няма crest.seats", () => {
    const hits = LOCALES.filter((loc) => "crest.seats" in DASHBOARD_LOCALES[loc]);
    expect(hits).toEqual([]);
  });

  it("Е9: никоя стойност в таблото не назовава „Agency 5“ или „Agency 10“", () => {
    const hits = LOCALES.flatMap((loc) =>
      Object.entries(DASHBOARD_LOCALES[loc]).filter(([, v]) => /Agency\s*(5|10)\b/.test(String(v))).map(([k]) => `${loc}:${k}`));
    expect(hits).toEqual([]);
  });

  it("Е9: английският FAQ premium.faq.multiServerA не твърди, че Agency плановете „remain valid“ / „keep working“", () => {
    const answer = DASHBOARD_LOCALES.en["premium.faq.multiServerA"];
    expect(answer).toBeTypeOf("string");
    expect(answer).not.toMatch(/remain\s+valid|keep\s+working|still\s+(?:valid|work)/i);
  });

  it("Е9: английският FAQ казва, че Agency е приключил и че местата са станали White-label", () => {
    const answer = DASHBOARD_LOCALES.en["premium.faq.multiServerA"];
    expect(answer).toMatch(/Agency/);
    expect(answer).toMatch(/ended/i);
    expect(answer).toMatch(/White-label/);
  });
});

describe(`Е8 — редът за безплатния грант (${GRANT_KEY}) е на всичките 8 езика на таблото`, () => {
  it("Е8: всеки от 8-те локала има ключа", () => {
    const missing = LOCALES.filter((loc) => typeof DASHBOARD_LOCALES[loc][GRANT_KEY] !== "string");
    expect(missing).toEqual([]);
    expect(LOCALES).toHaveLength(8);
  });

  it("Е8: във всеки локал текстът има {date} (синтаксисът на таблото — като {used}/{limit})", () => {
    const without = LOCALES.filter((loc) => !/\{date\}/.test(String(DASHBOARD_LOCALES[loc][GRANT_KEY] ?? "")));
    expect(without).toEqual([]);
  });

  it("Е8: във всеки локал текстът насочва към Discord за покупка (без натиск, но с ясна следваща стъпка)", () => {
    const without = LOCALES.filter((loc) => !/Discord/.test(String(DASHBOARD_LOCALES[loc][GRANT_KEY] ?? "")));
    expect(without).toEqual([]);
  });

  it("Е8: английският текст казва, че Agency планът е приключил", () => {
    expect(DASHBOARD_LOCALES.en[GRANT_KEY]).toMatch(/Free White-label until \{date\}/);
    expect(DASHBOARD_LOCALES.en[GRANT_KEY]).toMatch(/Agency plan has ended/i);
  });

  it("Е8: текстът е преведен на всеки неанглийски локал, не е копие на английския", () => {
    const en = DASHBOARD_LOCALES.en[GRANT_KEY];
    const copies = LOCALES.filter((loc) => loc !== "en" && DASHBOARD_LOCALES[loc][GRANT_KEY] === en);
    const missing = LOCALES.filter((loc) => loc !== "en" && typeof DASHBOARD_LOCALES[loc][GRANT_KEY] !== "string");
    expect(missing).toEqual([]);
    expect(copies).toEqual([]);
  });
});

describe("Ж4 — prerender.mjs и mobile-proof.mjs без Agency", () => {
  it("Ж4: prerender.mjs не назовава „Agency“ като план („White-label & Agency servers“)", () => {
    const text = rootCode("scripts", "prerender.mjs").replace(/Carbon Stealth Agency/g, "");
    expect(text).not.toMatch(/\bAgency\b/);
  });

  it("Ж4: mobile-proof.mjs няма фикстура с agency10 (нито agency5)", () => {
    expect(rootCode("scripts", "mobile-proof.mjs")).not.toMatch(/agency5|agency10/);
  });

  it("Ж4: mobile-proof.mjs не подава agencyCovered/agencySeats* в отговор на API", () => {
    expect(rootCode("scripts", "mobile-proof.mjs")).not.toMatch(/agencyCovered|agencySeat|agencyOwnedByMe/);
  });

  it("Ж4: mobile-proof.mjs има фикстура с грант в отговора на billing (grant вместо agency10)", () => {
    expect(rootCode("scripts", "mobile-proof.mjs")).toMatch(/\bgrant\s*:\s*\{/);
  });
});

// З2 — като marketingTruth.test.js: същият набор файлове (лендинг, маркетинг страници и данни,
// prerender, llms.txt), без index.html (там „Carbon Stealth Agency“ е марката).
describe("З2 — публичният сайт не казва „Agency“ като име на план", () => {
  const MARKETING_PAGES = readdirSync(join(SRC, "pages"))
    .filter((f) => /^(Feature|Compare|.*Guide|Landing|Commands).*\.jsx$/.test(f))
    .map((f) => srcCode("pages", f));
  const MARKETING_DATA = existsSync(join(SRC, "data"))
    ? readdirSync(join(SRC, "data")).filter((f) => /\.(js|jsx)$/.test(f)).map((f) => srcCode("data", f))
    : [];
  const PUBLIC_TEXT = [
    JSON.stringify(LANDING_TRANSLATIONS),
    srcCode("pages", "Login.jsx"),
    ...MARKETING_PAGES,
    ...MARKETING_DATA,
    rootCode("scripts", "prerender.mjs"),
    readFileSync(join(ROOT, "public", "llms.txt"), "utf8"),
  ].join("\n").replace(/Carbon Stealth Agency/g, "").replace(/No Agency/g, "")
    // Документацията (3.18.0) обяснява съдбата на старите планове: „For former Agency plans…“.
    // Това е историческо пояснение, не продажба на план.
    .replace(/former Agency plans/g, "");

  it("З2: в публичния текст няма „Agency“ като план (Agency, Agency 5, Agency 10, Agency servers)", () => {
    const hits = [...PUBLIC_TEXT.matchAll(/.{0,40}\bAgency\b.{0,40}/g)].map((m) => m[0]);
    expect(hits).toEqual([]);
  });

  it("З2: в публичния текст няма agency5/agency10", () => {
    expect(PUBLIC_TEXT).not.toMatch(/agency5|agency10/i);
  });
});

describe("Ж2/марка — позволеното остава (гард срещу прекомерно изтриване)", () => {
  it("Ж2: EulaPage 18.7 „No Agency“ (правен термин) остава", () => {
    expect(readFileSync(join(SRC, "pages", "EulaPage.jsx"), "utf8")).toMatch(/18\.7 No Agency/);
  });

  it("Ж2: index.html пази марката „Carbon Stealth Agency“", () => {
    expect(readFileSync(join(ROOT, "index.html"), "utf8")).toMatch(/Carbon Stealth Agency/);
  });
});
