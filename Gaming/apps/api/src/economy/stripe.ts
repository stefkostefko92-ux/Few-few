import Stripe from "stripe";
import { env } from "../env.js";

/**
 * Stripe client. Lazily constructed so the API boots without billing in dev;
 * `requireStripe()` throws a typed 503-able error when unconfigured.
 */
let client: Stripe | null = null;

/**
 * The shop sells only when BOTH keys are set. With the secret key alone the
 * checkout charged the card while `/webhooks/stripe` answered 503 — nothing was
 * ever credited and Stripe stopped retrying after ~3 days: paid, not delivered.
 */
export function stripeEnabled(e: { STRIPE_SECRET_KEY: string; STRIPE_WEBHOOK_SECRET: string } = env): boolean {
  return Boolean(e.STRIPE_SECRET_KEY && e.STRIPE_WEBHOOK_SECRET);
}

/** The API key alone — enough to CANCEL a subscription (GDPR erasure), which
 *  must happen even while the shop itself stays closed. */
export function stripeKeyConfigured(e: { STRIPE_SECRET_KEY: string } = env): boolean {
  return Boolean(e.STRIPE_SECRET_KEY);
}

export function getStripe(): Stripe {
  if (!env.STRIPE_SECRET_KEY) {
    throw new Error("stripe_not_configured");
  }
  // Use the SDK's bundled pinned API version (account default) — avoids a
  // brittle version literal that drifts with the stripe package.
  // Bound network calls (webhook handlers call Stripe inline) and retry transient
  // failures so a slow Stripe API can't hang a request or the webhook.
  client ??= new Stripe(env.STRIPE_SECRET_KEY, { typescript: true, timeout: 8_000, maxNetworkRetries: 2 });
  return client;
}
