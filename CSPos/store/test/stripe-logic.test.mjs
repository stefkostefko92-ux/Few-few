// Прегледът на Кодаджията (#553) върху лицензионния магазин — тестове първо.
// High: при adjustable_quantity купувачът сменя бройката на страницата на Stripe, а лицензът
// взимаше местата от metadata (поисканите преди плащането) → плаща 1, получава 20.
// Medium: маркерът за идемпотентност оставаше при грешка → Stripe ретрайва, а ефектът не идва никога.
// Medium: webhook без тайна приемаше неподписани събития извън NODE_ENV=production.

import { test } from "node:test";
import assert from "node:assert/strict";
import { seatsFromStripe, webhookMode, runOnce } from "../lib/stripe-logic.js";

const sub = (quantity) => ({ items: { data: [{ quantity }] } });
const items = (quantity) => ({ data: [{ quantity }] });

test("абонамент: местата са от абонамента в Stripe", () => {
  assert.equal(seatsFromStripe({ mode: "subscription", sub: sub(3) }), 3);
});

test("еднократно плащане: местата са от платения ред, не от metadata", () => {
  // поискани 20 при checkout, на страницата на Stripe бройката е свалена на 1 — платено е 1
  const session = { mode: "payment", metadata: { seats: "20" } };
  assert.equal(seatsFromStripe({ mode: session.mode, lineItems: items(1) }), 1);
});

test("липсваща бройка → отказ (fail closed), не 1 и не metadata", () => {
  assert.throws(() => seatsFromStripe({ mode: "payment", lineItems: { data: [] } }));
  assert.throws(() => seatsFromStripe({ mode: "subscription", sub: null }));
  assert.throws(() => seatsFromStripe({ mode: "setup" }));
});

test("бройка извън 1…MAX_SEATS или нецяла → отказ", () => {
  assert.throws(() => seatsFromStripe({ mode: "payment", lineItems: items(0) }));
  assert.throws(() => seatsFromStripe({ mode: "payment", lineItems: items(21) }));
  assert.throws(() => seatsFromStripe({ mode: "payment", lineItems: items(1.5) }));
});

test("webhook: с тайна — проверка на подписа", () => {
  assert.equal(webhookMode({ secret: "whsec_x", allowUnsigned: "1", nodeEnv: "production" }), "verify");
});

test("webhook: без тайна — отказ по подразбиране, дори извън production", () => {
  assert.equal(webhookMode({ secret: "", nodeEnv: undefined }), "refuse");
  assert.equal(webhookMode({ secret: undefined, nodeEnv: "development" }), "refuse");
});

test("webhook: неподписани само с изрично ALLOW_UNSIGNED_WEBHOOKS=1 и никога в production", () => {
  assert.equal(webhookMode({ secret: "", allowUnsigned: "1", nodeEnv: "development" }), "unsigned");
  assert.equal(webhookMode({ secret: "", allowUnsigned: "1", nodeEnv: "production" }), "refuse");
  assert.equal(webhookMode({ secret: "", allowUnsigned: "true", nodeEnv: "development" }), "refuse");
});

/** Маркерите в паметта — същият договор като claimEvent/releaseEvent в lib/db.js. */
function store() {
  const seen = new Set();
  return {
    claim: (id) => (seen.has(id) ? false : (seen.add(id), true)),
    release: (id) => void seen.delete(id),
    seen,
  };
}

test("събитието се обработва веднъж; повторната доставка се пропуска", async () => {
  const s = store();
  let n = 0;
  assert.equal(await runOnce(s, "evt_1", async () => void n++), true);
  assert.equal(await runOnce(s, "evt_1", async () => void n++), false);
  assert.equal(n, 1);
});

test("при грешка маркерът се маха — ретраят на Stripe стига до ефекта", async () => {
  const s = store();
  await assert.rejects(runOnce(s, "evt_2", async () => { throw new Error("Stripe API 503"); }));
  assert.equal(s.seen.has("evt_2"), false);
  let done = false;
  assert.equal(await runOnce(s, "evt_2", async () => { done = true; }), true);
  assert.equal(done, true);
});

// Вторият преглед на Кодаджията (#553).
import { fulfillsLicense, revokeRefs } from "../lib/stripe-logic.js";

test("лиценз дава и плащането с отложено потвърждение (SEPA и др.)", () => {
  assert.equal(fulfillsLicense("checkout.session.completed"), true);
  assert.equal(fulfillsLicense("checkout.session.async_payment_succeeded"), true);
  assert.equal(fulfillsLicense("checkout.session.async_payment_failed"), false);
  assert.equal(fulfillsLicense("invoice.paid"), false);
});

test("пълно връщане: отнемане по PaymentIntent и по фактурата (абонамент)", () => {
  const ev = { type: "charge.refunded", data: { object: { refunded: true, payment_intent: "pi_1", invoice: "in_1" } } };
  assert.deepEqual(revokeRefs(ev), { paymentIntent: "pi_1", invoice: "in_1" });
});

test("частично връщане не отнема лиценза", () => {
  const ev = { type: "charge.refunded", data: { object: { refunded: false, payment_intent: "pi_1" } } };
  assert.equal(revokeRefs(ev), null);
});

test("чарджбек (Dispute): отнемане по PaymentIntent, фактурата се търси през него", () => {
  const ev = { type: "charge.dispute.created", data: { object: { payment_intent: { id: "pi_2" }, charge: "ch_2" } } };
  assert.deepEqual(revokeRefs(ev), { paymentIntent: "pi_2", invoice: null });
});

test("без PaymentIntent и фактура → нищо за отнемане", () => {
  assert.equal(revokeRefs({ type: "charge.dispute.created", data: { object: {} } }), null);
});

// Третият преглед на Кодаджията (#553, Low).
import { withinSeats, pruneHits } from "../lib/stripe-logic.js";

test("намалени места: само първите N активирани каси (по време на активиране) се подновяват", () => {
  const active = ["dev-a", "dev-b", "dev-c"]; // подредени по activatedAt
  assert.equal(withinSeats(active, "dev-a", 1), true);
  assert.equal(withinSeats(active, "dev-b", 1), false);
  assert.equal(withinSeats(active, "dev-c", 3), true);
  assert.equal(withinSeats(active, "dev-x", 3), false, "неактивирано устройство");
});

test("броячът за rate limit не расте без граница — старите записи падат", () => {
  const hits = new Map([["1.1.1.1", { n: 3, t: 0 }], ["2.2.2.2", { n: 1, t: 50_000 }]]);
  pruneHits(hits, 70_000, 60_000);
  assert.deepEqual([...hits.keys()], ["2.2.2.2"]);
});
