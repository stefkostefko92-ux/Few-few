// frontend/src/__tests__/i18n318.test.js
// 3.18.0 · финално ревю — текстове на таблото на 8 езика (Преводача):
//   • KB — 503 PORTAL_UNAVAILABLE от портала за плащания показваше суровия английски текст на
//          backend-а на всеки език. Сега: ключ „premium.portalUnavailable“ с {email}.
//   • KC — „privacy.retainedLabel“ („Retained for legal obligations:“) подвеждаше за правното
//          основание: под него стоят и Discord ID-та в записи на операторите на сървърите
//          (легитимен интерес), не само платежни записи (законово задължение). Тялото разделя двете.
//   • KD — платежните записи: „поне 7 години, както изисква счетоводното право“ и бившите
//          Agency фактури в нашия Stripe акаунт; вместо „7 години по данъчното право на ЕС“.
// Текстовете се пазят с ФАКТИ (маркери по език), не с цели изречения — освен английското
// изречение за платежните записи, което е договорено дословно (същото е в бота и в политиката).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DASHBOARD_LOCALES } from "../i18n/dashboard/all";
import { portalErrorText, BILLING_EMAIL } from "../pages/PremiumPage.jsx";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOCALES = Object.keys(DASHBOARD_LOCALES);
const fakeT = (loc) => (key, vars) =>
  String(DASHBOARD_LOCALES[loc][key] ?? key).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m));

// ── KB ──────────────────────────────────────────────────────────────────────
const RAW_PORTAL = "Billing management is temporarily unavailable. Try again in a few minutes, or email info@carbonstealth.eu to cancel.";
const portal503 = { response: { status: 503, data: { code: "PORTAL_UNAVAILABLE", error: RAW_PORTAL } } };

describe("KB — 503 PORTAL_UNAVAILABLE на езика на човека", () => {
  it("имейлът за отказ е info@carbonstealth.eu (същият като в backend-а)", () => {
    expect(BILLING_EMAIL).toBe("info@carbonstealth.eu");
  });

  it.each(LOCALES)("%s: „premium.portalUnavailable“ съществува и носи {email} точно веднъж", (loc) => {
    const v = DASHBOARD_LOCALES[loc]["premium.portalUnavailable"];
    expect(typeof v).toBe("string");
    expect(v.match(/\{email\}/g)).toHaveLength(1);
  });

  it.each(LOCALES.filter((l) => l !== "en"))("%s: преводът не е английският текст", (loc) => {
    expect(DASHBOARD_LOCALES[loc]["premium.portalUnavailable"]).not.toBe(DASHBOARD_LOCALES.en["premium.portalUnavailable"]);
  });

  it.each(LOCALES)("%s: при 503 PORTAL_UNAVAILABLE се показва преведеният текст с имейла, не суровият", (loc) => {
    const text = portalErrorText(portal503, fakeT(loc));
    expect(text).toContain("info@carbonstealth.eu");
    expect(text).not.toContain("{email}");
    if (loc !== "en") expect(text).not.toBe(RAW_PORTAL);
    expect(text).toBe(DASHBOARD_LOCALES[loc]["premium.portalUnavailable"].replace("{email}", "info@carbonstealth.eu"));
  });

  it("друг код (или друг статус) не се подменя: пак текстът на сървъра или общият", () => {
    const t = fakeT("bg");
    expect(portalErrorText({ response: { status: 404, data: { error: "Server not found" } } }, t)).toBe("Server not found");
    expect(portalErrorText({ response: { status: 500, data: { code: "PORTAL_UNAVAILABLE" } } }, t)).toBe(DASHBOARD_LOCALES.bg["auto.actionFailed"]);
    expect(portalErrorText(new Error("Network Error"), t)).toBe(DASHBOARD_LOCALES.bg["auto.actionFailed"]);
  });

  it("PremiumPage показва грешката на портала през portalErrorText", () => {
    const src = readFileSync(join(SRC, "pages", "PremiumPage.jsx"), "utf8");
    expect(src).toMatch(/onError:\s*\(err\)\s*=>\s*toast\.error\(portalErrorText\(err,\s*t\)\)/);
  });
});

