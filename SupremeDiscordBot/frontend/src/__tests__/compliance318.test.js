// frontend/src/__tests__/compliance318.test.js
// 3.18.0 · К (Съответствие с Discord и GDPR) — страници, nginx, таблото
// (docs/AGENCY_REMOVAL_SPEC.md: К6.2, К8.2, К9.2, К10.3, К15.3, К17.3, К18.*).
//
// Статични проверки върху сорса (стилът на agencyRemoved.test.js / marketingTruth.test.js), без
// браузър и без мрежа. Текстовете се пазят с ФАКТИ и ЗАБРАНЕНИ ФРАЗИ — не с цели изречения.
// JSX се сваля до текст (тагове, коментари, обвивки `{" "}`, обекти), а всеки <p>/<li>/<Td>
// става свой ред: така „един абзац казва X, Y и Z“ се проверява, без да зависи от пренасянето
// на редове в сорса.
//
// ДОГОВОР (избран от тестовете — спецът не назовава ключовете):
//   • К10.3 → ключ в таблото  "settings.rr.supportOnly"   (8 локала), ползван от ServerCards.jsx
//   • К15.3 → ключ в таблото  "premium.conflictStripe"    (8 локала), ползван от PremiumPage.jsx
//   • К17.3 → api/index.js вика POST "/admin/notices"; AdminOpsTabs.jsx носи картата
//             (тема, текст, аудитория, „Count“ = dryRun, „Send“). Админ конзолата е EN-only.
//   • К9.2  → WebhooksPage.jsx показва `urlPreview`; при редакция `url` започва празно и се
//             праща само ако е попълнено.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DASHBOARD_LOCALES } from "../i18n/dashboard/all";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const FRONTEND = join(SRC, "..");
const REPO = join(FRONTEND, "..");
const read = (...p) => readFileSync(join(SRC, ...p), "utf8");

// ── помощници ───────────────────────────────────────────────────────────────
const ENT = { "&amp;": "&", "&quot;": '"', "&apos;": "'", "&#39;": "'", "&nbsp;": " ", "&lt;": "<", "&gt;": ">", "&ldquo;": "“", "&rdquo;": "”" };

/** JS/JSX без коментарите (`//` само след интервал/начало на ред — не пипа URL-и). */
function code(src) {
  return src
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "$1");
}

