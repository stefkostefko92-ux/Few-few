// frontend/src/__tests__/tos3251.test.js
// 3.25.1 — правилата на Discord и нашите документи (docs/TOS_3251_SPEC.md). Номерът на критерия е в името на теста.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { DASHBOARD_LOCALES } from "../i18n/dashboard/all.js";
import { LANDING_UI } from "../i18n/landingUi.js";
import { DPA_MD } from "../data/dpaText.js";
import { parseLegal, inlineLegal, legalToHtml } from "../lib/legalMarkdown.js";
import DpaPage from "../pages/DpaPage.jsx";
import AccountErased, { erasedText } from "../components/AccountErased.jsx";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = join(SRC, "..", "..");
const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");
const page = (f) => read("frontend/src/pages", f)
  .replace(/\{" "\}/g, " ").replace(/<[^>]+>/g, "").replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ");
const part = (text, from, to) => {
  const a = text.indexOf(from);
  expect(a, `липсва „${from}“`).toBeGreaterThan(-1);
  const b = text.indexOf(to, a + from.length);
  expect(b, `липсва „${to}“`).toBeGreaterThan(-1);
  return text.slice(a, b);
};
// Заглавията на разделите стоят в `title="…"`, затова за границите се чете суровият файл.
const sec = (f, n) => {
  const raw = read("frontend/src/pages", f);
  const a = raw.indexOf(`<S title="${n}. `);
  expect(a, `${f}: няма раздел ${n}`).toBeGreaterThan(-1);
  const b = raw.indexOf("<S title=", a + 5);
  return raw.slice(a, b === -1 ? undefined : b).replace(/\{" "\}/g, " ").replace(/&apos;/g, "'").replace(/\s+/g, " ");
};
const plain = (s) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");

describe("ТС5 — публичната страница /dpa", () => {
  it("ТС5.1: копието в таблото е дословно legal/DPA.md", () => {
    expect(DPA_MD === read("legal/DPA.md"), "пусни: node frontend/scripts/sync-dpa.mjs").toBe(true);
  });

  it("ТС5.1: страницата показва целия договор — всяко заглавие, ред от таблицата и точка", () => {
    const text = renderToStaticMarkup(DpaPage()).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
    const squash = (s) => s.replace(/\s+/g, "");
    const blocks = parseLegal(DPA_MD);
    expect(blocks.filter((b) => b.type === "h2").length).toBeGreaterThanOrEqual(13);
    expect(blocks.some((b) => b.type === "table")).toBe(true);
    const strings = blocks.flatMap((b) => (b.type === "table" ? [...b.head, ...b.rows.flat()] : b.items || (b.text ? [b.text] : [])));
    for (const s of strings) {
      const want = inlineLegal(s).map((t) => t.value).join("");
      expect(squash(text), want.slice(0, 80)).toContain(squash(want));
    }
    expect(text, "суров markdown на екрана").not.toMatch(/\*\*|\|---|^#+ /);
  });

  it("ТС5.1: разметката не пуска HTML от текста", () => {
    expect(legalToHtml('# <img src=x onerror="1">\n\nA **b** `c<d>`')).toBe('<h1>&lt;img src=x onerror=&quot;1&quot;&gt;</h1><p>A <strong>b</strong> <code>c&lt;d&gt;</code></p>');
  });

  it("ТС5.2: маршрут, снимка, sitemap, robots, llms, футъри, „Поверителност и данни“", () => {
    expect(read("frontend/src/App.jsx")).toContain('path="/dpa"');
    const pre = read("frontend/scripts/prerender.mjs");
    expect(pre).toContain('"/dpa":');
    expect(pre).toMatch(/legalToHtml\(DPA_MD\)/);
    expect(read("frontend/public/sitemap.xml")).toContain("<loc>https://supremebot.carbonstealth.eu/dpa</loc>");
    expect(read("frontend/public/robots.txt")).toMatch(/^Allow: \/dpa$/m);
    expect(read("frontend/public/llms.txt")).toContain("https://supremebot.carbonstealth.eu/dpa");
    for (const f of ["components/LandingParts.jsx", "components/Layout.jsx", "pages/PrivacySettingsPage.jsx"]) {
      expect(read("frontend/src", f), f).toContain('href="/dpa"');
    }
    for (const [l, ui] of Object.entries(LANDING_UI)) expect(ui.footer.dpa, l).toBeTruthy();
    for (const [l, d] of Object.entries(DASHBOARD_LOCALES)) { expect(d["footer.dpa"], l).toBeTruthy(); expect(d["privacy.dpa"], l).toBeTruthy(); }
  });

  it("ТС5.3: Terms §8 и §17, EULA §9 и Политиката сочат към /dpa; DPA е част от Terms", () => {
    for (const s of [sec("TermsPage.jsx", 8), sec("EulaPage.jsx", 9), read("frontend/src/pages/PrivacyPage.jsx")]) expect(s).toContain('href="/dpa"');
    expect(sec("TermsPage.jsx", 8)).toMatch(/is part of these Terms/);
    expect(plain(sec("TermsPage.jsx", 17))).toMatch(/EULA.*Data Processing Agreement.*On data protection, the Data Processing Agreement prevails/);
    for (const f of ["TermsPage.jsx", "EulaPage.jsx", "PrivacyPage.jsx"]) expect(page(f), f).not.toMatch(/upon request, we will provide a Data Processing|DPA\) available (up)?on request/i);
  });
});

