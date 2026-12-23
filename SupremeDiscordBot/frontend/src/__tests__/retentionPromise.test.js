// frontend/src/__tests__/retentionPromise.test.js
// RT2 (финално ревю на 3.17.0, Разбивача): след K2 покупката пази избрания срок (по подразбиране
// 30 дни). Страниците, на които се купува, още обещаваха „Unlimited transcript retention“ —
// платилият сървър губеше транскриптите на 31-вия ден. Обещанието е „до 365 дни или без срок,
// по избор“, както във featurePages/docsPages. Тук се пазят всички повърхности за покупка.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(SRC, p), "utf8");
const LANGS = ["bg", "de", "en", "es", "fr", "it", "nl", "pl"];
// „Неограничено/безсрочно“ като ОБЕЩАНИЕ за срока (не „без срок (по избор)“).
const UNLIMITED_RETENTION = [
  /Unlimited transcript retention/i, /premium="Unlimited"/,
  /Неограничено съхранение/, /"Неограничено"\]/,
  /Unbegrenzte Transkript-Aufbewahrung/, /"Unbegrenzt"\]/,
  /Retención ilimitada/, /"Ilimitada"\]/,
  /Conservation illimitée/, /conservées sans limite"/, /"Illimitée"\]/,
  /Conservazione illimitata/, /conservate senza limiti"/, /"Illimitata"\]/,
  /Onbeperkte transcript/, /Onbeperkte transcriptiebewaring/, /"Onbeperkt"\]/,
  /Nieograniczone przechowywanie/, /Nielimitowane przechowywanie/, /"Bez limitu"\]/,
];

describe("RT2 — повърхностите за покупка не обещават безсрочно пазене по подразбиране", () => {
  const surfaces = {
    "pages/Login.jsx": read("pages/Login.jsx"),
    "i18n/landing.js": read("i18n/landing.js"),
    ...Object.fromEntries(LANGS.map((l) => [`i18n/dashboard/${l}.js`, read(`i18n/dashboard/${l}.js`)])),
  };

  it("нито едно „Unlimited transcript retention“ (и преводите му)", () => {
    const hits = [];
    for (const [file, src] of Object.entries(surfaces)) {
      for (const re of UNLIMITED_RETENTION) if (re.test(src)) hits.push(`${file}: ${re}`);
    }
    expect(hits).toEqual([]);
  });

  it("premium.feat.prem8 на 8-те езика казва 365 и избор", () => {
    for (const l of LANGS) {
      const line = surfaces[`i18n/dashboard/${l}.js`].split("\n").find((x) => x.includes('"premium.feat.prem8"'));
      expect(line, l).toMatch(/365/);
    }
  });

  it("таблицата за сравнение и картата на Premium (Login + 7 езика в landing) казват 365", () => {
    expect(surfaces["pages/Login.jsx"]).toMatch(/label="Transcript retention"\s+free="7, 14 or 30 days"\s+premium="Up to 365 days or no limit \(you choose\)"/);
    expect(surfaces["pages/Login.jsx"]).toContain('"Transcript retention up to 365 days or no limit (you choose)"');
    const landing = surfaces["i18n/landing.js"];
    expect((landing.match(/365/g) || []).length).toBeGreaterThanOrEqual(14); // ред в таблицата + точка в картата × 7 езика
  });
});
