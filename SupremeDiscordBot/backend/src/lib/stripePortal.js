// backend/src/lib/stripePortal.js
// 3.18.0 — К14 „Stripe портал само за управление“ (docs/AGENCY_REMOVAL_SPEC.md).
//
// ЗАЩО: от v3.3 новите покупки са само през Discord, но заварените Stripe абонати
// влизат в Customer Portal. Старата конфигурация от scripts/stripe-setup.sh
// включваше `subscription_update` (смяна на план/интервал, вкл. годишен €49 и
// агенционните пакети) — втори път за покупка покрай Discord и риск за паритета
// на цените. Без `configuration` сесията падаше към default конфигурацията на
// акаунта, която кодът изобщо не проверяваше.
//
// Затова този модул е ЕДИНСТВЕНОТО място с `billingPortal.sessions.create`
// (статичен гейт в stripePortalConfig.test.js) и всяка сесия носи конфигурация,
// която е минала `isManageOnly()`:
//   • `subscription_update` е изрично изключена;
//   • включени са само invoice_history, payment_method_update, subscription_cancel,
//     customer_update — всяка друга (и бъдеща) включена функция я прави негодна;
//   • отказът е в края на периода;
//   • `metadata.marker === PORTAL_MARKER`;
//   • активна.
//
// Конфигурацията се намира или създава от кода и се кешира 15 минути. Не може
// да се провери → `PortalUnavailableError` (маршрутът връща 503
// PORTAL_UNAVAILABLE), без сесия и без кеш на грешката: fail-closed.
// `STRIPE_PORTAL_CONFIGURATION_ID` вече не решава нищо — живата стойност почти
// сигурно сочи старата конфигурация със смяна на план.
import { createHash } from "node:crypto";

export const PORTAL_MARKER = "supreme_manage_only_v1";

const ALLOWED_FEATURES = new Set([
  "invoice_history",
  "payment_method_update",
  "subscription_cancel",
  "customer_update",
]);

const CACHE_TTL_MS = 15 * 60 * 1000;

export class PortalUnavailableError extends Error {
  constructor(message = "Stripe billing portal configuration could not be verified") {
    super(message);
    this.name = "PortalUnavailableError";
    this.code = "PORTAL_UNAVAILABLE";
  }
}

// Параметрите са КОНСТАНТА: Stripe сравнява тялото на заявката с ползвания
// Idempotency-Key и връща грешка при разлика. Без `products`/цени — порталът
// няма какво да продаде.
const MANAGE_ONLY_PARAMS = Object.freeze({
  name: "Supreme Bot — manage only (legacy)",
  business_profile: {
    headline: "Manage or cancel your legacy card subscription. New plans are sold only in Discord.",
  },
  features: {
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    subscription_cancel: {
      enabled: true,
      mode: "at_period_end",
      cancellation_reason: {
        enabled: true,
        options: ["too_expensive", "missing_features", "switched_service", "unused", "other"],
      },
    },
    subscription_update: { enabled: false },
    customer_update: { enabled: false },
  },
  metadata: { marker: PORTAL_MARKER },
});

/**
 * Годна ли е конфигурацията за портал „само за управление“. Гледат се
 * ВКЛЮЧЕНИТЕ функции: непозната включена функция (напр. subscription_pause или
 * бъдеща) я прави негодна — fail-closed. Липсваща `subscription_update` също е
 * негодна: искаме изрично `enabled: false`, не мълчание.
 */
export function isManageOnly(cfg) {
  if (!cfg || typeof cfg !== "object") return false;
  if (cfg.active !== true) return false;
  if (cfg.metadata?.marker !== PORTAL_MARKER) return false;
  const features = cfg.features;
  if (!features || typeof features !== "object") return false;
  if (features.subscription_update?.enabled !== false) return false;
  for (const [name, feature] of Object.entries(features)) {
    if (feature?.enabled === true && !ALLOWED_FEATURES.has(name)) return false;
  }
  // Наследените клиенти винаги трябва да могат да отменят (в края на платения
  // период) и да сменят карта (К14.4) — иначе остават без изход от дунинга.
  const cancel = features.subscription_cancel;
  if (cancel?.enabled !== true || cancel.mode !== "at_period_end") return false;
  if (features.payment_method_update?.enabled !== true) return false;
  return true;
}

let cache = null; // { id, at } — само УСПЕХ; грешката никога не се кешира
let inflight = null; // едновременните първи заявки чакат един и същ отговор
let warnedLegacyEnv = false;

function warnLegacyEnvOnce() {
  if (warnedLegacyEnv || !process.env.STRIPE_PORTAL_CONFIGURATION_ID) return;
  warnedLegacyEnv = true;
  // Без стойността в лога — само фактът, че е зададена и се пренебрегва.
  console.warn("⚠️ STRIPE_PORTAL_CONFIGURATION_ID е зададена, но от 3.18.0 се пренебрегва (К14.2) — махни я от .env.");
}

async function lookupOrCreate(stripe) {
  const seen = [];
  for await (const cfg of stripe.billingPortal.configurations.list({ active: true, limit: 100 })) {
    if (isManageOnly(cfg)) return cfg.id;
    if (cfg?.id) seen.push(String(cfg.id));
  }
  // Ключът зависи от видяното: ако някой в Dashboard-а развали създадената от нас
  // конфигурация, тя влиза в `seen`, ключът се сменя и Stripe не връща старата
  // (вече негодна) от кеша си за идемпотентност. Ретрай без промяна → същият ключ.
  const fingerprint = createHash("sha256").update(seen.sort().join(",")).digest("hex").slice(0, 16);
  const created = await stripe.billingPortal.configurations.create(
    MANAGE_ONLY_PARAMS,
    { idempotencyKey: `portal-config-${PORTAL_MARKER}-${fingerprint}` },
  );
  if (!isManageOnly(created)) {
    throw new PortalUnavailableError("created portal configuration is not manage-only");
  }
  return created.id;
}

/**
 * Намира (или създава) годна конфигурация. Връща id-то ѝ. Всяка грешка от Stripe
 * става `PortalUnavailableError`; нищо не се кешира при провал.
 */
export function ensureManageOnlyConfiguration(stripe) {
  warnLegacyEnvOnce();
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return Promise.resolve(cache.id);
  if (!inflight) {
    inflight = (async () => {
      try {
        const id = await lookupOrCreate(stripe);
        cache = { id, at: Date.now() };
        return id;
      } catch (err) {
        cache = null;
        if (err instanceof PortalUnavailableError) throw err;
        // Само типът на грешката — съобщенията на Stripe могат да носят id-та.
        throw new PortalUnavailableError(`portal configuration lookup failed (${err?.type || err?.name || "error"})`);
      } finally {
        inflight = null;
      }
    })();
  }
  return inflight;
}

/**
 * Единственият път до Customer Portal сесия: винаги с проверена конфигурация.
 * Конфигурация не може да се провери → хвърля `PortalUnavailableError` и
 * сесия НЕ се създава.
 */
export async function createPortalSession(stripe, { customer, return_url }) {
  const configuration = await ensureManageOnlyConfiguration(stripe);
  return stripe.billingPortal.sessions.create({ customer, return_url, configuration });
}