describe("ТС6 — Terms", () => {
  it("§5: магазинът и продавачът", () => {
    const s = plain(sec("TermsPage.jsx", 5));
    expect(s).toMatch(/Until our Discord store is open, no paid plan can be bought/);
    expect(s).toMatch(/Discord Netherlands BV/);
    expect(plain(sec("EulaPage.jsx", 7))).toMatch(/Until our Discord store is open, no paid plan can be bought/);
    expect(plain(sec("EulaPage.jsx", 7))).toMatch(/Discord Netherlands BV/);
  });
  it("§6: какво пише самият Discord за правото на отказ — като негово твърдение, без наша оценка", () => {
    expect(plain(sec("TermsPage.jsx", 6))).toMatch(/Discord's Paid Services Terms state that .* European Union.* lose the statutory right to withdraw/);
  });
  it("§7: забрана за чувствителни данни през форми и тикети (Policy 16)", () => {
    const s = plain(sec("TermsPage.jsx", 7));
    for (const re of [/health/i, /payment card|financial/i, /passwords/i, /government/i, /forms/i, /tickets/i]) expect(s, String(re)).toMatch(re);
  });
  it("§14 и §17: самообслужване, абонаментът не спира сам, Discord не е страна", () => {
    const s14 = plain(sec("TermsPage.jsx", 14));
    expect(s14).toContain("/privacy delete");
    expect(s14).toMatch(/does not cancel a paid subscription/);
    const s17 = plain(sec("TermsPage.jsx", 17));
    expect(s17).toMatch(/solely between you and us/);
    expect(s17).toMatch(/not affiliated with, endorsed or sponsored by Discord/);
  });
  it("законът е ЗПЦСЦУПС", () => expect(sec("TermsPage.jsx", 11)).toContain("ЗПЦСЦУПС"));
});

describe("ТС6 — EULA", () => {
  it("§9 и §15: таблото трие самоличността; 30-те дни са от махането на бота; абонаментът не пречи", () => {
    const s9 = plain(sec("EulaPage.jsx", 9));
    expect(s9).toMatch(/from the dashboard \(Privacy settings\)\. This erases your identity data, game progress, poll votes, giveaway entries and temporary roles/);
    expect(s9).toMatch(/Article 33\(2\)/);
    const s15 = plain(sec("EulaPage.jsx", 15));
    expect(s15).toMatch(/30 days after the bot is removed/);
    expect(s15).not.toMatch(/30 days following termination/);
    expect(s15).toMatch(/does not cancel a paid subscription/);
  });
  it("без вътрешен порт; §10 сочи списъка на подизпълнителите", () => {
    expect(page("EulaPage.jsx")).not.toMatch(/port 3000/);
    expect(plain(sec("EulaPage.jsx", 10))).toMatch(/Section 5 of the Privacy Policy/);
  });
});

describe("ТС2/ТС6 — Privacy и Cookies", () => {
  const p = page("PrivacyPage.jsx");
  it("ТС2.2: анкети, томболи и броячи на форми, с това какво става с тях", () => {
    const at = p.indexOf("Polls, giveaways and form limits");
    expect(at).toBeGreaterThan(-1);
    const row = p.slice(at, at + 900);
    for (const re of [/Discord user ID/, /voted/, /giveaways you entered or won/, /how many times/, /30 days after the bot is removed/, /\/privacy delete/]) expect(row, String(re)).toMatch(re);
  });
  it("ТС2.3: адрес, ЕИК, КЗЛД, източник на данните, местене, top.gg", () => {
    expect(plain(sec("PrivacyPage.jsx", 1))).toMatch(/208725180/);
    expect(plain(sec("PrivacyPage.jsx", 1))).toMatch(/Samuil 3/);
    expect(p).toMatch(/Commission for Personal Data Protection \(КЗЛД\)/);
    expect(p).toMatch(/We receive this data from Discord, from you and from the operators of the servers you use/);
    expect(p).toMatch(/roles with access to the new category then see the ticket and its history/);
    expect(p).toMatch(/top\.gg/);
  });
  it("ТС1.1: изтриването не чака края на абонамента", () => {
    expect(p).not.toMatch(/Erasure is refused while a paid subscription/);
    expect(p).toMatch(/Erasure does not cancel a paid subscription/);
  });
  it("възрастта е 14, както в Terms", () => {
    const s = plain(sec("PrivacyPage.jsx", 9));
    expect(s).toMatch(/not directed at children under 14/);
    expect(s).not.toMatch(/under 13/);
  });
  it("Cookies: два записа в браузъра и нищо друго", () => {
    const c = page("CookiesPage.jsx");
    expect(c).toContain("supreme-bot-cookie-consent");
    expect(c).toContain("supreme-nav-collapsed");
    expect(c).not.toMatch(/exactly one/);
    // Гейт за бъдещето: всеки ключ, който кодът записва в localStorage, е назован в политиката.
    const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === "__tests__" ? [] : e.isDirectory() ? files(join(d, e.name)) : /\.jsx?$/.test(e.name) ? [join(d, e.name)] : []));
    const keys = new Set();
    for (const f of files(SRC)) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/localStorage\.setItem\(\s*(?:"([^"]+)"|([A-Z_a-z]+))/g)) {
        keys.add(m[1] || src.match(new RegExp(`${m[2]}\\s*=\\s*"([^"]+)"`))?.[1] || `${f}: ${m[2]}`);
      }
    }
    expect([...keys].filter((k) => !c.includes(k))).toEqual([]);
  });
});

