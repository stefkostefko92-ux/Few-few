// backend/src/__tests__/dsrRetainedDisclosure.test.js
// Къде остава Discord ID-то след `/privacy delete` — казано ли е навсякъде, вярно и пълно.
//
// ЗАЩО (ревюто на Разбивача върху отговорите за прегледа в Discord, 17.12.2026): списъкът „Your
// Discord ID remains in …“ изреждаше тикети, автор на съобщения, кандидатури, одит, плащания и
// собственик на сървър. Кодът (`lib/dsr.js`) оставя ID-то и на още места: назначен на тикет,
// проверяващ на кандидатура, създател на анкета, томбола, планирано и лепкаво съобщение, готов
// отговор, webhook и статия, а API ключовете само се отменят (`revokedAt`). Ревюерът на Discord и
// човекът, който трие данните си, четат списъка като пълен.
//
// Гейтът:
//  1. Всяка колона в схемата, която носи Discord ID на човек, е класифицирана: или стъпка в
//     изтриването я чисти (CLEARED — стъпката се търси в кода), или е изредена в RETAINED.
//     Нова колона без класификация → червено.
//  2. Всяка RETAINED колона има фраза, която трябва да стои в ТРИТЕ текста: отговора на бота
//     (`bot/src/commands/privacy.js`), политиката (`frontend/src/pages/PrivacyPage.jsx`) и
//     двата отговора във формуляра (`docs/DISCORD_VERIFICATION.md` §3.1 и §4).
//  3. API ключовете се описват като „revoked“, никога като изтрити или анонимизирани.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");

const schema = read("backend/prisma/schema.prisma");
const eraseSrc = read("backend/src/lib/dsr.js") + "\n" + read("backend/src/lib/game/privacy.js");

/**
 * Колоните, които по име носят Discord ID или Discord име на човек (Model.field).
 * 3.18.1 (второ ревю, K5): по-рано LOOSE беше чувствителен към главни букви и гледаше само String —
 * `staffIds`, `closedBy`, Json колоната `ExpressSession.sess` (бисквитните сесии) и колоните с имена
 * (`authorTag`, `actorTag`, `username`) минаваха незабелязани. Сега: без значение на буквите, „…By“,
 * „…Ids“, „…Tag“ и `sess`, типове String/Json/BigInt; изрично изключени са списъците с роли и канали.
 */
function userIdColumns() {
  const NAMES = /^(userId|creatorId|createdBy|assigneeId|closedById|reviewerId|authorId|ownerId|actorId|targetId|requestedBy|winnerIds|winnerId|roundRobinStaffIds|caughtById|fromUserId|toUserId|attackerId|defenderId|countingLastUserId|username)$/;
  const LOOSE = /user|staff|member|owner|author|reviewer|creator|By$|Ids$|Tag$|^sess$/i;
  const NOT_PERSON = /(role|channel|companion|bot)Ids$/i;
  const out = [];
  for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    for (const line of m[2].split("\n")) {
      const f = line.match(/^\s+(\w+)\s+(String\??|String\[\]|Json\??|BigInt\??|BigInt\[\])(\s|$)/);
      if (f && (NAMES.test(f[1]) || LOOSE.test(f[1])) && !NOT_PERSON.test(f[1])) out.push(`${m[1]}.${f[1]}`);
    }
  }
  return out;
}

