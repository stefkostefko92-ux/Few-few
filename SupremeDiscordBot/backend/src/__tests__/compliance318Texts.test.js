// backend/src/__tests__/compliance318Texts.test.js
// 3.18.0 · К18 (+К17.4/К17.5, К18.10) — текстове: правни документи, док-ове, коментар в billing.js,
// каталозите на командите (docs/AGENCY_REMOVAL_SPEC.md, раздел К).
//
// Текстовете се пазят с ФАКТИ и ЗАБРАНЕНИ ФРАЗИ, не с цели изречения: поправка на формулировката
// не чупи теста, а връщане на невярното твърдение го чупи. Коментарите/маркерите се махат преди
// съпоставяне там, където файлът е код или YAML (коментар „махнахме X“ не е гейт).
//
// Страниците на таблото (Privacy/EULA/Terms), nginx и ключовете в 8-те езика са в
// frontend/src/__tests__/compliance318.test.js.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");

/** Всички текстови файлове под папка; без тестове, node_modules, dist и CHANGELOG. */
function walk(dir, exts) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return ["__tests__", "node_modules", "dist"].includes(name) ? [] : walk(p, exts);
    if (/^CHANGELOG/i.test(name)) return [];
    return exts.some((e) => name.endsWith(e)) ? [p] : [];
  });
}
const TEXT_EXTS = [".js", ".jsx", ".mjs", ".md", ".json"];
const sources = (roots) => roots.flatMap((r) => walk(join(ROOT, r), TEXT_EXTS));
const hits = (files, re) => files.filter((f) => re.test(readFileSync(f, "utf8"))).map((f) => relative(ROOT, f));

// Една и съща фраза на английски и в 7-те превода на таблото (виж i18n/dashboard/*.js).
const NON_IDENTIFYING =
  /non[- ]?identif|nicht[- ]identifizier|no[- ]identificativ|niet-identificer|nieidentyfikuj|неидентифицира/i;
const NO_LONGER_LINKABLE =
  /no longer linkable|nicht mehr mit einem aktiven Konto verknüpft|ya no vinculables|ne peuvent plus être reliées|non più collegabili|niet langer koppelbaar|nie można już powiązać|вече несвързваеми/i;
const ART_17_3 =
  /permitted limitation|zulässige Einschränkung|limitación permitida|limitation autorisée|limitazione consentita|toegestane beperking|dopuszczalne ograniczenie|допустимо ограничение/i;

const ALL_TEXT_ROOTS = ["frontend/src", "bot/src", "backend/src", "legal"];

describe("К18.1 — без „non-identifying“ и преводите му", () => {
  it("К18.1: нито един файл в frontend/src, bot/src, backend/src, legal/ не казва „non-identifying“ (или превод)", () => {
    expect(hits(sources(ALL_TEXT_ROOTS), NON_IDENTIFYING)).toEqual([]);
  });

  it("К18.1: нито един файл не казва „no longer linkable“ (или превод)", () => {
    expect(hits(sources(ALL_TEXT_ROOTS), NO_LONGER_LINKABLE)).toEqual([]);
  });

  it("К18.1: нито един файл не казва „permitted limitation under Article 17(3)“ (или превод)", () => {
    expect(hits(sources(ALL_TEXT_ROOTS), ART_17_3)).toEqual([]);
  });
});

describe("К18.6 — никой текст не праща човек към /api/gdpr/*", () => {
  it("К18.6: legal/, frontend/src и bot/src не съдържат „/api/gdpr“", () => {
    expect(hits(sources(["legal", "frontend/src", "bot/src"]), /\/api\/gdpr/)).toEqual([]);
  });

  it("К18.6: DPA 6.1 пази пътя в Discord (`/privacy delete`) и сочи таблото", () => {
    const dpa = read("legal", "DPA.md");
    const s61 = dpa.slice(dpa.indexOf("6.1 "), dpa.indexOf("6.2 "));
    expect(s61).toContain("/privacy delete");
    expect(s61).toMatch(/dashboard/i);
  });
});