describe("ТС1.5/ТС1.6 — таблото", () => {
  it("на 8-те езика: изтриването не спира абонамента (Discord и старият Stripe са назовани)", () => {
    for (const [l, d] of Object.entries(DASHBOARD_LOCALES)) {
      expect(d["privacy.cancelFirst"], l).toBeUndefined();
      expect(d["privacy.subscriptionStays"], l).toMatch(/Discord/);
      expect(d["privacy.subscriptionStays"], l).toMatch(/Stripe/);
      expect(d["privacy.deletedStillBilled"], l).toMatch(/Discord/);
    }
    expect(DASHBOARD_LOCALES.en["privacy.subscriptionStays"]).toMatch(/does not cancel a paid subscription/);
    const src = read("frontend/src/pages/PrivacySettingsPage.jsx");
    expect(src).toContain('t("privacy.subscriptionStays")');
    expect(src).toMatch(/erasedText\(data\?\.activeSubscriptions, t\)/);
  });
  it("ТС1.6 (ревю): след изтриване с платен план (или непроверен) остава само съобщението и изход към началото", () => {
    for (const [l, d] of Object.entries(DASHBOARD_LOCALES)) {
      const t = (k) => { expect(d[k], `${l}: ${k}`).toBeTruthy(); return d[k]; };
      expect(erasedText(0, t), l).toBeNull();
      expect(erasedText(2, t), l).toBe(d["privacy.deletedStillBilled"]);
      for (const unknown of [null, undefined]) {
        expect(erasedText(unknown, t), l).toContain(d["privacy.deletedUnchecked"]);
        expect(erasedText(unknown, t), l).toContain(d["privacy.subscriptionStays"]);
      }
      const html = renderToStaticMarkup(AccountErased({ text: erasedText(1, t), t }));
      expect(html, l).toMatch(/role="status"/);
      expect(html, l).toMatch(/<a href="\/"/);
      expect(html, l).not.toMatch(/<button|<input/);
    }
    // Екранът замества цялата страница: иначе съобщението остава над видимата част, а бутоните под него дават 401.
    expect(read("frontend/src/pages/PrivacySettingsPage.jsx")).toMatch(/if \(erased\) return <AccountErased/);
  });
});

