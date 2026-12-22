// backend/src/lib/legacyAgency.js
// 3.18.0 — Agency е махнат (docs/AGENCY_REMOVAL_SPEC.md, раздел Д).
//
// Таблицата `agencies` я няма, но абонаментите и клиентите в Stripe, създадени
// от стария агенционен checkout, още съществуват и могат да пратят събитие
// (закъсняла фактура, отмяна, refund, спор). Този модул само ги РАЗПОЗНАВА —
// по метаданните, които единствено агенционният checkout е слагал. Решенията
// (одит, спиране на таксуването, аларма) са в `routes/stripe.js`.
//
// Пазачът никога не дава и не отнема права и никога не връща пари: refund-ът
// се прави от човек в Stripe Dashboard (решение б на собственика).

/** Одит действията на легаси пазача — едно място за имената. */
export const LEGACY_AGENCY_AUDIT = Object.freeze({
  PAYMENT_COVERED: "AGENCY_LEGACY_PAYMENT_COVERED",
  PAYMENT_UNCOVERED: "AGENCY_LEGACY_PAYMENT_UNCOVERED",
  EVENT: "AGENCY_LEGACY_EVENT",
  CHECKOUT: "AGENCY_LEGACY_CHECKOUT",
  REFUND: "AGENCY_LEGACY_REFUND",
  DISPUTE: "AGENCY_LEGACY_DISPUTE",
});

/** Одит редът, който еднократната стъпка преди миграцията пише за всеки абонамент (А6). */
export const SUNSET_AUDIT_ACTION = "AGENCY_SUNSET_SCHEDULED";

const KIND = "agency";

/** Абонамент от агенционния checkout: решава само `metadata.kind`. */
export function isLegacyAgencySubscription(sub) {
  return sub?.metadata?.kind === KIND;
}

/**
 * Фактура на агенционен абонамент. Меродавни са метаданните на абонамента,
 * копирани от Stripe в `parent.subscription_details` (API 2026-06-24.dahlia);
 * плоското `invoice.metadata` не е от абонамента и не се брои.
 */
export function isLegacyAgencyInvoice(invoice) {
  return invoice?.parent?.subscription_details?.metadata?.kind === KIND;
}

/** Агенционна checkout сесия (не може да се случи от 3.3 насам — checkout-ът е 410). */
export function isLegacyAgencyCheckout(session) {
  return session?.metadata?.kind === KIND;
}

/** Клиент, създаден за агенция: непразен низ в `metadata.agencyId`. */
export function isLegacyAgencyCustomer(customer) {
  const id = customer?.metadata?.agencyId;
  return typeof id === "string" && id.trim().length > 0;
}

/**
 * Легаси агенционна цена → White-label (Д6).
 *
 * Сървърен абонамент, сменен през портала на агенционна цена, получава
 * White-label (същият ранг на правата като старото място), а не тихия резервен
 * Premium. `STRIPE_PRICE_AGENCY*` остават само като маркери за разпознаване.
 *
 * @returns {{ plan: "whitelabel", interval: "month"|"year" } | null}
 */
export function legacyAgencyPriceTier(priceId) {
  if (!priceId) return null;
  const e = process.env;
  const lists = [
    [e.STRIPE_PRICE_AGENCY5_MONTH, "month"],
    [e.STRIPE_PRICE_AGENCY10_MONTH, "month"],
    [e.STRIPE_PRICE_AGENCY5_YEAR, "year"],
    [e.STRIPE_PRICE_AGENCY10_YEAR, "year"],
  ];
  for (const [raw, interval] of lists) {
    const ids = String(raw || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (ids.includes(String(priceId))) return { plan: "whitelabel", interval };
  }
  return null;
}

/**
 * Докъде е платено по абонамента според одит редовете на sunset стъпката.
 * Повторно пускане пише нов ред със същата дата, затова вземаме най-късната.
 *
 * @param {Array<{ metadata?: any }>} rows
 * @param {string} subscriptionId
 * @returns {Date|null}
 */
export function sunsetPaidThrough(rows, subscriptionId) {
  let best = null;
  for (const row of rows || []) {
    const meta = row?.metadata;
    if (!meta || meta.subscriptionId !== subscriptionId || !meta.paidThrough) continue;
    const at = new Date(meta.paidThrough);
    if (!Number.isFinite(at.getTime())) continue;
    if (!best || at > best) best = at;
  }
  return best;
}

/**
 * Покрито ли е плащането от безплатния White-label грант: най-ранният период
 * във фактурата почва СТРОГО преди платено-до от sunset стъпката (Д2).
 * Фактура без период или без sunset ред → не е покрита (алармираме, не мълчим).
 *
 * MO3 — това е необходимото условие, не достатъчното: `routes/stripe.js` брои
 * плащането за покрито само ако има и сървър с `grantRef` = абонамента. За
 * past_due/unpaid платено-до е „сега“, а агенция без грант не получава нищо.
 */
export function legacyPaymentCovered(invoice, paidThrough) {
  if (!paidThrough) return false;
  const starts = (invoice?.lines?.data || [])
    .map((line) => Number(line?.period?.start))
    .filter((s) => Number.isFinite(s) && s > 0);
  if (starts.length === 0) return false;
  return Math.min(...starts) * 1000 < paidThrough.getTime();
}
