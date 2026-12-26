// frontend/src/__tests__/i18n318Notices.test.js
// 3.18.0 · KB1 — служебното известие (POST /api/admin/notices) във фронтенда.
//
// Случаят: пращането вървеше синхронно в HTTP заявката; при повече получатели nginx връща
// 504 след 60 s, пращането продължава, а картата показваше обща грешка — човекът натиска
// „Send“ пак и писмата тръгват втори път.
//
// ДОГОВОР с backend-а (Стражата пише маршрута паралелно):
//   • 202 { status: "started", hash }   → пращането започна; НЕ пращай пак;
//   • 409 { code: "DUPLICATE_NOTICE" }  → същото известие вече е пратено в последните 24 ч;
//   • 504 / мрежова грешка / изтекло време → заявката изтече, известието може още да се праща —
//     провери одита преди нов опит.
// Админ конзолата е само на английски (AdminOpsTabs.jsx, изключена от i18n), затова текстовете
// са английски константи в самата страница.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { NOTICE_OUTCOMES, noticeSentKind, noticeErrorKind } from "../pages/AdminOpsTabs.jsx";
import { DASHBOARD_LOCALES } from "../i18n/dashboard/all.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const err = (status, data = {}) => ({ response: { status, data } });

describe("KB1 — изходът от пращането", () => {
  it("202 { status: \"started\", hash } → „started“", () => {
    expect(noticeSentKind({ status: "started", hash: "a".repeat(64) })).toBe("started");
  });

  it("стар синхронен отговор с броячи → „sent“ (съвместимост, докато backend-ът се смени)", () => {
    expect(noticeSentKind({ sent: 3, failed: 0, recipients: 3 })).toBe("sent");
    expect(noticeSentKind(undefined)).toBe("sent");
  });

  it("409 DUPLICATE_NOTICE → „duplicate“", () => {
    expect(noticeErrorKind(err(409, { code: "DUPLICATE_NOTICE" }))).toBe("duplicate");
  });

  it("504, мрежова грешка и изтекло време → „timeout“", () => {
    expect(noticeErrorKind(err(504))).toBe("timeout");
    expect(noticeErrorKind({ message: "Network Error", code: "ERR_NETWORK" })).toBe("timeout");
    expect(noticeErrorKind({ message: "timeout of 60000ms exceeded", code: "ECONNABORTED" })).toBe("timeout");
    expect(noticeErrorKind({ code: "ETIMEDOUT" })).toBe("timeout");
  });

  it("другите грешки не се маскират като един от трите случая", () => {
    expect(noticeErrorKind(err(409, { code: "NOTICE_IN_PROGRESS" }))).toBeNull();
    expect(noticeErrorKind(err(503, { code: "MAIL_DISABLED" }))).toBeNull();
    expect(noticeErrorKind(err(403, { code: "MFA_STEP_UP" }))).toBeNull();
    expect(noticeErrorKind(err(400, { code: "INVALID_NOTICE" }))).toBeNull();
    expect(noticeErrorKind(err(500))).toBeNull();
    expect(noticeErrorKind(undefined)).toBeNull();
  });
});

describe("KB1 — текстовете казват какво да направи човекът", () => {
  it("started: пращането започна, не го пращай пак, резултатът е в одита", () => {
    expect(NOTICE_OUTCOMES.started).toMatch(/started/i);
    expect(NOTICE_OUTCOMES.started).toMatch(/do not send it again/i);
    expect(NOTICE_OUTCOMES.started).toMatch(/audit log/i);
  });

  it("duplicate: вече е пратено в последните 24 часа и не е пратено пак", () => {
    expect(NOTICE_OUTCOMES.duplicate).toMatch(/already sent/i);
    expect(NOTICE_OUTCOMES.duplicate).toMatch(/24 hours/);
    expect(NOTICE_OUTCOMES.duplicate).toMatch(/not sent again/i);
  });

  it("timeout: заявката изтече, известието може още да се праща — провери одита преди нов опит", () => {
    expect(NOTICE_OUTCOMES.timeout).toMatch(/timed out/i);
    expect(NOTICE_OUTCOMES.timeout).toMatch(/may still be sending/i);
    expect(NOTICE_OUTCOMES.timeout).toMatch(/audit log before/i);
    expect(NOTICE_OUTCOMES.timeout).not.toMatch(/please try again/i); // не подканя сляпо към повторение (adminErr)
  });
});