describe("ТС3/ТС4 — токен и цени", () => {
  it("ТС3.1: страниците не карат човека да пише токен в команда", () => {
    for (const f of ["data/docsPages.js", "data/featurePages.js", "data/commandsCatalog.js"]) {
      const s = read("frontend/src", f);
      expect(s, f).not.toMatch(/custombot <token>|custombot` with the token|token with \/premium custombot/);
    }
    expect(read("README.md")).not.toMatch(/custombot <token>/);
  });
  it("ТС4.2: никоя публична страница не обещава фиксирана цена с включен ДДС", () => {
    const files = ["frontend/src/data/featurePages.js", "frontend/src/data/docsPages.js", "frontend/src/data/landingFaqEn.js", "frontend/src/pages/FeaturePage.jsx", "frontend/src/pages/Login.jsx",
      "frontend/src/pages/LandingLocalized.jsx", "frontend/src/i18n/landing.js", "frontend/public/llms.txt", "frontend/scripts/prerender.mjs", "frontend/index.html"];
    const promise = /VAT[ -]inclu|EUR, VAT|включен ДДС|EUR inkl\. MwSt|IVA incluido|EUR, TVA incluse|EUR, IVA inclusa|EUR incl\. btw|EUR z VAT/i;
    const bad = files.flatMap((f) => read(f).split("\n").map((l, i) => [f, i + 1, l]).filter(([, , l]) => !/^\s*\/\//.test(l) && promise.test(l)).map(([a, b, l]) => `${a}:${b} ${l.match(promise)[0]}`));
    expect(bad, bad.join("\n")).toEqual([]);
  });
});

describe("ТС7.4 — не сме свързани с Discord", () => {
  it("на 8-те езика във футъра на сайта и на таблото", () => {
    for (const [l, ui] of Object.entries(LANDING_UI)) expect(ui.footer.independent, l).toMatch(/Discord/);
    for (const [l, d] of Object.entries(DASHBOARD_LOCALES)) expect(d["footer.independent"], l).toMatch(/Discord/);
    expect(read("frontend/src/components/LandingParts.jsx")).toContain("{ui.independent}");
    expect(read("frontend/src/components/Layout.jsx")).toContain('t("footer.independent")');
    expect(read("frontend/scripts/prerender.mjs")).toMatch(/not affiliated with/);
  });
});
