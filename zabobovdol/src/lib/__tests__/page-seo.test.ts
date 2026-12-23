import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Главната фраза на всяка страница — както я пишат хората (автодовършването на
// Google, 22.12.2026). Google не ползва meta keywords, затова фразата трябва да е
// в заглавието и в H1, не само в списъка с ключови думи.
const PAGES: Record<string, { title: RegExp; h1: RegExp }> = {
  uslugi: { title: /телефони.*Бобов дол/i, h1: /телефони.*Бобов дол/i },
  "dezhurna-apteka": { title: /дежурна аптека.*Бобов дол/i, h1: /дежурна аптека.*Бобов дол/i },
  transport: { title: /автобус Бобов дол.*Дупница/i, h1: /автобус.*Бобов дол/i },
  novini: { title: /новини.*Бобов дол/i, h1: /новини.*Бобов дол/i },
  prekysvaniya: { title: /спиране на ток.*Бобов дол/i, h1: /спиране на ток.*Бобов дол/i },
  pomoshti: { title: /помощ за отопление.*Бобов дол/i, h1: /помощ за отопление/i },
  "danaci-srokove": { title: /местни данъци.*Бобов дол/i, h1: /местни данъци.*Бобов дол/i },
  evroto: { title: /обмяна на левове/i, h1: /обмяна на левове/i },
  izmami: { title: /телефонни измами/i, h1: /телефонни измами/i },
  ai: { title: /изкуствен интелект/i, h1: /изкуствен интелект/i },
  "kak-da": { title: /как да/i, h1: /как да/i },
  biznes: { title: /фирми.*Бобов дол/i, h1: /фирми.*Бобов дол/i },
  obyavi: { title: /обяви.*Бобов дол/i, h1: /обяви.*Бобов дол/i },
  sabitiya: { title: /събития.*Бобов дол/i, h1: /събития.*Бобов дол/i },
  "imen-den": { title: /имен ден днес/i, h1: /имен ден днес/i },
  grada: { title: /Бобов дол.*население/i, h1: /Бобов дол/i },
  istoriya: { title: /история на Бобов дол/i, h1: /история на Бобов дол/i },
  signali: { title: /сигнал.*Бобов дол/i, h1: /сигнал.*Бобов дол/i },
  pomeni: { title: /некролози.*Бобов дол/i, h1: /некролози.*Бобов дол/i },
  "grafik-smetosabirane": { title: /сметосъбиране.*Бобов дол/i, h1: /сметосъбиране.*Бобов дол/i },
  prozrachnost: { title: /обществени поръчки.*Бобов дол/i, h1: /Бобов дол/i },
};

function read(p: string) {
  const s = readFileSync(join(process.cwd(), "src", "app", p, "page.tsx"), "utf8");
  // Само метаданните: от първото „buildMetadata({“ с адреса на страницата.
  const at = s.indexOf(`path: "/${p}"`);
  const start = Math.max(0, s.lastIndexOf("buildMetadata({", at));
  const block = at < 0 ? "" : s.slice(start, at + s.slice(at).search(/\}\)[;,)]/));
  const constant = (name: string) => new RegExp(`const ${name}(?::[^=]+)? =\\s*"([^"]*)"`).exec(s)?.[1] ?? "";
  const field = (k: string) => {
    const lit = new RegExp(`${k}:\\s*"([^"]*)"`).exec(block)?.[1];
    const ref = new RegExp(`${k}:\\s*([A-Z_]+)\\b`).exec(block)?.[1];
    return (lit ?? (ref ? constant(ref) : "")).replace(/\u00a0/g, " ");
  };
  // Някои страници държат списъка до buildMetadata(…), не вътре в него.
  const kwBlock = /keywords:\s*\[([^\]]*)\]/.exec(at < 0 ? "" : s.slice(start, start + 3000))?.[1] ?? /const KEYWORDS[^=]*=\s*\[([^\]]*)\]/.exec(s)?.[1] ?? "";
  // Само самият таг (до трохите) — иначе минава и заглавие на следващ компонент.
  const hero = /<PageHero\b([\s\S]*?)\bcrumbs=/.exec(s)?.[1] ?? "";
  return {
    title: field("title"),
    description: field("description"),
    keywords: [...kwBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]),
    h1: (/title="([^"]*)"/.exec(hero)?.[1] ?? "").replace(/\u00a0/g, " "),
  };
}

for (const [p, want] of Object.entries(PAGES)) {
  test(`/${p}: главната фраза е в заглавието и H1; дължините се побират в резултатите`, () => {
    const m = read(p);
    assert.match(m.title, want.title);
    assert.match(m.h1, want.h1);
    assert.ok(m.title.length <= 60, `заглавие ${m.title.length} знака: ${m.title}`);
    assert.ok(m.description.length >= 90 && m.description.length <= 158, `описание ${m.description.length} знака: ${m.description}`);
    assert.ok(m.keywords.length >= 6, `ключови думи: ${m.keywords.length}`);
    assert.ok(m.keywords.includes("Carbon Stealth"), "липсва „Carbon Stealth“ (правило на репото)");
    assert.equal(new Set(m.keywords.map((k) => k.toLowerCase())).size, m.keywords.length, "повторена ключова дума");
    assert.doesNotMatch(m.title, /Carbon Stealth/, "марката не е за заглавието");
  });
}

test("заглавията и описанията на разделите са различни", () => {
  const all = Object.keys(PAGES).map(read);
  assert.equal(new Set(all.map((m) => m.title)).size, all.length);
  assert.equal(new Set(all.map((m) => m.description)).size, all.length);
});
