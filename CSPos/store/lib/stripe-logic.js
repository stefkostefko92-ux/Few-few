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