// ── Каталозите на командите: 3 копия + 14 превода ───────────────────────────
const BASE_CATALOGS = [
  "bot/src/utils/commandsCatalog.js",
  "backend/src/data/commandsCatalog.js",
  "frontend/src/data/commandsCatalog.js",
];
const LANGS = ["bg", "de", "es", "fr", "it", "nl", "pl"];
const TWO_BUTTONS = {
  en: /two buttons/i,
  bg: /два бутона/i,
  de: /zwei (Schaltflächen|Buttons)/i,
  es: /dos botones/i,
  fr: /deux boutons/i,
  it: /due pulsanti/i,
  nl: /twee knoppen/i,
  pl: /dwa przyciski/i,
};
const STR = String.raw`"((?:[^"\\]|\\.)*)"`;
const baseDelete = (file) => {
  const m = new RegExp(String.raw`name:\s*"/privacy delete"[\s\S]*?description:\s*` + STR).exec(read(file));
  expect(m, `${file}: няма запис „/privacy delete“`).not.toBeNull();
  return m[1];
};
const l10nDelete = (file) => {
  const m = new RegExp(String.raw`"/privacy delete":\s*` + STR).exec(read(file));
  expect(m, `${file}: няма превод на „/privacy delete“`).not.toBeNull();
  return m[1];
};

describe("К18.6 — `/privacy delete` в каталога на командите", () => {
  it.each(BASE_CATALOGS)("К18.6: %s — без имейл за пълно изтриване, описва двата бутона", (file) => {
    const d = baseDelete(file);
    expect(d).not.toMatch(/@carbonstealth\.eu/i);
    expect(d).toMatch(TWO_BUTTONS.en);
  });

  const L10N = LANGS.flatMap((l) => [
    [`bot/src/utils/commandsCatalogL10n/${l}.js`, l],
    [`frontend/src/i18n/commandsCatalog/${l}.js`, l],
  ]);
  it.each(L10N)("К18.6: %s — без имейл, описва двата бутона", (file, lang) => {
    const d = l10nDelete(file);
    expect(d).not.toMatch(/@carbonstealth\.eu/i);
    expect(d).toMatch(TWO_BUTTONS[lang]);
  });
});

// ── LG5 (финално ревю на 3.18.0): `/privacy delete` казва, че белият бот на притежаваните
// сървъри спира — dsr.js (К16.2) трие токена, името и аватара му; таблото вече го казва.
const WHITE_LABEL_STOPS = {
  en: /For servers you own, it also erases the custom bot token, name and avatar — the white-label bot stops\./,
  bg: /персонализирания бот/,
  de: /des eigenen Bots/,
  es: /bot personalizado/,
  fr: /bot personnalisé/,
  it: /bot personalizzato/,
  nl: /aangepaste bot/,
  pl: /niestandardowego bota/,
};

describe("LG5 — `/privacy delete` в каталога казва, че белият бот спира", () => {
  it.each(BASE_CATALOGS)("LG5: %s — изречението за белия бот", (file) => {
    expect(baseDelete(file)).toMatch(WHITE_LABEL_STOPS.en);
  });

  const L10N = LANGS.flatMap((l) => [
    [`bot/src/utils/commandsCatalogL10n/${l}.js`, l],
    [`frontend/src/i18n/commandsCatalog/${l}.js`, l],
  ]);
  it.each(L10N)("LG5: %s — преводът назовава бота с ваше име", (file, lang) => {
    expect(l10nDelete(file)).toMatch(WHITE_LABEL_STOPS[lang]);
  });
});

// ── KD (финално ревю на 3.18.0): един текст за платежните записи в таблото и в бота ──────
// Същото изречение слага Летописецът и в политиката (PrivacyPage.jsx) — там го пази неговият тест.
const BILLING_SENTENCE =
  "Billing records are not deleted automatically: we keep them for at least 7 years, as accounting law requires. For former Agency plans, the invoices are kept in our Stripe account, not in Supreme's database.";

