// revenueLedger.test.js — ПЛАЩАНИЯТА ВЛИЗАТ ВЪВ ФИНАНСОВИЯ РЕГИСТЪР (одит 2026-08-04).
//
// Произходът: в `invoice.paid` един клон правеше `break` ПРЕДИ записа в `paymentLog`, а
// `calculateMRR()` (routes/admin.js) агрегира точно `paymentLog` — плащането ставаше
// невидимо в отчета. Пазим сървърния запис: вътре в идемпотентната транзакция, сумата от
// фактурата, ключът е фактурата.
//
// 3.18.0 (спец Д2): Agency е махнат. Плащане по бивш агенционен абонамент НЕ се записва
// в `payment_logs` (няма сървър, на който да принадлежи) — то отива в одита и до
// собственика, а refund-ът е в Stripe Dashboard.
//
// Втората находка от същия одит — че `AffiliateReferral` не се създаваше никъде, значи
// комисионните не се начисляваха никога — е ЗАТВОРЕНА по друг начин: собственикът реши
// (07.08.2026) афилиейт програмата да отпадне изцяло, вместо да се дострои. Виж
// миграция `20260816000000_v39_drop_affiliate`. Затова тук няма афилиейт тестове —
// тест за махната функция е тест, който пази мъртъв код.
//
// Тестовете съдят ИЗХОДНИЯ КОД, защото истинските пътища искат жив Stripe + база. Това е
// съзнателен компромис: пази точно регресията (връщане на `break` преди записа), без да
// симулира половин Stripe.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const schema = readFileSync(join(BACKEND, "prisma", "schema.prisma"), "utf8");

/**
 * Маха коментарите, ЗАПАЗВАЙКИ низовете (пътища като `https://…` не са коментар).
 *
 * Без това тестът чете ПРОЗА. Доказано с мутация: махнах самия `paymentLog.create`, а
 * тестът остана зелен — регексът се хващаше за думите „paymentLog.create" в обяснителния
 * коментар точно над него. Коментар, който описва поправката, не е поправката.
 */
function stripComments(src) {
  let out = "", i = 0;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { i += 2; while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++; i += 2; continue; }
    if (c === '"' || c === "'" || c === "`") {
      const q = c; out += src[i++];
      while (i < src.length) {
        out += src[i];
        if (src[i] === "\\") { out += src[++i] ?? ""; i++; continue; }
        if (src[i] === q) { i++; break; }
        i++;
      }
      continue;
    }
    out += src[i++];
  }
  return out;
}

const stripeRoute = stripComments(readFileSync(join(BACKEND, "src", "routes", "stripe.js"), "utf8"));

/** Тялото на `case "invoice.paid"` — до следващия `case`. */
function invoicePaidBlock() {
  const start = stripeRoute.indexOf('case "invoice.paid":');
  expect(start).toBeGreaterThan(-1);
  const next = stripeRoute.indexOf("case \"", start + 20);
  return stripeRoute.slice(start, next > 0 ? next : undefined);
}

/** Блокът `{ … }`, който почва от първата `{` след `from`, изрязан по БАЛАНС НА СКОБИ. */
function balancedFrom(block, from, what) {
  const open = block.indexOf("{", from);
  let depth = 0;
  for (let i = open; i < block.length; i++) {
    if (block[i] === "{") depth++;
    else if (block[i] === "}" && --depth === 0) return block.slice(open, i + 1);
  }
  throw new Error(`незатворено тяло: ${what}`);
}

/**
 * Тялото на `runOnce(async (tx) => { … })` в СЪРВЪРНИЯ клон на `invoice.paid`.
 *
 * Изискването е ПРИНАДЛЕЖНОСТ — записът да е вътре в същата идемпотентна транзакция, —
 * а не РАЗПОЛОЖЕНИЕ спрямо някой `break`. Броенето на скоби е коректно само върху
 * източник БЕЗ коментари — затова `stripeRoute` минава през `stripComments`.
 */
