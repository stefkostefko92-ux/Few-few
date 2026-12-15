// Чисти правила на магазина около Stripe — без мрежа и без база, за да се тестват
// (test/stripe-logic.test.mjs). Прегледът на Кодаджията (#553).

import { MAX_SEATS } from "./plans.js";

/**
 * Броят каси, които купувачът РЕАЛНО е платил. При adjustable_quantity бройката се сменя
 * на страницата на Stripe, затова metadata (поисканото преди плащането) не важи никога.
 * Абонамент → количеството в абонамента; еднократно → количеството на платения ред
 * (`checkout.sessions.listLineItems`). Без валидна бройка → грешка (fail closed).
 */
export function seatsFromStripe({ mode, sub, lineItems }) {
  const q =
    mode === "subscription"
      ? sub?.items?.data?.[0]?.quantity
      : mode === "payment"
        ? lineItems?.data?.[0]?.quantity
        : undefined;
  if (!Number.isInteger(q) || q < 1 || q > MAX_SEATS) {
    throw new Error(`невалиден брой каси от Stripe (${mode}: ${q})`);
  }
  return q;
}

/**
 * Как се приема webhook: "verify" (подпис), "unsigned" (само локално, с изрично
 * ALLOW_UNSIGNED_WEBHOOKS=1, никога в production) или "refuse".
 */
export function webhookMode({ secret, allowUnsigned, nodeEnv }) {
  if (secret) return "verify";
  if (allowUnsigned === "1" && nodeEnv !== "production") return "unsigned";
  return "refuse";
}

/**
 * Изпълнява ефекта на събитие точно веднъж: маркерът е първи, а при грешка се маха,
 * за да може ретраят на Stripe да стигне до ефекта. Връща false за вече обработено.
 */
export async function runOnce({ claim, release }, eventId, effect) {
  if (!claim(eventId)) return false;
  try {
    await effect();
  } catch (err) {
    release(eventId);
    throw err;
  }
  return true;
}

/**
 * Събития, които дават лиценз. При метод с отложено потвърждение (SEPA, банков превод)
 * `checkout.session.completed` идва с payment_status "unpaid", а платеното състояние — като
 * отделно `checkout.session.async_payment_succeeded` (docs.stripe.com/checkout/fulfillment).
 */
export function fulfillsLicense(type) {
  return type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded";
}

const idOf = (x) => (typeof x === "string" ? x : x?.id ?? null);

/**
 * Към какво се отнася пълно връщане или чарджбек. При абонамент лицензът няма PaymentIntent
 * (сесията е в режим subscription) — затова се връща и фактурата, а сървърът стига до
 * абонамента през нея. Частично връщане → null (не отнемаме).
 */
export function revokeRefs(event) {
  const obj = event?.data?.object ?? {};
  if (event?.type === "charge.refunded" && !obj.refunded) return null;
  const paymentIntent = idOf(obj.payment_intent);
  const invoice = idOf(obj.invoice);
  if (!paymentIntent && !invoice) return null;
  return { paymentIntent, invoice };
}

/**
 * Само първите `seats` активни устройства (по време на активиране) получават лиценз — при
 * намалени места вече активираните над бройката спират да се подновяват (третият преглед, #553).
 */
export function withinSeats(activeDeviceIds, deviceId, seats) {
  const i = activeDeviceIds.indexOf(deviceId);
  return i >= 0 && i < seats;
}

/** Маха записите на rate limit-а, по-стари от прозореца — Map-ът не расте без граница. */
export function pruneHits(hits, now, windowMs) {
  for (const [ip, rec] of hits) if (now - rec.t > windowMs) hits.delete(ip);
}