describe("KD — платежните записи: един и същ текст в таблото и в `/privacy delete`", () => {
  it("KD: frontend/src/i18n/dashboard/en.js (privacy.retainedBody) носи изречението дословно", () => {
    expect(read("frontend", "src", "i18n", "dashboard", "en.js")).toContain(BILLING_SENTENCE);
  });

  it("KD: bot/src/commands/privacy.js носи изречението дословно и вече не казва „kept as the law requires“", () => {
    const src = read("bot", "src", "commands", "privacy.js").replace(/"\s*\+\s*"/g, "");
    expect(src).toContain(BILLING_SENTENCE);
    expect(src).not.toMatch(/Payment records are kept as the law requires/);
  });

  it("KD: en.js вече не казва „7 years under EU tax law“", () => {
    expect(read("frontend", "src", "i18n", "dashboard", "en.js")).not.toMatch(/7 years under EU tax law/);
  });
});

// ── legal/breach-procedure.md ───────────────────────────────────────────────
describe("К18.7 — известието към Discord важи на всяко ниво", () => {
  const doc = read("legal", "breach-procedure.md");

  it("К18.7: стъпката „Discord notification“ казва, че важи на всяко ниво (при засегнати API данни)", () => {
    const i = doc.indexOf("Discord notification");
    expect(i, "стъпката „Discord notification“ липсва").toBeGreaterThan(-1);
    const step = doc.slice(i, doc.indexOf("### Phase 4", i));
    expect(step).toMatch(/at every tier|at any tier|on every tier|at all tiers|regardless of (the )?(severity )?tier/i);
    expect(step).toMatch(/API Data/);
  });

  it("К18.7: „no external involvement“ за Tier 3/4 не оставя Discord извън обхвата", () => {
    const line = doc.split("\n").find((l) => /^\s*-\s*Tier 3\/4:/.test(l));
    expect(line, "редът за Tier 3/4 в Phase 1").toBeTruthy();
    // Или фразата е махната, или към нея стои изключението за Discord: във всеки случай редът казва „Discord“.
    expect(line).toMatch(/Discord/);
  });
});