/** JSX страница → масив от абзаци/клетки (`<S title>` става ред „## заглавие“). */
function pageLines(src) {
  let body = code(src);
  // Само разметката на секциите (<S title=…>…</S>): без импортите и помощните функции на страницата.
  const a = body.indexOf("<S title=");
  if (a > -1) body = body.slice(a, body.lastIndexOf("</S>") + 4);
  return body
    .replace(/\s+/g, " ")
    .replace(/<S title="([^"]*)">/g, "\n## $1\n")
    .replace(/<\/(p|li|Td|Th|h\d|ul|S)>|<br\s*\/?>/g, "\n")
    .replace(/\{" "\}/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\{[^{}]*\}/g, "")
    .replace(/&[a-z#0-9]+;/gi, (m) => ENT[m] ?? m)
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}
const joined = (lines) => lines.join("\n");
/** Текст между два маркера (включително началния). */
function between(text, from, to) {
  const i = text.indexOf(from);
  expect(i, `липсва „${from}“`).toBeGreaterThan(-1);
  const j = to ? text.indexOf(to, i + from.length) : -1;
  return j === -1 ? text.slice(i) : text.slice(i, j);
}

const privacy = pageLines(read("pages", "PrivacyPage.jsx"));
const eula = pageLines(read("pages", "EulaPage.jsx"));
const terms = pageLines(read("pages", "TermsPage.jsx"));
const privacyText = joined(privacy);
const eulaText = joined(eula);
const termsText = joined(terms);
const sentences = (text) => text.split(/(?<=[.!?])\s+|\n/).map((s) => s.trim()).filter(Boolean);
const line = (lines, re) => lines.find((l) => re.test(l));

// ── К8.2 — nginx ────────────────────────────────────────────────────────────
describe("К8.2 — frontend/nginx.conf: логът не носи браузъра", () => {
  const conf = readFileSync(join(FRONTEND, "nginx.conf"), "utf8")
    .split("\n").map((l) => l.replace(/(^|\s)#.*$/, "$1")).join("\n");
  const fmt = /log_format\s+supreme_noargs\b([\s\S]*?);/.exec(conf)?.[1] ?? "";

  it("К8.2: log_format supreme_noargs съществува и няма $http_user_agent", () => {
    expect(fmt, "log_format supreme_noargs липсва").not.toBe("");
    expect(fmt).not.toContain("$http_user_agent");
  });

  it("К8.2: форматът няма и препращач ($http_referer) — пази се само IP, време, метод, път, статус", () => {
    expect(fmt).not.toContain("$http_referer");
    for (const v of ["$remote_addr", "$time_local", "$request_method", "$supreme_log_path", "$status"]) {
      expect(fmt, v).toContain(v);
    }
  });

  it("К8.2: всеки access_log ползва supreme_noargs (или е изключен) — няма заобикаляне през „combined“", () => {
    const logs = [...conf.matchAll(/access_log\s+([^;]+);/g)].map((m) => m[1].trim());
    expect(logs.length).toBeGreaterThan(0);
    for (const l of logs) expect(l, l).toMatch(/^(off$|\S+\s+supreme_noargs\b)/);
  });
});

// ── К9.2 — уебкуки в таблото ────────────────────────────────────────────────
describe("К9.2 — WebhooksPage: urlPreview, празно поле за редакция", () => {
  const page = code(read("pages", "WebhooksPage.jsx"));

  it("К9.2: списъкът показва `urlPreview`, не `url`", () => {
    expect(page).toMatch(/\.urlPreview\b/);
    expect(page).not.toMatch(/\{\s*h\.url\s*\}/);
  });

  it("К9.2: openEdit не пълни полето с адреса — `url` започва празно", () => {
    const edit = between(page, "const openEdit", "const toggleEvent");
    expect(edit).not.toMatch(/url:\s*h\.url/);
    expect(edit).toMatch(/url:\s*(""|'')/);
  });

  it("К9.2: PUT без попълнен адрес не праща `url` (сървърът пази стария)", () => {
    const submit = between(page, "const handleSubmit", "const ");
    expect(submit).not.toMatch(/const payload\s*=\s*\{[^}]*\burl:\s*form\.url/);
    expect(submit).toMatch(/payload\.url\s*=|\.\.\.\(\s*form\.url/);
  });

  it("К9.2: полето за адрес не е безусловно `required` (иначе редакцията изисква нов адрес)", () => {
    const input = /<input[^>]*value=\{form\.url\}[^>]*>/.exec(page)?.[0] ?? "";
    expect(input, "полето за адрес липсва").not.toBe("");
    expect(input).not.toMatch(/\srequired(\s|\/|>)/);
  });
});

// ── К10.3 и К15.3 — нови ключове в 8-те езика ───────────────────────────────
const LOCALES = Object.keys(DASHBOARD_LOCALES);
function keyInAllLocales(key, assertEn) {
  expect(LOCALES.sort()).toEqual(["bg", "de", "en", "es", "fr", "it", "nl", "pl"]);
  const en = DASHBOARD_LOCALES.en[key];
  expect(en, `en няма ключ ${key}`).toBeTruthy();
  assertEn(en);
  for (const l of LOCALES.filter((x) => x !== "en")) {
    const v = DASHBOARD_LOCALES[l][key];
    expect(v, `${l} няма ключ ${key}`).toBeTruthy();
    expect(v, `${l}/${key}: непреведен (същият като en)`).not.toBe(en);
  }
}

describe("К10.3 — таблото казва, че тикети получават само хора с поддръжна роля", () => {
  it("К10.3: ключът settings.rr.supportOnly е на 8 езика и (en) казва „support role“", () => {
    keyInAllLocales("settings.rr.supportOnly", (en) => expect(en).toMatch(/support role/i));
  });

  it("К10.3: ServerCards.jsx показва бележката до списъка за round-robin", () => {
    const cards = code(read("components", "settings", "ServerCards.jsx"));
    expect(cards).toContain("settings.rr.supportOnly");
  });
});

describe("К15.3 — таблото предупреждава за двойно плащане (Discord + стар Stripe)", () => {
  it("К15.3: ключът premium.conflictStripe е на 8 езика и (en) назовава Stripe и Discord", () => {
    keyInAllLocales("premium.conflictStripe", (en) => {
      expect(en).toMatch(/Stripe/);
      expect(en).toMatch(/Discord/);
    });
  });

  it("К15.3: PremiumPage.jsx показва предупреждението, когато GET /api/billing върне `conflict`", () => {
    const page = code(read("pages", "PremiumPage.jsx"));
    expect(page).toContain("premium.conflictStripe");
    expect(page).toMatch(/\bconflict\b/);
  });
});

// ── К17.3 — карта „Известия към клиентите“ в админ конзолата ────────────────
describe("К17.3 — админ конзола: карта за служебни известия", () => {
  const api = code(read("api", "index.js"));
  const ops = code(read("pages", "AdminOpsTabs.jsx"));

  it("К17.3: клиентът вика POST /admin/notices", () => {
    expect(api).toMatch(/api\.post\(\s*["'`]\/admin\/notices["'`]/);
  });

  it("К17.3: картата има тема, текст, аудитория (paying_owners/all_owners), „Count“ (dryRun) и „Send“", () => {
    expect(ops).toMatch(/notice/i);
    expect(ops).toMatch(/subject/i);
    expect(ops).toMatch(/paying_owners/);
    expect(ops).toMatch(/all_owners/);
    expect(ops).toMatch(/dryRun/);
    expect(ops).toMatch(/>\s*Count\b|["']Count\b/);
    expect(ops).toMatch(/>\s*Send\b|["']Send\b/);
  });

  it("К17.3: картата обработва 503 MAIL_DISABLED (изключена поща)", () => {
    expect(ops).toMatch(/MAIL_DISABLED/);
  });
});

// ── К6.2, К18.1, К18.2, К18.3, К8.3 — Privacy ───────────────────────────────
describe("Privacy — какво остава след изтриване (К18.1)", () => {
  it("К18.1: изтриването казва, че Discord ID-то остава, и изрежда къде (тикети, автор на съобщения, кандидатури, одит, плащания, сървъри)", () => {
    const p = line(privacy, /What deletion \(erasure\) actually does/);
    expect(p, "абзацът „What deletion (erasure) actually does“").toBeTruthy();
    expect(p).toMatch(/Discord (user )?ID/);
    expect(p).toMatch(/remain|kept|retain/i);
    for (const re of [/ticket/i, /message author|author/i, /application/i, /audit/i, /invoice|billing|transaction/i, /server(s)? (that )?you own|owner/i]) {
      expect(p, String(re)).toMatch(re);
    }
  });

  it("К18.1/К16.3: не се казва „non-identifying“, „no longer linkable“, „Article 17(3)“", () => {
    expect(privacyText).not.toMatch(/non-identifying|no longer linkable|permitted limitation|Article\s+17\(3\)/i);
  });
});

describe("Privacy §2 — интеграции на оператора и логове (К18.2, К8.3)", () => {
  const s2 = between(privacyText, "## 2.", "## 3.");

  it("К18.2: интеграциите на оператора (уебкуки, API, износ) носят Discord ID-та; получателите не са наши подизпълнители и може да са извън ЕС", () => {
    const i = s2.search(/webhook/i);
    expect(i, "§2 не споменава уебкуки").toBeGreaterThan(-1);
    const win = s2.slice(Math.max(0, i - 700), i + 1500);
    expect(win).toMatch(/\bAPI\b/);
    expect(win).toMatch(/export/i);
    expect(win).toMatch(/Discord (user )?IDs?/i);
    expect(win).toMatch(/not (our |Supreme Bot's )?sub-?processors?/i);
    expect(win).toMatch(/outside (the )?(EU|EEA)/i);
  });

  it("К18.2/К8.3: логовете на заявките — IP, време, метод, път, статус; пазят се до 30 MB (3 × 10 MB); не се пазят браузърът и препращачът", () => {
    const row = line(privacy, /request logs?|access logs?/i);
    expect(row, "ред за логовете на заявките").toBeTruthy();
    expect(privacyText).toMatch(/30\s*MB/);
    expect(privacyText).toMatch(/3\s*[×x]\s*10\s*MB/);
    for (const w of ["IP", "method", "path", "status"]) expect(privacyText, w).toContain(w);
    for (const s of sentences(privacyText).filter((x) => /user[- ]agent|browser|referr/i.test(x) && /request log|access log/i.test(x))) {
      expect(s, "браузър/препращач в логовете").toMatch(/\b(not|no|without|never)\b/i);
    }
  });

  it("К8.3: броячите на Redis живеят до края на прозореца си", () => {
    const s = sentences(privacyText).find((x) => /Redis/.test(x) && /counters?/i.test(x) && /window|expire/i.test(x));
    expect(s, "изречение: броячите на Redis живеят до края на прозореца си").toBeTruthy();
  });
});

describe("Privacy — Redis е кеш (К6.2)", () => {
  it("К6.2: формите в процес и броячите губят състоянието си при рестарт на Redis", () => {
    const p = privacy.find((l) => /Redis/.test(l) && /restart/i.test(l));
    expect(p, "абзац за рестарта на Redis").toBeTruthy();
    expect(p).toMatch(/form/i);
    expect(p).toMatch(/counter/i);
    expect(p).toMatch(/cache|not (written|stored|persisted) (to|on) disk|no disk/i);
  });
});

describe("Privacy — линк към транскрипта, шифроване, токен, чистка (К18.3)", () => {
  it("3.19.0, Д14.3: токенът на White-label е вързан за правото, не за махането на бота (решение на собственика)", () => {
    const token = privacy.filter((l) => /white-label bot ends/i.test(l));
    expect(token.length).toBeGreaterThanOrEqual(2); // таблицата и раздел 8
    for (const l of token) {
      expect(l).not.toMatch(/ends or the bot is removed/i);
      expect(l).toMatch(/Removing the bot from the server does not delete it while that right is active/);
    }
    const doc = read("..", "..", "docs", "DISCORD_VERIFICATION.md").replace(/\n> ?/g, " ");
    expect(doc).not.toMatch(/White-label right ends or the bot is removed/);
    expect(doc).toMatch(/destroyed no later than 30 days after the White-label right ends/);
  });

  it("К18.3: линкът към транскрипта се отваря без вход", () => {
    const s = sentences(privacyText).find((x) => /transcript/i.test(x) && /link/i.test(x) && /without (signing|logging) in|without (a )?(sign-in|login)/i.test(x));
    expect(s, "изречение: линк към транскрипт без вход").toBeTruthy();
  });

  it("К18.3: къде го пуска ботът", () => {
    const s = sentences(privacyText).find((x) => /link/i.test(x) && /(transcript|archive|log) channel/i.test(x));
    expect(s, "изречение: линкът се пуска в канал").toBeTruthy();
  });

  it("К18.3: линкът изтича след 30 дни", () => {
    const s = sentences(privacyText).find((x) => /link/i.test(x) && /expire/i.test(x) && /30 days/i.test(x));
    expect(s, "изречение: линкът изтича след 30 дни").toBeTruthy();
  });

  it("К18.3: екипът взима нов линк от таблото", () => {
    const s = sentences(privacyText).find((x) => /new link/i.test(x) && /dashboard/i.test(x));
    expect(s, "изречение: нов линк от таблото").toBeTruthy();
  });

  it("К18.3: текстът на тикетите и кандидатурите е шифрован в базата (К2)", () => {
    const p = privacy.find((l) => /ticket messages?/i.test(l) && /application answers/i.test(l) && /encrypt/i.test(l));
    expect(p, "абзац: ticket messages + application answers + encrypted").toBeTruthy();
    expect(p).toMatch(/at rest|in the database|AES-256/i);
  });

  it("К18.3: белият токен се изтрива до 30 дни след края на правото или след махане на бота (К1)", () => {
    const p = privacy.find((l) => /(custom|white-?label) bot token/i.test(l) && /(delet|destroy|erase)/i.test(l) && /30 days/.test(l));
    expect(p, "абзац за изтриването на токена").toBeTruthy();
  });

  it("К18.3: след махане на бота — какво остава и какво се трие от сървъра (К16)", () => {
    const li = line(privacy, /^A server's data after the bot is removed/);
    expect(li, "реда „A server's data after the bot is removed“").toBeTruthy();
    for (const re of [/API keys?/i, /bot token/i, /round-robin/i, /welcome/i, /remain|kept|retain/i, /server (record|ID)|owner/i]) {
      expect(li, String(re)).toMatch(re);
    }
  });

  it("К18.3: „Server configuration“ и „Custom bot token“ не са вързани с изтриване на акаунта без основание", () => {
    expect(privacyText).not.toMatch(/Until server is removed or account deleted/);
    expect(privacyText).not.toMatch(/Until removed by user or account deleted/);
    const i = privacy.findIndex((l) => l === "Server configuration");
    expect(i, "ред „Server configuration“").toBeGreaterThan(-1);
    expect(privacy[i + 4], "срок на „Server configuration“").not.toMatch(/account (is )?deleted|account deletion/i);
    const t = privacy.findIndex((l) => l === "Custom bot token");
    expect(t, "ред „Custom bot token“").toBeGreaterThan(-1);
    expect(privacy[t + 4], "срок на „Custom bot token“").toMatch(/30 days/);
  });
});

describe("Privacy §5 и §13 (К17.5, К18.10)", () => {
  it("LR1: Brevo е в §5 и се ползва от деня, в който е зададен ключът за e-mail (не „planned“)", () => {
    const s5 = between(privacyText, "## 5.", "## 6.");
    const row = line(s5.split("\n"), /Brevo/);
    expect(row, "Brevo липсва в §5").toBeTruthy();
    expect(s5).not.toMatch(/planned/i);
    expect(s5).toMatch(/from the day the e-?mail key is set/i);
    expect(s5).toMatch(/not before (version )?3\.18\.0/i);
    expect(s5).toMatch(/any open and click statistics are anonymised/i);
    expect(s5).not.toMatch(/tracking is off|switched off in the account/i);
  });

  it("LR9: уебкук събитията назовават създателя, назначения и служителя, който е затворил, отворил отново или изтрил", () => {
    expect(privacyText).toMatch(/ticket creator, the assignee and the staff member who closed, reopened or deleted it/);
  });

  it("LR8: токенът на бивши Agency/White-label сървъри без право е покрит от преходна фраза", () => {
    const t = privacyText.slice(privacyText.indexOf("Custom bot token"));
    expect(t).toMatch(/lost the white-label right[\s\S]{0,200}stopped[\s\S]{0,200}28 days/i);
    expect(t).toMatch(/even if the bot has not been removed/i);
  });

  it("К18.10: §13 няма „constitutes acceptance“", () => {
    const s13 = between(privacyText, "## 13.", "## 14.");
    expect(s13).not.toMatch(/constitutes acceptance/i);
  });
});

// ── EULA ────────────────────────────────────────────────────────────────────
describe("EULA (К18.4, К18.5)", () => {
  it("К18.4: срокът на транскриптите е изборът на оператора — Free 7/14/30, платено и 90/180/365/без срок; без „indefinitely“", () => {
    expect(eulaText).not.toMatch(/indefinitely/i);
    expect(eulaText).toMatch(/7, 14 or 30/);
    expect(eulaText).toMatch(/90, 180 or 365/);
  });

  it("К18.4: 7.4 и 7.7 не наричат нас продавач/събирач на Discord абонаментите", () => {
    const s74 = between(eulaText, "7.4 Price Changes.", "7.5 Downgrade.");
    const s77 = between(eulaText, "7.7 Payment Failure.", "## 8.");
    for (const s of [s74, s77]) {
      expect(s).toMatch(/Discord/);
      expect(s).not.toMatch(/Licensor'?s? payment processor/i);
      expect(s).not.toMatch(/\b(the Licensor|we) (sells?|charges?|bills?|collects?)\b/i);
    }
  });

  it("К18.4: 9.5 и 15.2 сочат таблото и `/privacy delete`", () => {
    const s95 = between(eulaText, "9.5 Data Retention and Deletion.", "## 10.");
    const s152 = between(eulaText, "15.2 Termination by You.", "15.3 Termination by Licensor.");
    for (const s of [s95, s152]) {
      expect(s).toMatch(/dashboard/i);
      expect(s).toContain("/privacy delete");
    }
  });

  it("К18.5: 7.1 — цените в евро са ориентировъчни, обвързващата е тази в Discord, в местна валута, с ДДС", () => {
    const s = between(eulaText, "7.1 Paid Tiers.", "7.2 Subscription Term");
    expect(s).not.toMatch(/prices in EUR, VAT included/i);
    expect(s).toMatch(/indicative/i);
    expect(s).toMatch(/binding/i);
    expect(s).toMatch(/local currency/i);
    expect(s).toMatch(/VAT/);
    expect(s).toContain("€4.99");
    expect(s).toContain("€9.99");
  });
});

// ── Terms ───────────────────────────────────────────────────────────────────
describe("Terms (К18.5)", () => {
  it("К18.5: 5.2 — цените в евро са ориентировъчни, обвързващата е тази в Discord, в местна валута, с ДДС", () => {
    const s = between(termsText, "5.2 Paid Subscriptions.", "5.3");
    expect(s).not.toMatch(/prices in EUR, VAT included/i);
    expect(s).toMatch(/indicative/i);
    expect(s).toMatch(/binding/i);
    expect(s).toMatch(/local currency/i);
    expect(s).toMatch(/VAT/);
    expect(s).toContain("€4.99");
    expect(s).toContain("€9.99");
  });

  it("К18.5: Terms не казва, че ценообразуването на Discord е „VAT included“ във фиксирана сума", () => {
    expect(termsText).not.toMatch(/\(prices in EUR, VAT included\)/i);
  });
});

// ── К18.6 — всяка подсказка „отмени абонамента“ сочи Discord ───────────────
describe("К18.6 — подсказките „cancel your subscription“ сочат Discord", () => {
  const PAGES = readdirSync(join(SRC, "pages")).filter((f) => f.endsWith(".jsx")).map((f) => [`pages/${f}`, pageLines(read("pages", f))]);
  const JS = [
    ["i18n/dashboard/en.js", code(read("i18n", "dashboard", "en.js")).split("\n")],
    ["data/docsPages.js", code(read("data", "docsPages.js")).split("\n")],
    ...readdirSync(join(REPO, "bot", "src", "commands")).filter((f) => f.endsWith(".js"))
      .map((f) => [`bot/src/commands/${f}`, code(readFileSync(join(REPO, "bot", "src", "commands", f), "utf8")).split("\n")]),
  ];
  const HINT = /\bcancel (it|any|your|the|an?|this|them)\b/i;
  const ABOUT_BILLING = /subscription|premium|white-?label|billing/i;

  it("К18.6: всеки абзац/низ със съвет „cancel …“ за абонамент казва „Discord“ (освен стар Stripe)", () => {
    const bad = [];
    for (const [file, lines] of [...PAGES, ...JS]) {
      for (const l of lines) {
        if (HINT.test(l) && ABOUT_BILLING.test(l) && !/Stripe|legacy/i.test(l) && !/Discord/.test(l)) bad.push(`${file}: ${l.trim().slice(0, 120)}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

// ── Текстове на 3.18.0 за съответствие: LG4, LG6, LG7, KD, LG1, LG2, LG9, VP1–VP3, VP7, MO3, MO6 ──
// Източник: docs/AGENCY_REMOVAL_SPEC.md. Документите са на български, политиките — на английски.
describe("Текстове 3.18.0 (LG4, LG6, LG7, KD)", () => {
  /** Файл → един ред: `&apos;`/`&quot;` като знаци, без тагове и без `{" "}`, интервалите събрани. */
  const flat = (file) =>
    readFileSync(join(REPO, file), "utf8")
      .replace(/\{" "\}/g, " ")
      .replace(/<\/?(strong|code|em)>/g, "")
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, " ");

  const KD =
    "Billing records are not deleted automatically: we keep them for at least 7 years, as accounting law requires. For former Agency plans, the invoices are kept in our Stripe account, not in Supreme's database.";
  const LG4 =
    "and, depending on the event, the applicant, reviewer, verified member or giveaway winners, and free text (close reason, review note), which is delivered in clear to the endpoint the operator chose";

  it("KD: един и същ текст за платежните записи в Privacy (2×), EULA, DPA и ROPA", () => {
    expect(flat("frontend/src/pages/PrivacyPage.jsx").split(KD).length - 1).toBe(2);
    for (const f of ["frontend/src/pages/EulaPage.jsx", "legal/DPA.md"]) {
      expect(flat(f), f).toContain(KD);
    }
    // ROPA: редът „Retention period“ започва с „No automatic deletion:“ (К18.8), същият смисъл.
    expect(flat("legal/ROPA.md")).toContain(
      "No automatic deletion: billing records are kept for at least 7 years, as accounting law requires. For former Agency plans, the invoices are kept in our Stripe account, not in Supreme's database.",
    );
  });

  it("KD: никъде не остава „purged“/„then deleted“ за платежните записи и сроковете не са сменени", () => {
    const privacy = flat("frontend/src/pages/PrivacyPage.jsx");
    expect(privacy).not.toMatch(/kept 7 years for tax law, then purged/);
    expect(privacy).not.toMatch(/Billing records — 7 years/);
    expect(flat("legal/ROPA.md")).not.toMatch(/removal after that is done by hand/);
  });

  it("LG4: уебкуките са описани с реалните полета и с „в открит вид“ (Privacy и ROPA)", () => {
    expect(flat("frontend/src/pages/PrivacyPage.jsx")).toContain(LG4);
    expect(flat("legal/ROPA.md")).toContain(LG4);
  });

  it("LG6: процедурата при пробив не обещава ЛС в Discord и казва реалните канали", () => {
    const t = flat("legal/breach-procedure.md");
    expect(t).toContain("Discord DM — not available since 3.18.0 (K11); use the dashboard banner, status page and Support Server");
    expect(t).toContain("Email — manually from info@carbonstealth.eu to known addresses; once the email key is set (Brevo in use), also POST /api/admin/notices (owners only)");
    expect(t).not.toMatch(/Via Discord DM/);
  });

  it("LG7: DPA 9.3 потвърждава изтриването писмено при поискване, без имейл каналът да се разширява", () => {
    expect(flat("legal/DPA.md")).toContain("9.3 Deletion is confirmed in writing on request (info@carbonstealth.eu).");
    expect(flat("legal/DPA.md")).not.toContain("Deletion is confirmed via an email");
  });
});

describe("Документи 3.18.0 (LG1, LG2, LG9, VP1–VP3, VP7, MO3, MO6)", () => {
  // Преносът на редове в Markdown не бива да чупи проверката: интервалите са събрани, редовете — не.
  const squash = (t) => t.replace(/[ \t]*\n[ \t]*(?!\n)/g, " ").replace(/ {2,}/g, " ");
  const notice = squash(readFileSync(join(REPO, "docs", "NOTICE_3.18.0.md"), "utf8"));
  const spec = squash(readFileSync(join(REPO, "docs", "AGENCY_REMOVAL_SPEC.md"), "utf8"));

  it("LG1: стъпка 5 в спеца — няма действащи клиенти (17.12.2026): известие не се праща, правилото за 14/30 дни остава за бъдещи промени", () => {
    expect(spec).toMatch(/5\. Известие не се праща: няма действащи клиенти[\s\S]{0,300}14 дни[\s\S]{0,60}30 дни/);
    expect(spec).toMatch(/в деня на сливането/);
  });

  it("LG1: NOTICE има съобщение до всички с клаузите на Terms и EULA и поле за датата", () => {
    const m = notice.slice(notice.indexOf("Terms и EULA — съобщение до всички"));
    for (const c of ["5.2", "5.3", "5.3b", "7.1", "7.4", "7.7", "8.4", "9.5", "15.2"]) expect(m, c).toContain(c);
    // Решение на собственика 17.12.2026: влиза в сила в деня на деплоя, без заместител за дата.
    expect(notice).not.toMatch(/\[ДАТА НА ВЛИЗАНЕ В СИЛА\]\*\*/);
    // Клаузите съществуват в публикуваните страници (номерата не са измислени).
    const terms = readFileSync(join(SRC, "pages", "TermsPage.jsx"), "utf8");
    const eula = readFileSync(join(SRC, "pages", "EulaPage.jsx"), "utf8");
    for (const c of ["5.2 ", "5.3 ", "5.3b "]) expect(terms, c).toContain(`<strong>${c}`);
    for (const c of ["7.1", "7.4", "7.7", "8.4", "9.5", "15.2"]) expect(eula, c).toContain(`>${c} `);
    // В публикуваните страници няма заместител за датата.
    expect(terms + eula).not.toMatch(/ДАТА НА ВЛИЗАНЕ|\[DATE\]/);
  });

  it("LG2: NOTICE има чернова „DPA update“ с Brevo, 4.3, 5.1/6.1/7.3, 4.4 (14 дни) и записана дата", () => {
    const m = notice.slice(notice.indexOf("DPA update"));
    expect(m).toContain("Sendinblue SAS");
    for (const c of ["4.3", "4.4", "5.1", "6.1", "7.3"]) expect(m, c).toContain(c);
    expect(m).toMatch(/14 дни/);
    expect(m).toContain("info@carbonstealth.eu");
    expect(notice).toMatch(/условието няма адресат[\s\S]{0,200}проследяването в акаунта на Brevo/);
  });

  it("LG9: NOTICE казва за преходния период — токенът на загубилите правото преди 3.18.0 се трие до 28 дни след деплоя", () => {
    expect(notice).toMatch(/загубили правото преди 3\.18\.0[^.]*до 28 дни след деплоя/);
  });

  it("VP1: провалът се хваща ПРЕДИ подмяната на контейнерите, автоматичен откат няма (спец и NOTICE)", () => {
    for (const [name, t] of [["spec", spec], ["notice", notice]]) {
      expect(t, name).toContain("agency-sunset.mjs --check");
      expect(t, name).toMatch(/автоматичен откат няма/i);
    }
    expect(spec).not.toMatch(/контейнерът не тръгва, health пада, кодът се връща/);
  });

  it("VP2/VP3/VP7: раздел „Откат“ в спеца и кратко в NOTICE", () => {
    const r = spec.slice(spec.indexOf("## Откат"));
    expect(spec).toContain("## Откат");
    expect(r).toMatch(/само hotfix 3\.18\.x напред/);
    expect(r).toContain("restore на pre-deploy дъмпа");
    expect(r).toContain("3.17.1");
    expect(r).toContain(
      `SELECT "targetId", metadata->>'subscriptionId', metadata->>'paidThrough' FROM audit_logs WHERE action='AGENCY_SUNSET_SCHEDULED' AND (metadata->>'alreadyEnding')='false';`,
    );
    expect(r).toContain("най-ранния `paidThrough`");
    expect(r).toContain("prisma migrate resolve --rolled-back 20261221000000_v65_agency_removal");
    expect(r).toMatch(/ROLLBACK/);
    expect(r).toContain("docker logs supremebot_backend 2>&1 | grep '\\[entrypoint\\]' | tail");
    expect(r).toContain("SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY started_at DESC LIMIT 3");
    expect(notice).toMatch(/## Откат/);
    expect(notice).toMatch(/само hotfix 3\.18\.x напред/);
    // Името на контейнера е истинското от docker-compose.yml.
    expect(readFileSync(join(REPO, "docker-compose.yml"), "utf8")).toContain("container_name: supremebot_backend");
  });

  it("MO6: А7 — resource_missing/404 е приключил абонамент (одит status „missing“); мрежа и 5xx спират", () => {
    const a7 = spec.slice(spec.indexOf("- **А7**"), spec.indexOf("- **А8**"));
    expect(a7).toMatch(/resource_missing/);
    expect(a7).toMatch(/404/);
    expect(a7).toMatch(/status: "missing"/);
    expect(a7).toMatch(/мрежова грешка и 5xx спират/i);
  });

  it("MO3: спецът и NOTICE казват, че отворените агенционни фактури се анулират при sunset (voidInvoice, не е refund)", () => {
    expect(spec).toMatch(/просрочена агенционна фактура без грант[\s\S]{0,400}вдига аларма към собственика/);
    expect(spec).toMatch(/Решено \(MO3[\s\S]{0,200}\*\*анулират\*\*[\s\S]{0,40}`invoices\.voidInvoice`/);
    expect(spec).toMatch(/не е refund/);
    expect(notice).toMatch(/\*\*анулират\*\*[\s\S]{0,60}`invoices\.voidInvoice`/);
  });
});

// ── 3.19.0, Д18.18 (docs/AUDIT_319_SPEC.md) ─────────────────────────────────
describe("Блокиране и бележки на екипа — казани навсякъде еднакво (Д18.18)", () => {
  const flat = (file) => readFileSync(join(REPO, file), "utf8")
    .replace(/\{" "\}/g, " ").replace(/<\/?[a-z][^>]*>/gi, "").replace(/\{EMAIL\}/g, "info@carbonstealth.eu")
    .replace(/" \+\s*"/g, "").replace(/&apos;/g, "'").replace(/\s+/g, " ");
  const BLOCK = "If you are blocked from Supreme Bot, we keep the block, its dates and its reason until the block ends, to prevent abuse. You can object at info@carbonstealth.eu.";
  const ERASE = `Notes our team wrote about you are deleted. ${BLOCK}`;

  it("политиката: ред в раздел 2, раздел 7 и раздел 8", () => {
    const p = flat("frontend/src/pages/PrivacyPage.jsx");
    expect(p).toContain("Platform blocks and team notes");
    expect(p).toMatch(/Art\. 6\(1\)\(f\) — legitimate interest \(security, support\)/);
    // Искане по имейл оставя препратка в одита (шифрована) — казва се до бележките (Д18.25).
    expect(p.split(`Notes our team wrote about you are deleted; if you asked us by email, a reference to your request stays, encrypted, in the audit log. ${BLOCK}`).length - 1, "раздел 7").toBe(1);
    // Блокиран не влиза в таблото, а износът е там → има друг път до копието (чл. 15).
    expect(p).toContain("If a block keeps you out of the dashboard, ask for a copy of your data at info@carbonstealth.eu");
    expect(p).toMatch(/Platform blocks and team notes — .*until the block ends/);
  });
  it("ботът го казва ПРЕДИ и СЛЕД изтриването; `/privacy info` назовава и двете", () => {
    const src = readFileSync(join(REPO, "bot/src/commands/privacy.js"), "utf8");
    expect(src.match(/BLOCK_AND_NOTES/g).length).toBeGreaterThanOrEqual(3); // дефиниция + преди + след
    expect(src.replace(/" \+\s*`/g, "")).toContain(ERASE.replace("info@carbonstealth.eu", "${PRIVACY_EMAIL}"));
    expect(src).toContain("If you cannot sign in (for example, because you are blocked), ask for a copy at ${PRIVACY_EMAIL}.");
    expect(src).toContain("We also store any block on your account (dates and reason) and any internal note our team wrote about you.");
  });
  it("таблото: английският текст е същият; другите седем назовават имейла за възражение", async () => {
    const { DASHBOARD_LOCALES } = await import("../i18n/dashboard/all.js");
    expect(DASHBOARD_LOCALES.en["privacy.retainedBody"]).toContain(ERASE);
    for (const [loc, d] of Object.entries(DASHBOARD_LOCALES)) expect(d["privacy.retainedBody"], loc).toContain("info@carbonstealth.eu");
  });
  it("отговорът във формуляра на Discord и регистърът на дейностите", () => {
    expect(flat("docs/DISCORD_VERIFICATION.md").replace(/ > /g, " ")).toContain("internal team notes are deleted; an active platform block, its dates and its reason are kept until the block ends");
    const ropa = readFileSync(join(REPO, "legal/ROPA.md"), "utf8").split(/^(?=## )/m).find((c) => /^## Processing Activity 23\b/.test(c)) ?? "";
    expect(ropa).toMatch(/block/i);
    expect(ropa).toMatch(/note/i);
    expect(ropa).toMatch(/6\(1\)\(f\)/);
    expect(ropa).toMatch(/dataRetention\.js/);
    expect(ropa).toMatch(/dsr\.js/);
    // Чл. 21(1) дава право на възражение, не основание за отказ; причината и бележките не са шифровани отделно.
    expect(ropa).toMatch(/Art\. 17\(1\)\(a\) does not apply/);
    expect(ropa).toMatch(/If the person objects \(Art\. 21\(1\)\), the team assesses/);
    expect(ropa).toMatch(/not encrypted at application level/);
  });
});

describe("EULA 8.4 и 8.6 — токенът на White-label, както е в кода (Д18.19)", () => {
  const eula = readFileSync(join(REPO, "frontend/src/pages/EulaPage.jsx"), "utf8").replace(/\s+/g, " ");
  it("срокът тече от края на правото; махането на бота не трие токена; копията са казани", () => {
    expect(eula).toContain("The Licensor will delete your bot token, together with the bot's name and avatar, from its live systems within 30 days after your White-label right ends, or at once when you delete your account; encrypted backups containing them are deleted about 30 days later. If you remove the token yourself, the token is deleted at once. While that right is active, the token is kept even if the bot is removed from your server.");
    expect(eula).not.toContain("destroy any stored copy of your bot token");
    expect(eula).toContain("stops using it when your subscription or free White-label transition period ends, or when you remove the token or delete your account, and deletes it as described in Section 8.4. Other API Data of your server is kept and deleted as described in Section 8 of the Privacy Policy.");
  });
  it("датата на EULA е една и съща горе и долу", () => {
    const top = eula.match(/updated="([^"]+)"/)[1];
    expect(top).toBe("29 December 2026"); // 3.25.1
    expect(eula).toContain(`This EULA was last updated on ${top}.`);
  });
});
