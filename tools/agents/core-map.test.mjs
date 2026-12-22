// core-map.test.mjs — ядро: пари, фискал, вход, медицински данни, схема; листа: изгледи, стилове, тестове.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isCore, coreReport, planReviewHint, ultrareviewHint } from "./core-map.mjs";

test("ядро в реалните продукти", () => {
  for (const f of ["CSPos/src/lib/fiscal/erpnet.ts", "CSPos/src/app/api/sales/[id]/storno/route.ts", "linketto/src/app/api/stripe/webhook/route.ts",
    "medqr/src/routes/emergency.js", "medqr/src/webauthn.js", "treydar/src/risk.js", "zabobovdol/prisma/schema.prisma", "CSPos/src/lib/money.ts"]) assert.ok(isCore(f), f);
});

test("листа: изгледи, страници, стилове, тестове, агентският слой", () => {
  for (const f of ["medqr/src/views/emergency.ejs", "CSPos/src/app/login/page.tsx", "linketto/src/components/Checkout.css", "CSPos/src/lib/fiscal/erpnet.test.ts",
    "medqr/public/webauthn.js", ".claude/hooks/session-dod.mjs", "tools/commerce/stripe-lint.mjs", "zabobovdol/README.md"]) assert.equal(isCore(f), false, f);
});

test("ядро без тест в същия продукт се вижда; тест в същия продукт го покрива", () => {
  const a = coreReport(["CSPos/src/lib/fiscal/erpnet.ts", "CSPos/src/app/(app)/page.tsx"]);
  assert.deepEqual(a.coreWithoutTest, ["CSPos/src/lib/fiscal/erpnet.ts"]);
  const b = coreReport(["CSPos/src/lib/fiscal/erpnet.ts", "CSPos/src/lib/__tests__/fiscal.test.ts"]);
  assert.deepEqual(b.coreWithoutTest, []);
  const c = coreReport(["CSPos/src/lib/fiscal/erpnet.ts", "medqr/src/routes/emergency.test.js"]);
  assert.equal(c.coreWithoutTest.length, 1, "тест в друг продукт не покрива");
});

test("ядро → подсказка за втори преглед на плана преди кода; листо → нищо", () => {
  const hint = planReviewHint(coreReport(["CSPos/src/lib/fiscal/erpnet.ts"]));
  assert.match(hint, /втори наш агент преди кода/);
  for (const w of ["Разбивача", "Качествения", "razpit", "тест първо"]) assert.ok(hint.includes(w), w);
  assert.equal(planReviewHint(coreReport(["CSPos/src/app/(app)/page.tsx", "zabobovdol/README.md"])), "");
  assert.equal(planReviewHint(null), "");
});

test("ядро → Ultrareview по избор: PR режим, само с „да“ на собственика, цената, без публикуване по подразбиране (24.11.2026)", () => {
  const h = ultrareviewHint(coreReport(["CSPos/src/lib/money.ts"]), 481);
  assert.match(h, /\/code-review ultra 481/, "PR режим с номера");
  assert.match(h, /„да“ на собственика/);
  assert.match(h, /usage credits/);
  assert.match(h, /клонира PR-а от GitHub/, "не качва работното дърво");
  assert.match(h, /без --post/);
  assert.ok(!/\$\s?\d/.test(h), "сумите живеят само в claims.json ultrareview-pricing (преглед на PR #482)");
  assert.match(h, /claims\.json ultrareview-pricing/);
  assert.match(h, /пазачът го спира/, "от Bash — никога");
  assert.match(ultrareviewHint(coreReport(["CSPos/src/lib/money.ts"])), /\/code-review ultra <номер на PR>/, "без номер — шаблон");
  assert.equal(ultrareviewHint(coreReport(["CSPos/src/app/login/page.tsx"])), "", "листа — нищо");
  assert.equal(ultrareviewHint(null), "");
});

test("лични данни без ключова дума: Ловец (допустимост, „не ме търсете“, отписване) и Отговорко (писмата) са ядро", () => {
  for (const f of ["lovets/src/compliance/verdict.ts", "lovets/src/registry/keys.ts", "lovets/src/draft/first-email.ts",
    "lovets/src/draft/unsubscribe.ts", "lovets/src/http/public-routes.ts", "lovets/src/store/prisma.ts", "lovets/src/check/service.ts",
    "otgovorko/src/inbound/brevo.ts", "otgovorko/src/tickets/prisma.ts", "otgovorko/src/draft/guard.ts", "otgovorko/src/http/inbound-routes.ts"]) {
    assert.ok(isCore(f), f);
  }
  for (const f of ["lovets/public/app.js", "lovets/tests/first-email.test.ts", "otgovorko/public/app.js", "lovets/SPEC.md"]) {
    assert.equal(isCore(f), false, f);
  }
});

test("Supreme Bot: файловете с отговори, тикети и изтриване по искане са ядро, страниците — листа", () => {
  for (const f of ["backend/src/lib/dsr.js", "backend/src/lib/textAtRest.js", "backend/src/lib/transcriptAtRest.js", "backend/src/lib/appTranscript.js",
    "backend/src/lib/formDelete.js", "backend/src/lib/publicRows.js", "backend/src/routes/forms.js", "backend/src/routes/applications.js",
    "backend/src/routes/tickets.js", "backend/src/routes/archive.js", "backend/src/routes/export.js", "backend/src/services/applicationSubmit.js",
    "backend/src/utils/archive.js", "backend/src/jobs/dataRetention.js", "backend/src/jobs/whitelabelToken.js"]) {
    assert.ok(isCore(`SupremeDiscordBot/${f}`), f);
  }
  for (const f of ["frontend/src/pages/FormsPage.jsx", "bot/src/utils/game.js", "backend/src/data/commandsCatalog.js"]) {
    assert.ok(!isCore(`SupremeDiscordBot/${f}`), f);
  }
});