// Колона → стъпка в кода на изтриването, която я чисти (трие реда, зачиства или вади ID-то).
const CLEARED = {
  "Session.userId": /tx\.session\.deleteMany\(\{ where: \{ userId/,
  // 3.18.1 (K2/R1): бисквитните сесии за таблото — Discord ID-то е в sess->>'userId'.
  "ExpressSession.sess": /tx\.\$executeRaw`DELETE FROM express_sessions WHERE sess->>'userId' = \$\{uid\}`/,
  // Имената (3.18.1): профилът, подписът на съобщенията и актьорът в одита.
  "User.username": /tx\.user\.update\(\{\s*where: \{ id: uid \},\s*data: \{ username: tag/,
  "TicketMessage.authorTag": /tx\.ticketMessage\.updateMany\(\{ where: \{ authorId: uid \}, data: \{ authorTag: tag/,
  "AuditLog.actorTag": /tx\.auditLog\.updateMany\(\{ where: \{ actorId: uid, actorTag: \{ not: null \} \}, data: \{ actorTag: null/,
  "MemberRoleSnapshot.userId": /tx\.memberRoleSnapshot\.deleteMany\(\{ where: \{ userId/,
  // v72 (3.20.0): временните роли — редът на човека се трие, а от чуждите излиза като „дал я“.
  "TempRole.userId": /tx\.tempRole\.deleteMany\(\{ where: \{ userId/,
  "TempRole.grantedById": /tx\.tempRole\.updateMany\(\{ where: \{ grantedById: uid \}, data: \{ grantedById: null/,
  "ServerMember.userId": /tx\.serverMember\.deleteMany\(\{ where: \{ userId/,
  "VerificationAttempt.userId": /tx\.verificationAttempt\.deleteMany\(\{ where: \{ userId/,
  "FormCooldown.userId": /tx\.formCooldown\.deleteMany\(\{ where: \{ userId/,
  "PollVote.userId": /tx\.pollVote\.deleteMany\(\{ where: \{ userId/,
  "GiveawayEntry.userId": /tx\.giveawayEntry\.deleteMany\(\{ where: \{ userId/,
  "Giveaway.winnerIds": /winnerIds: g\.winnerIds\.filter\(/,
  "Server.roundRobinStaffIds": /roundRobinStaffIds: s\.roundRobinStaffIds\.filter\(/,
  "ServerBackup.ownerId": /tx\.serverBackup\.updateMany\(\{ where: \{ ownerId: uid \}, data: \{ ownerId: null/,
  "ServerBackup.createdBy": /tx\.serverBackup\.updateMany\(\{ where: \{ createdBy: uid \}, data: \{ createdBy: null/,
  "BackupRestore.requestedBy": /tx\.backupRestore\.updateMany\(\{ where: \{ requestedBy: uid \}, data: \{ requestedBy: null/,
  "MemberProgress.userId": /tx\.memberProgress\.deleteMany\(\{ where: \{ userId/,
  "GameXpGrant.userId": /tx\.gameXpGrant\.deleteMany\(\{ where: \{ userId/,
  "MemberCompanion.userId": /tx\.memberCompanion\.deleteMany\(\{ where: \{ userId/,
  "ShopPurchase.userId": /tx\.shopPurchase\.deleteMany\(\{ where: \{ userId/,
  "QuestContribution.userId": /tx\.questContribution\.deleteMany\(\{ where: \{ userId/,
  "TriviaAnswer.userId": /tx\.triviaAnswer\.deleteMany\(\{ where: \{ userId/,
  "TriviaRound.winnerId": /tx\.triviaRound\.updateMany\(\{ where: \{ winnerId: uid \}, data: \{ winnerId: null/,
  "GameSettings.countingLastUserId": /tx\.gameSettings\.updateMany\(\{ where: \{ countingLastUserId: uid \}, data: \{ countingLastUserId: null/,
  "CompanionTrade.fromUserId": /tx\.companionTrade\.deleteMany\(\{ where: \{ OR: \[\{ fromUserId/,
  "CompanionTrade.toUserId": /tx\.companionTrade\.deleteMany\(\{ where: \{ OR: \[\{ fromUserId: uid \}, \{ toUserId/,
  "CompanionBattle.attackerId": /tx\.companionBattle\.deleteMany\(\{ where: \{ OR: \[\{ attackerId/,
  "CompanionBattle.defenderId": /tx\.companionBattle\.deleteMany\(\{ where: \{ OR: \[\{ attackerId: uid \}, \{ defenderId/,
  "CompanionSpawn.caughtById": /tx\.companionSpawn\.updateMany\(\{ where: \{ caughtById: uid \}, data: \{ caughtById: null/,
};

// Колона → фраза, която трябва да стои в изреждането „Discord ID remains …“ на всяко място.
const RETAINED = {
  "User.id": /profile record/,
  "Server.ownerId": /owner ID of (?:the )?servers/,
  "Ticket.creatorId": /tickets (?:you|they) opened/,
  "Ticket.assigneeId": /tickets (?:you|they) opened(?: or|,) (?:were )?assigned/,
  // 3.18.4 (v69): кой е затворил тикета — остава като ID, името се анонимизира в профила.
  "Ticket.closedById": /tickets (?:you|they) opened, (?:were )?assigned or closed/,
  "TicketMessage.authorId": /author field of ticket messages/,
  "Application.userId": /applications (?:you|they) submitted/,
  "Application.reviewerId": /applications (?:you|they) submitted or reviewed/,
  "AuditLog.actorId": /audit/,
  "AuditLog.targetId": /audit/,
  "ApiKey.userId": /revoked API keys/,
  "ApiKey.createdBy": /revoked API keys/,
  "Poll.creatorId": /items (?:you|they) created \([^)]*\bpolls\b/,
  "Giveaway.creatorId": /items (?:you|they) created \([^)]*\bgiveaways\b/,
  "ScheduledMessage.createdBy": /items (?:you|they) created \([^)]*\bscheduled\b/,
  "StickyMessage.createdBy": /items (?:you|they) created \([^)]*\bsticky messages\b/,
  "CannedResponse.createdBy": /items (?:you|they) created \([^)]*\bsaved replies\b/,
  "Webhook.createdBy": /items (?:you|they) created \([^)]*\bwebhooks\b/,
  "KbArticle.createdBy": /items (?:you|they) created \([^)]*\bknowledge-base articles\b/,
};

/** Текст без JSX/Markdown шум: без `{" "}`, без „> “ в началото на ред, без `…`, едно интервале. */
const norm = (s) => s.replace(/\{"\s*"\}/g, " ").replace(/^>\s?/gm, "").replace(/`/g, "").replace(/\s+/g, " ");

const SOURCES = {
  "отговорът на бота (privacy.js)": norm(read("bot/src/commands/privacy.js")),
  "политиката (PrivacyPage.jsx)": norm(read("frontend/src/pages/PrivacyPage.jsx")),
  "формулярът (DISCORD_VERIFICATION.md)": norm(read("docs/DISCORD_VERIFICATION.md")),
};
// Изреждането: от „remains“ до „servers you/they own“ (последният елемент).
const DISCLOSURE = /\bremains\b(.*?)servers (?:you|they) own/g;
const MIN_LISTS = { "формулярът (DISCORD_VERIFICATION.md)": 2 };

describe("Discord ID след /privacy delete — всяка колона е класифицирана", () => {
  const cols = userIdColumns();

  it("сканирането на схемата намира колоните (иначе гейтът е сляп)", () => {
    expect(cols.length).toBeGreaterThan(30);
    expect(cols).toContain("Ticket.assigneeId");
    expect(cols).toContain("Ticket.closedById");
  });

  it("всяка колона с Discord ID е или изчистена от стъпка, или изредена като останала", () => {
    const unknown = cols.filter((c) => !(c in CLEARED) && !(c in RETAINED));
    expect(unknown, `нова колона с Discord ID — класифицирай я тук и в текстовете: ${unknown.join(", ")}`).toEqual([]);
  });

  it("всяка CLEARED колона наистина се чисти от стъпка в dsr.js / game/privacy.js", () => {
    const missing = Object.entries(CLEARED).filter(([, re]) => !re.test(eraseSrc)).map(([c]) => c);
    expect(missing, `стъпката липсва — колоната трябва да мине в RETAINED: ${missing.join(", ")}`).toEqual([]);
  });

  it("транскриптите се регенерират и за тикетите, на които човекът е бил назначен (K1/R2)", () => {
    expect(eraseSrc).toMatch(/ticket\.findMany\(\{ where: \{ assigneeId: uid, archiveHtml: \{ not: null \} \}/);
  });

  it("…и за тикетите, които човекът е затворил (3.18.4, „Closed by“ в транскрипта)", () => {
    expect(eraseSrc).toMatch(/ticket\.findMany\(\{ where: \{ closedById: uid, archiveHtml: \{ not: null \} \}/);
  });

  it("API ключовете само се отменят (revokedAt), не се трият — затова са в RETAINED", () => {
    expect(eraseSrc).toMatch(/tx\.apiKey\.updateMany\(\{ where: \{ userId: uid, revokedAt: null \}, data: \{ revokedAt: new Date\(\) \} \}\)/);
    expect(eraseSrc).not.toMatch(/tx\.apiKey\.deleteMany/);
  });
});

describe("Discord ID след /privacy delete — изреждането е пълно на всяко място", () => {
  for (const [where, text] of Object.entries(SOURCES)) {
    const lists = [...text.matchAll(DISCLOSURE)].map((m) => m[0]);

    it(`${where}: има изреждане „… remains … servers … own“`, () => {
      expect(lists.length, "изреждането липсва").toBeGreaterThanOrEqual(MIN_LISTS[where] || 1);
    });

    for (const [col, phrase] of Object.entries(RETAINED)) {
      it(`${where}: ${col} е казано (${phrase})`, () => {
        for (const l of lists) expect(l, `в изреждането липсва ${col}: «${l}»`).toMatch(phrase);
      });
    }

    it(`${where}: API ключовете са „revoked“, не в списъка на изтритото`, () => {
      expect(text).toMatch(/revoke[sd]? (?:your |their )?API keys/);
      expect(text, "„sessions, API keys“ в списъка на изтритото").not.toMatch(/sessions, (?:API )?keys\b/);
      expect(text, "API ключове в скобите на „removes your identity (…)“").not.toMatch(/identity \([^)]*API keys/);
    });
  }
});

// Каталогът на командите (публичната страница /commands и /help в бота) описва същия бутон.
// API ключовете се отменят, а не се махат със „самоличността“ — на всеки от 8-те езика.
const LANGS = ["bg", "de", "es", "fr", "it", "nl", "pl"];
const CATALOGS = {
  "каталог EN (backend)": "backend/src/data/commandsCatalog.js",
  "каталог EN (bot)": "bot/src/utils/commandsCatalog.js",
  "каталог EN (frontend)": "frontend/src/data/commandsCatalog.js",
  ...Object.fromEntries(LANGS.flatMap((l) => [
    [`каталог ${l} (bot)`, `bot/src/utils/commandsCatalogL10n/${l}.js`],
    [`каталог ${l} (frontend)`, `frontend/src/i18n/commandsCatalog/${l}.js`],
  ])),
};
/** Описанието на /privacy delete от файла на каталога (EN: полето description; l10n: стойността на ключа). */
function privacyDeleteText(src) {
  const l10n = src.match(/"\/privacy delete":\s*"((?:[^"\\]|\\.)*)"/);
  if (l10n) return l10n[1];
  const en = src.match(/"\/privacy delete"[\s\S]*?description:\s*"((?:[^"\\]|\\.)*)"/);
  return en ? en[1] : null;
}

describe("Каталогът на командите: /privacy delete отменя API ключовете", () => {
  for (const [where, file] of Object.entries(CATALOGS)) {
    it(`${where}: API ключовете не са в скобите на първия бутон и отмяната е казана`, () => {
      const text = privacyDeleteText(read(file));
      expect(text, "описанието на /privacy delete не е намерено").toBeTruthy();
      const firstList = text.match(/\(([^)]*)\)/)[1];
      expect(firstList, "API ключовете са в списъка на премахнатото").not.toMatch(/\bAPI\b/);
      expect(text, "отмяната на API ключовете липсва").toMatch(/\bAPI\b/);
    });
  }
  it("EN казва „revokes your API keys“; BG — „отменя API ключовете ви“", () => {
    for (const f of ["backend/src/data/commandsCatalog.js", "bot/src/utils/commandsCatalog.js", "frontend/src/data/commandsCatalog.js"]) {
      expect(privacyDeleteText(read(f))).toMatch(/revokes your API keys/);
    }
    for (const f of ["bot/src/utils/commandsCatalogL10n/bg.js", "frontend/src/i18n/commandsCatalog/bg.js"]) {
      expect(privacyDeleteText(read(f))).toMatch(/отменя API ключовете ви/);
    }
  });
});

// 3.18.1 (R4): и останалите текстове за същия бутон — документацията на сайта, ROPA и админ конзолата.
const OTHER_TEXTS = {
  "документацията (docsPages.js)": "frontend/src/data/docsPages.js",
  "ROPA (legal/ROPA.md)": "legal/ROPA.md",
  "админ конзолата (AdminOpsTabs.jsx)": "frontend/src/pages/AdminOpsTabs.jsx",
};
describe("Другите текстове за /privacy delete: ключовете се отменят, транскриптите — без името", () => {
  for (const [where, file] of Object.entries(OTHER_TEXTS)) {
    const text = norm(read(file));
    it(`${where}: API ключовете не са сред изтритото и отмяната е казана`, () => {
      expect(text, "„sessions, API keys“ в списъка на изтритото").not.toMatch(/sessions, (?:API )?keys\b/);
      expect(text, "API ключове в „identity: …“").not.toMatch(/identity: [^.;|]*API keys/);
      expect(text).toMatch(/revoke[sd]? (?:the user's |your |their )?API keys/);
    });
  }
  it("документацията: транскриптите се регенерират „without your name“, не „without your data“", () => {
    const text = norm(read("frontend/src/data/docsPages.js"));
    expect(text).not.toMatch(/rebuilt without your data/);
    expect(text).toMatch(/rebuilt without your name/);
  });
});