// ── legal/ROPA.md ───────────────────────────────────────────────────────────
describe("К18.8 — ROPA", () => {
  const ropa = read("legal", "ROPA.md");
  const activity = (n) =>
    ropa.split(/^(?=## )/m).find((c) => new RegExp(`^## Processing Activity ${n}\\b`).test(c)) ?? "";

  it("К18.8: няма „30 days grace“ и „resolved + 90 days“ (срокове, които кодът не налага)", () => {
    expect(ropa).not.toMatch(/grace period|30 days grace/i);
    expect(ropa).not.toMatch(/resolved \+ 90 days|after case resolution/i);
  });

  it("К18.8: всеки срок цитира кода, който го налага, или казва „no automatic deletion“", () => {
    const rows = ropa.split("\n").filter((l) => /^\| \*\*Retention period\*\* \|/.test(l));
    expect(rows.length).toBeGreaterThanOrEqual(21);
    const NOT_A_TERM = /not stored|not applicable|^\|\s*\*\*Retention period\*\*\s*\|\s*None\b/i;
    const CITES = /`[^`\n]*\.(js|mjs|ts|prisma)\b[^`\n]*`|`[A-Z][A-Z0-9_]{5,}`|no automatic deletion/i;
    const bad = rows.filter((r) => !NOT_A_TERM.test(r) && !CITES.test(r)).map((r) => r.slice(0, 110));
    expect(bad).toEqual([]);
  });

  it("К18.8: нова дейност 22 — логове на заявките и броячи (IP, време, метод, път, статус; 30 MB; Redis)", () => {
    const a = activity(22);
    expect(a, "няма „Processing Activity 22“").not.toBe("");
    expect(a).toMatch(/log/i);
    expect(a).toMatch(/\bIP\b/);
    expect(a).toMatch(/method/i);
    expect(a).toMatch(/\bpath\b/i);
    expect(a).toMatch(/status/i);
    expect(a).toMatch(/30\s*MB/);
    expect(a).toMatch(/Redis/);
    expect(a).toMatch(/counter/i);
  });

  it("К18.8: дейност 22 не твърди, че се пазят браузърът и препращачът", () => {
    const a = activity(22);
    expect(a).not.toBe("");
    // Споменаването е позволено само като „не се пази“.
    for (const m of a.matchAll(/[^|.\n]*(user[- ]agent|referr?er)[^|.\n]*/gi)) {
      expect(m[0], "браузър/препращач в ROPA").toMatch(/\b(not|no|without|never)\b/i);
    }
  });

  it("К18.8: редът за имейла (К17) — Brevo и служебните известия са в ROPA", () => {
    expect(ropa).toMatch(/Brevo/);
    const a1 = activity(1);
    expect(a1).toMatch(/e-?mail/i);
    expect(a1).toMatch(/service notice|notices?\b/i);
  });

  it("К18.2: дейност 16 (уебкуки) носи Discord ID-тата и казва, че получателят не е наш подизпълнител и може да е извън ЕС", () => {
    const a = activity(16);
    expect(a).not.toBe("");
    expect(a).toMatch(/Discord (user )?IDs?/i);
    expect(a).toMatch(/not (a |our |Supreme Bot's )?sub-?processors?/i);
    expect(a).toMatch(/outside (the )?(EU|EEA)/i);
  });
});

// ── legal/DPA.md (К17.5, К18.10) ────────────────────────────────────────────
describe("К17.5 / К18.10 — DPA", () => {
  const dpa = read("legal", "DPA.md");

  it("LR1: Brevo е в 4.2 и се ползва от деня, в който е зададен ключът за e-mail (не „planned“)", () => {
    const s42 = dpa.slice(dpa.indexOf("\n4.2 "), dpa.indexOf("\n4.3 "));
    const row = s42.split("\n").find((l) => /Brevo/.test(l));
    expect(row, "Brevo липсва в таблицата на 4.2").toBeTruthy();
    expect(row).not.toMatch(/planned/i);
    expect(row).toMatch(/from the day the e-?mail key is set/i);
    expect(row).toMatch(/not before 3\.18\.0/i);
    expect(row).toMatch(/France|FR\b|Sendinblue/);
    expect(row).toMatch(/any open and click statistics are anonymised/i);
  });

  it("RT3-2: Brevo — каноничното правило за проследяването; „tracking is off“ не остава (DPA 4.3, ROPA)", () => {
    expect(dpa).toMatch(/any open and click statistics are anonymised/i);
    expect(dpa).toMatch(/asks Brevo to disable tracking for the account and checks a test email\./); // 3.25.1: DPA е публичен договор — без пътища от репото
    expect(dpa).not.toMatch(/tracking is off|switched off in the account/i);
    const ropa = read("legal", "ROPA.md");
    expect(ropa).toMatch(/any open and click statistics are anonymised/i);
    expect(ropa).not.toMatch(/tracking is off|switched off in the account/i);
  });

  it("LR2: бележката за версията 1.6 — в сила от деня на пускане, 30 дни за следващите промени", () => {
    const v16 = dpa.split("\n").find((l) => /^- \*\*1\.6\*\*/.test(l)); // 3.25.1: версиите са в „Version history“
    expect(v16).toBeTruthy();
    expect(v16).toMatch(/in force from the day 3\.18\.0 is released/i);
    expect(v16).not.toMatch(/no active customers/i); // 3.25.1: DPA е публичен — без вътрешни бележки
    expect(v16).toMatch(/30-day notice under 12\.3 and 4\.3 applies to later changes/i);
    expect(v16).not.toMatch(/planned/i);
  });

  it("LR12: при пробив известието е до регистрирания администраторски e-mail на Клиента (DPA 7.3)", () => {
    const bp = read("legal", "breach-procedure.md");
    expect(bp).toMatch(/registered admin(istrator)? e-?mail of the Customer \(DPA 7\.3\)/i);
    expect(bp).not.toMatch(/designated DPA contact/i);
  });

  it("К17.4: имейлът служи само за известия (подизпълнители, инциденти, съществени промени) — без маркетинг", () => {
    expect(dpa).toMatch(/Brevo/);
    expect(dpa).toMatch(/no marketing|not (be )?used for marketing|without marketing/i);
  });
});

describe("К18.10 — известието от NOTICE_3.18.0.md", () => {
  const notice = read("docs", "NOTICE_3.18.0.md");
  it("К18.10: промените в EULA и Terms влизат в известието с поне 14 дни", () => {
    expect(notice).toMatch(/EULA и Terms[\s\S]{0,400}14 дни/);
  });
  it("К18.10: промените в DPA (имейл, Brevo, срокове) са с 30 дни и са за юриста", () => {
    expect(notice).toMatch(/\*\*DPA\*\*[\s\S]{0,400}30 дни/);
  });
  it("LR3: гейт само за четене преди пускане сочи RELEASE-3.18.0.md §1.1; >0 отменя „без предизвестие“", () => {
    expect(notice).toContain("RELEASE-3.18.0.md §1.1");
    expect(notice).toMatch(/isPremium/);
    expect(notice).toMatch(/planSource/);
    expect(notice).toMatch(/потребители с вход/);
    expect(notice).toMatch(/> ?0[\s\S]{0,200}без предизвестие[\s\S]{0,60}отпада/);
    // 14-дневното чакане вече не е условие за деплой
    expect(notice).not.toMatch(/Terms §16[\s\S]{0,80}условие за деплой/);
    expect(notice).not.toMatch(/(?<!не)пипнати/);
    expect(notice).toMatch(/непипнати/);
  });
  it("LR5/LR6: шаблоните казват „в сила от [ДАТА, поне 14 дни…]“, „поне 30 дни“ и Brevo „започва, когато се включи e-mail“; въпросите към юриста са затворени", () => {
    expect(notice).toMatch(/в сила от \[ДАТА, поне 14 дни след това известие\]/);
    expect(notice).toMatch(/at least 30 days after this notice/);
    expect(notice).toMatch(/Brevo starts when e-?mail is switched on/);
    const q = notice.slice(notice.indexOf("## Въпроси към юриста"));
    const items = q.split("\n").filter((l) => l.startsWith("- "));
    expect(items.length).toBeGreaterThan(0);
    for (const l of items) expect(l, l).toMatch(/\(да\/не\)/);
    expect(q).toMatch(/Terms §10/);
  });
});

// ── docs + коментар в billing.js (К18.9) ────────────────────────────────────
// Коментарите/маркерите на `//` се махат и интервалите се сгъват, за да се хване фразата и през нов ред.
const normalize = (s) => s.replace(/^\s*\/\/ ?/gm, "").replace(/\s+/g, " ");
const PARITY_CLAIM = /по\s+конструкция|тривиално\s+изпълнен|тривиален|by construction/gi;

describe("К18.9 — паритетът не е „по конструкция“ без изключението за стария Stripe и К14", () => {
  const FILES = [
    "docs/DISCORD_COMPLIANCE.md",
    "docs/DISCORD_MONETIZATION.md",
    "docs/PRICING.md",
    "backend/src/lib/billing.js",
  ];
  it.each(FILES)("К18.9: %s — всяко „по конструкция/тривиално“ има до себе си Stripe и портала само за управление", (file) => {
    const text = normalize(read(...file.split("/")));
    const bad = [];
    for (const m of text.matchAll(PARITY_CLAIM)) {
      const win = text.slice(Math.max(0, m.index - 400), m.index + 400);
      const hasStripe = /Stripe/i.test(win);
      const hasPortal = /портал|portal|само за управление|manage-only|К14/i.test(win);
      if (!(hasStripe && hasPortal)) bad.push(win.slice(300, 520));
    }
    expect(bad).toEqual([]);
  });

  it.each(FILES)("К18.9: %s — няма датата „11.09.2026“ на Developer Policy", (file) => {
    const text = normalize(read(...file.split("/")));
    expect(text).not.toMatch(/(Developer\s+Policy|обновена)[^.]{0,40}11\.09\.2026/i);
    expect(text).not.toMatch(/11\.09\.2026\)?\s+изисква/);
  });

  it("К18.9: DISCORD_COMPLIANCE.md казва, че правото на стар Stripe е изключение от паритета", () => {
    const text = normalize(read("docs", "DISCORD_COMPLIANCE.md"));
    const i = text.search(/Паритет/);
    expect(i).toBeGreaterThan(-1);
    expect(text.slice(i, i + 700)).toMatch(/Stripe/);
  });
});