// ── KC ──────────────────────────────────────────────────────────────────────
// Етикетът не бива да казва „за законови задължения“ — под него има и чужди записи.
const LABEL_LEGAL =
  /legal obligation|rechtlichen Verpflichtung|obligaciones legales|obligations légales|obblighi legali|wettelijke verplichting|obowiązków prawnych|законови задължения/i;
const BODY_LEGAL_OBLIGATION = {
  en: /legal obligation/i,
  bg: /законово задължение/i,
  de: /rechtliche[nr]? Verpflichtung/i,
  es: /obligación legal/i,
  fr: /obligation légale/i,
  it: /obbligo legale/i,
  nl: /wettelijke verplichting/i,
  pl: /obowiązek prawny|obowiązku prawnego/i,
};
const BODY_LEGITIMATE_INTEREST = {
  en: /legitimate interest/i,
  bg: /легитимн\S* интерес/i,
  de: /berechtigte[nm]? Interesse/i,
  es: /interés legítimo/i,
  fr: /intérêt légitime/i,
  it: /legittimo interesse|interesse legittimo/i,
  nl: /gerechtvaardigd belang/i,
  pl: /prawnie uzasadnion\S* interes/i,
};
// Операторите на сървърите — чии са записите с Discord ID.
const BODY_OPERATORS = {
  en: /operators of the servers/i,
  bg: /операторите на сървърите/i,
  de: /Betreiber/i,
  es: /operadores de los servidores/i,
  fr: /opérateurs des serveurs/i,
  it: /operatori dei server/i,
  nl: /beheerders van de servers/i,
  pl: /operatorów serwerów/i,
};

describe("KC — какво остава след изтриването и на какво основание", () => {
  it("английският етикет е „What stays after deletion:“", () => {
    expect(DASHBOARD_LOCALES.en["privacy.retainedLabel"]).toBe("What stays after deletion:");
  });

  it.each(LOCALES)("%s: етикетът не твърди, че всичко остава „за законови задължения“", (loc) => {
    expect(DASHBOARD_LOCALES[loc]["privacy.retainedLabel"]).not.toMatch(LABEL_LEGAL);
  });

  it.each(LOCALES)("%s: тялото разделя основанията — законово задължение и легитимен интерес на операторите", (loc) => {
    const body = DASHBOARD_LOCALES[loc]["privacy.retainedBody"];
    expect(body).toMatch(BODY_LEGAL_OBLIGATION[loc]);
    expect(body).toMatch(BODY_LEGITIMATE_INTEREST[loc]);
    expect(body).toMatch(BODY_OPERATORS[loc]);
  });
});

// ── KD ──────────────────────────────────────────────────────────────────────
const BILLING_SENTENCE_EN =
  "Billing records are not deleted automatically: we keep them for at least 7 years, as accounting law requires. For former Agency plans, the invoices are kept in our Stripe account, not in Supreme's database.";
// Старото „7 години по данъчното право на ЕС“ — на всеки език.
const OLD_TAX =
  /EU tax law|данъчното право на ЕС|EU-Steuerrecht|legislación fiscal de la UE|droit fiscal de l'UE|normativa fiscale dell'UE|belastingrecht van de EU|prawem podatkowym UE/i;

describe("KD — платежните записи: поне 7 години, счетоводно право, Agency фактурите в Stripe", () => {
  it("английският текст носи договореното изречение дословно", () => {
    expect(DASHBOARD_LOCALES.en["privacy.retainedBody"]).toContain(BILLING_SENTENCE_EN);
  });

  it.each(LOCALES)("%s: без „7 години по данъчното право на ЕС“; числото 7, Agency и Stripe са на място", (loc) => {
    const body = DASHBOARD_LOCALES[loc]["privacy.retainedBody"];
    expect(body).not.toMatch(OLD_TAX);
    expect(body.match(/\d+/g)).toEqual(["7"]);
    expect(body).toContain("Agency");
    expect(body).toContain("Stripe");
  });
});