describe("KB1 — картата ползва трите случая", () => {
  const src = readFileSync(join(SRC, "pages", "AdminOpsTabs.jsx"), "utf8");
  const card = src.slice(src.indexOf("export function CustomerNoticeCard"), src.indexOf("// ═══ SYSTEM"));

  it("грешката при Send минава през noticeErrorKind, успехът — през noticeSentKind", () => {
    expect(card).toMatch(/noticeErrorKind\(e\)/);
    expect(card).toMatch(/noticeSentKind\(r\)/);
  });

  it("изходът се показва в областта role=status (не само в тост, който изчезва)", () => {
    const status = card.slice(card.indexOf('role="status"'));
    expect(status).toMatch(/NOTICE_OUTCOMES\[outcome\.kind\]/);
  });

  it("при 202 не се показва „Sent 0 of 0“: броячите се показват само при синхронен отговор", () => {
    expect(card).toMatch(/kind === "started"/);
  });
});

// F5 (3.18.0) — при 409 DUPLICATE_NOTICE човекът може съзнателно да прати пак: бутон
// „Send again anyway“ → ConfirmDialog (необратимо) → същото тяло с force: true.
const LANGS = ["en", "bg", "de", "es", "fr", "it", "nl", "pl"];
describe("F5 — „Send again anyway“ след 409 DUPLICATE_NOTICE", () => {
  const src = readFileSync(join(SRC, "pages", "AdminOpsTabs.jsx"), "utf8");
  const card = src.slice(src.indexOf("export function CustomerNoticeCard"), src.indexOf("// ═══ SYSTEM"));

  it.each(LANGS)("ключът admin.notices.sendAgainAnyway е преведен (%s)", (lang) => {
    const v = DASHBOARD_LOCALES[lang]["admin.notices.sendAgainAnyway"];
    expect(typeof v).toBe("string");
    expect(v.trim().length).toBeGreaterThan(0);
    if (lang !== "en") expect(v).not.toBe(DASHBOARD_LOCALES.en["admin.notices.sendAgainAnyway"]);
  });

  it("бутонът е само при „duplicate“ и минава през ConfirmDialog", () => {
    expect(card).toMatch(/outcome\?\.kind === "duplicate"/);
    expect(card).toMatch(/admin\.notices\.sendAgainAnyway/);
    expect(card).toMatch(/setConfirmForce\(true\)/);
    expect(card).toMatch(/open=\{confirmForce\}/);
  });

  it("повторното пращане е същото тяло с force: true (не dryRun)", () => {
    expect(card).toMatch(/\{ \.\.\.body\(false\), force: true \}/);
  });
});

// LR1 (3.18.0) — Brevo се ползва от деня, в който е зададен ключът за e-mail (не преди 3.18.0);
// писмата са само текст, а статистиката за отваряния и кликове (ако има такава) е анонимна.
// RT3-2: не твърдим „проследяването е изключено“ — removeTrackingPixel работи само при Enterprise,
// а contactPixelTrackingConsent:false само анонимизира (backend/src/lib/mailer.js).
// Едно правило навсякъде (legal/DPA.md 4.2/4.3).
describe("LR1 — privacy.sub.brevo в 8-те езика", () => {
  it.each(LANGS)("не казва „планиран/още не се ползва“ и назовава 3.18.0 (%s)", (lang) => {
    const v = DASHBOARD_LOCALES[lang]["privacy.sub.brevo"];
    expect(v).toMatch(/3\.18\.0/);
    expect(v).not.toMatch(/planned|планиран|geplant|previsto|prévu|gepland|planowany|not in use yet|още не|noch nicht|aún no|pas encore|non ancora|nog niet|jeszcze nie/i);
  });

  it.each(LANGS)("не обещава изключено проследяване, а анонимна статистика (%s)", (lang) => {
    const v = DASHBOARD_LOCALES[lang]["privacy.sub.brevo"];
    expect(v).not.toMatch(/tracking is off|switched off|изключено|ausgeschaltet|desactivado|désactivé|disattivato|staat uit|wyłączone/i);
    expect(v).toMatch(/anonymis|анонимна|anonimiz|anonymisé|geanonimiseerd|anonimizowane/i);
  });

  it("en: формулировката съвпада с Privacy §5 и DPA", () => {
    const v = DASHBOARD_LOCALES.en["privacy.sub.brevo"];
    expect(v).toMatch(/from the day the email key is set/);
    expect(v).toMatch(/not before 3\.18\.0/);
    expect(v).toMatch(/any open and click statistics are anonymised/i);
    expect(v).not.toMatch(/tracking is off/i);
  });
});