function serverRunOnceBody() {
  const block = invoicePaidBlock();
  const serverIdx = block.indexOf("const server = await prisma.server.findFirst");
  expect(serverIdx).toBeGreaterThan(-1);
  const runOnceIdx = block.indexOf("runOnce(", serverIdx);
  expect(runOnceIdx).toBeGreaterThan(-1);
  return balancedFrom(block, block.indexOf("=>", runOnceIdx), "runOnce в сървърния клон");
}

/** Легаси клонът за бивш агенционен абонамент (`if (isLegacyAgencyInvoice(invoice)) { … }`). */
function legacyBranch() {
  const block = invoicePaidBlock();
  const idx = block.indexOf("isLegacyAgencyInvoice(invoice)");
  expect(idx).toBeGreaterThan(-1);
  return balancedFrom(block, idx, "легаси клона");
}

const paymentLogModel = () => {
  const start = schema.indexOf("model PaymentLog");
  expect(start).toBeGreaterThan(-1);
  return schema.slice(start, schema.indexOf("\n}", start) + 2);
};

describe("самият помощник (иначе тестовете под него не значат нищо)", () => {
  it("маха коментарите, но НЕ реже низовете", () => {
    expect(stripComments('a; // paymentLog.create\nb;')).toBe("a; \nb;");
    expect(stripComments('const u = "https://x/y"; /* c */ z;')).toBe('const u = "https://x/y";  z;');
    expect(stripComments("`a // не коментар`;")).toBe("`a // не коментар`;");
  });
});

describe("сървърните плащания влизат във финансовия регистър", () => {
  it("записът е ВЪТРЕ в идемпотентната транзакция на сървърния клон", () => {
    expect(serverRunOnceBody()).toMatch(/paymentLog\.upsert/);
  });

  it("сумата идва от фактурата (сървърна, цели центове) — никога от клиента", () => {
    const seg = serverRunOnceBody();
    expect(seg).toMatch(/amount:\s*invoice\.amount_paid/);
    expect(seg).not.toMatch(/parseFloat|Number\(req\.|req\.body/);
  });

  it("идемпотентност: фактурата е ключът, не броячът", () => {
    expect(serverRunOnceBody()).toMatch(/where:\s*\{\s*stripeInvoiceId:\s*invoice\.id\s*\}/);
    expect(paymentLogModel()).toMatch(/stripeInvoiceId\s+String\?\s+@unique/);
  });

  it("схемата: редът е за сървър, с индекс по сървър, без агенционна колона (Б7)", () => {
    const model = paymentLogModel();
    expect(model).toMatch(/serverId\s+String\?/);
    expect(model).toMatch(/@@index\(\[serverId\]\)/);
    expect(model).not.toMatch(/\bagencyId\b/);
  });
});

describe("3.18.0 — бивш агенционен абонамент не влиза в регистъра (Д2)", () => {
  it("легаси клонът не пише в payment_logs и не пипа сървър", () => {
    const seg = legacyBranch();
    expect(seg).not.toMatch(/paymentLog\./);
    expect(seg).not.toMatch(/\.server\.(update|updateMany|upsert)/);
  });

  it("легаси клонът минава през runOnce (одит, идемпотентен по event.id) и спира таксуването", () => {
    const seg = legacyBranch();
    expect(seg).toMatch(/legacyAudit\(/);
    expect(seg).toMatch(/cancelSubscriptionNow\(/);
    expect(seg).not.toMatch(/refunds\.create/);
  });
});

describe("афилиейт програмата е махната — не се връща през тази поправка", () => {
  it("stripe.js няма нито едно афилиейт обръщение", () => {
    expect(stripeRoute).not.toMatch(/affiliate/i);
  });

  it("схемата няма афилиейт модели", () => {
    expect(schema).not.toMatch(/model\s+Affiliate/);
  });
});
