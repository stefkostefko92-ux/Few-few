// backend/src/routes/stripe.js
import { Router } from "express";
import Stripe from "stripe";
import { prisma } from "../lib/prisma.js";
import { requireAuth, loadUser, requireServerAdmin } from "../middleware/auth.js";
import {
  stripePriceId, planFromStripePrice, getServerTier, hasLiveStripeSubscription, accessEndPatch, recordStripeDiscordConflict,
} from "../lib/premium.js";
import { createPortalSession, PortalUnavailableError } from "../lib/stripePortal.js";
import { paidThroughFromSubscription } from "../lib/stripePaidThrough.js";
import {
  isLegacyAgencySubscription, isLegacyAgencyInvoice, isLegacyAgencyCheckout, isLegacyAgencyCustomer,
  legacyAgencyPriceTier, sunsetPaidThrough, legacyPaymentCovered, LEGACY_AGENCY_AUDIT, SUNSET_AUDIT_ACTION,
} from "../lib/legacyAgency.js";
import { alertOwner, ALERT_KINDS } from "../lib/securityAlerts.js";
import { dmUser, reconcileWhitelabel } from "../services/botNotifier.js";
import { stripePurchasesEnabled, discordStoreUrl } from "../lib/billing.js";

// Тарифите на сървърния checkout — единствените, които Stripe дава на сървър.
const SERVER_PLANS = ["premium", "whitelabel"];

/**
 * { plan, interval } по цена — само сървърни тарифи.
 *
 * Легаси агенционна цена (смяна през портала) → White-label (спец Д6): същият
 * ранг като старото място, а не тихият резервен Premium. Непозната или
 * несървърна тарифа → null (вика се drift guard-ът).
 */
function serverTierFromPrice(priceId) {
  const legacy = legacyAgencyPriceTier(priceId);
  if (legacy) return legacy;
  const tier = planFromStripePrice(priceId);
  return tier && SERVER_PLANS.includes(tier.plan) ? tier : null;
}

// Resolve { plan, interval } for a Stripe subscription/invoice from its price.
function planFromSubscription(sub) {
  const priceId = sub?.items?.data?.[0]?.price?.id;
  return serverTierFromPrice(priceId);
}
function planFromInvoice(invoice) {
  // API 2026-06-24.dahlia (Basil+) moved the price off invoice line items into
  // `pricing.price_details.price`; keep the legacy `price.id` as a fallback.
  const line = invoice?.lines?.data?.find(
    (l) => l?.pricing?.price_details?.price || l?.price?.id
  );
  const priceId = line?.pricing?.price_details?.price || line?.price?.id;
  return serverTierFromPrice(priceId);
}

const router = Router();

// Guard: stripe routes degrade gracefully if key not configured.
// F3 — пинваме API версията: без пин ъпгрейд на акаунта мълчаливо променя
// формата на обектите/събитията. Текуща стабилна версия (проверена на живо
// 2026-06-27, docs.stripe.com/changelog): 2026-06-24.dahlia.
// B1 — литералът трябва да СЪВПАДА с bundled ApiVersion на SDK, иначе типовете
// (полета като current_period_end) се разминават с реалните обекти. stripe SDK
// v22.3.0 носи ApiVersion 2026-06-24.dahlia (проверено:
// node_modules/stripe/cjs/apiVersion.js) → изравнено.
const stripeKey = process.env.STRIPE_SECRET_KEY;
const stripe = stripeKey
  ? new Stripe(stripeKey, { apiVersion: "2026-06-24.dahlia" })
  : null;

function requireStripe(req, res, next) {
  if (!stripe) {
    return res.status(503).json({ error: "Stripe is not configured on this server." });
  }
  next();
}

// H2 — добавя календарни месеци към дата (за прозореца на афилиейт комисионната).
// Коректно обработва месеци с различна дължина: ако целевият месец е по-къс
// (напр. 31 ян + 1 месец), нормализира към последния ден на месеца, а не прелива

// B4 — намиране на сървъра за subscription събитие. Първо по
// stripeSubscriptionId; ако още не е записан (out-of-order доставка:
// subscription.updated пристига ПРЕДИ checkout.session.completed), пада на
// sub.metadata.serverId (сетва се в subscription_data.metadata при създаване
// на сесията). Така достъпът/статусът се прилага правилно независимо от реда.
async function findServerForSubscription(sub) {
  const byId = await prisma.server.findFirst({
    where: { stripeSubscriptionId: sub.id },
  });
  if (byId) return byId;
  const serverId = sub.metadata?.serverId;
  if (!serverId) return null;
  return prisma.server.findUnique({ where: { id: serverId } });
}

// К15.4 — жив Stripe абонамент върху сървър, който е на Discord = двойно плащане.
// Сървърът НЕ се връща към Stripe; същият одит (един ред на entitlement на UTC
// ден, lib/premium.js) и аларма към собственика само при нов ред. Никога не хвърля.
async function flagDiscordStripeConflict(server, stripeStatus, via) {
  const fresh = await recordStripeDiscordConflict({
    serverId: server.id, entitlementId: server.discordEntitlementId, via, stripeStatus,
  });
  if (!fresh) return false;
  Promise.resolve(alertOwner(
    `${ALERT_KINDS.BILLING_DOUBLE_SOURCE}:${server.id}:${server.discordEntitlementId}`,
    "Двойно плащане: жив Stripe абонамент върху сървър на Discord",
    `Сървър ${server.id} е на Discord (право ${server.discordEntitlementId}), а Stripe абонаментът е „${stripeStatus}“. ` +
      "Сървърът НЕ е върнат към Stripe. Провери и върни едното плащане ръчно.",
  )).catch(() => {});
  return true;
}

// ─── POST /api/stripe/create-checkout/:serverId ──────────────────────────────
// Create a Stripe Checkout session for Premium subscription.
//
// IDOR fix: serverId е PATH параметър (не req.body), за да мине през
// requireServerAdmin — който чете req.params.serverId и проверява, че req.user
// има ManageGuild (0x20) над този Discord сървър. Без тази проверка всеки логнат
// потребител можеше да стартира абонамент за чужд сървър.
router.post(
  "/create-checkout/:serverId",
  requireAuth,
  loadUser,
  requireServerAdmin,
  requireStripe,
  async (req, res, next) => {
  const { serverId } = req.params;
  const { withdrawalConsent } = req.body;
  if (!serverId) return res.status(400).json({ error: "serverId required" });

  // v3.3 — НОВА покупка през Stripe само ако Stripe все още продава
  // (BILLING_PROVIDER=stripe|both). По подразбиране продажбите са САМО през
  // Discord Premium Apps (lib/billing.js): 410 Gone + адрес на магазина, за да
  // не остане стар клиент/клиент-скрипт без път за плащане. Webhook-ът и
  // порталът остават — заварените абонати се обслужват докрай.
  if (!stripePurchasesEnabled()) {
    return res.status(410).json({
      error: "New subscriptions are sold only through Discord. Open the Discord store to upgrade.",
      code: "STRIPE_PURCHASES_DISABLED",
      store: discordStoreUrl(),
    });
  }

  // Tier + billing interval (default: Premium monthly).
  const plan = SERVER_PLANS.includes(req.body?.plan) ? req.body.plan : "premium";
  const interval = req.body?.interval === "year" ? "year" : "month";
  const priceId = stripePriceId(plan, interval);
  if (!priceId) {
    return res.status(503).json({ error: `The ${plan}/${interval} plan is not configured on this server.` });
  }

  // F7 — Право на отказ за дигитална УСЛУГА (чл. 16(а) Дир. 2011/83/ЕС, изм.
  // Дир. (ЕС) 2019/2161; ЗЗП). Изпълнението започва незабавно с изричното
  // искане на потребителя; правото на отказ се губи едва при ПЪЛНО изпълнение,
  // а при по-ранен отказ се дължи пропорционална сума (чл. 14(3)). Изискваме
  // изрично предварително съгласие — без булев true не създаваме сесия.
  if (withdrawalConsent !== true) {
    return res.status(400).json({
      error:
        "Withdrawal-rights consent is required before starting the subscription (Art. 16(a) Directive 2011/83/EU).",
    });
  }

  try {
    const server = await prisma.server.findUnique({ where: { id: serverId } });
    if (!server) return res.status(404).json({ error: "Server not found" });
    // Съществуващ абонат не минава през втори Checkout (би създал ВТОРИ
    // паралелен абонамент → двойно таксуване). От 3.18.0 (К14) порталът е само
    // за управление — смяна на план вече няма; новите тарифи са само в Discord.
    //
    // Гардът пита „има ли ЖИВ източник на права“, а НЕ „има ли достъп“.
    // Разликата е гратисът: при отмяна ред 839 нарочно оставя `isPremium: true`
    // (клиентът е платил периода), затова стар гард върху суровата колона
    // ЗАКЛЮЧВАШЕ отменения клиент извън касата — а порталът няма какво да му
    // поднови, защото абонаментът в Stripe вече го няма (`stripeSubscriptionId`
    // е нулиран на ред 846). Годишен план, отменен на ден 1 = цяла година, в
    // която клиентът иска да плати и не може. Точно обратното на коментара на
    // ред 818-819, който твърди, че отмяната не блокира нова покупка.
    // (Червен екип, 07.08.2026)
    //
    // ВНИМАНИЕ — първата версия на този гард беше `stripeSubscriptionId ||
    // planSource` и носеше СЪЩИЯ дефект, който поправяше, само на друг път:
    // при refund/chargeback и двете колони НАРОЧНО остават (ред 1223-1230 —
    // отмяната в Stripe става извън транзакцията и ретраят има нужда от id-то).
    // Значи клиент, на когото сме върнали парите, оставаше заключен извън
    // касата ЗАВИНАГИ — нищо после не чисти тези полета. А върнатият клиент е
    // точно този, който може да се върне и да плати пак.
    //
    // Затова питаме за ЖИВОСТ, не за наличие, и то през allowlist:
    //   • жив Stripe абонамент → втори Checkout би таксувал двойно;
    //   • живи права от друг източник (Discord entitlement, ръчен подарък) —
    //     те нямат Stripe статус, затова се съдят по `isPremium`; отнемат ли се,
    //     `planSource` се занулява (`routes/admin.js`, `discordEntitlements.js`).
    // Пробният период не сетва нито едно от двете → пробният потребител купува.
    // К15.1 — „жив Stripe“ има ЕДНО определение (lib/premium.js), общо с пазача
    // на Discord дарението; иначе двете места се разминават при нов статус.
    const liveStripeSub = hasLiveStripeSubscription(server);
    const liveOtherGrant = !!server.planSource && server.planSource !== "stripe" && !!server.isPremium;
    if (liveStripeSub || liveOtherGrant) {
      // К14 — порталът вече не сменя план; текстът не обещава нещо, което го няма.
      return res.status(400).json({
        error: "This server already has an active subscription. Manage or cancel it from the billing portal (Manage Subscription).",
        code: "USE_PORTAL",
      });
    }

    // F7 — Логваме съгласието като доказателство ПРЕДИ да създадем сесията
    // (timestamp идва от createdAt @default(now())). Доказва изричното съгласие
    // при евентуален спор за правото на отказ. legalBasis съвпада с текста,
    // който потребителят реално вижда и приема в UI (чл. 16(а) — услуга).
    await prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        serverId,
        action: "WITHDRAWAL_CONSENT",
        targetId: serverId,
        metadata: {
          withdrawalConsent: true,
          legalBasis: "Art. 16(a) Directive 2011/83/EU",
          consentedAt: new Date().toISOString(),
        },
      },
    });

    let customerId = server.stripeCustomerId;

    // Create Stripe customer if one doesn't exist
    if (!customerId) {
      // F4 — Idempotency-Key: при ретрай (timeout/мрежа) не създаваме дубъл
      // Stripe клиент за същия сървър. Ключ по serverId, защото при липсващ
      // stripeCustomerId има точно един клиент на сървър.
      const customer = await stripe.customers.create(
        {
          metadata: { serverId, discordUserId: req.user.id },
          description: `Discord server ${serverId}`,
        },
        { idempotencyKey: `cust-${serverId}` }
      );
      customerId = customer.id;

      await prisma.server.update({
        where: { id: serverId },
        data: { stripeCustomerId: customerId },
      });
    }

    // v3.3 — БЕЗ пробен период: продуктът вече няма trial по никой път
    // (решение на собственика, 12.09.2026; Discord Premium Apps също не
    // поддържа пробни периоди — паритет и тук).
    const session = await stripe.checkout.sessions.create(
      {
        customer: customerId,
        // БЕЗ payment_method_types: така Checkout ползва dynamic payment methods —
        // методите се управляват от Stripe Dashboard (Settings → Payment methods)
        // и Stripe показва подходящите за държавата/валутата/сумата на клиента.
        // Хардкоднатият ["card"] изключваше локалните ЕС методи (SEPA Direct
        // Debit, iDEAL, Bancontact…), които вдигат конверсията в ЕС.
        // ВНИМАНИЕ (отложени методи): ако в Dashboard се включи метод с
        // ОТЛОЖЕНО потвърждение (SEPA Direct Debit, bank transfer), първата
        // сесия може да завърши с payment_status="unpaid"/"processing" —
        // guard-ът по-долу в checkout.session.completed вече не активира при
        // unpaid без subscription, а реалната активация идва през invoice.paid /
        // customer.subscription.updated. За пълно покритие трябва да се слушат
        // и checkout.session.async_payment_succeeded/_failed (днес НЕ са в
        // enabled_events на webhook-а — виж scripts/stripe-setup.sh).
        mode: "subscription",
        line_items: [{ price: priceId, quantity: 1 }],
        subscription_data: {
          metadata: { serverId, plan, interval },
        },
        // M3 — Stripe Tax: автоматично изчислява ДДС по местоназначение и
        // събира tax ID (reverse charge за B2B в ЕС). Изисква активни Tax
        // registrations в Stripe Dashboard (Settings → Tax). customer_update е
        // задължителен, защото automatic_tax има нужда да обнови адреса на
        // клиента от данните на Checkout.
        automatic_tax: { enabled: true },
        tax_id_collection: { enabled: true },
        customer_update: { address: "auto", name: "auto" },
        // ЕС доказателство за местоположение (2 непротиворечиви елемента за
        // дигитални услуги) + пълен billing адрес на фактурата (чл. 114 ЗДДС).
        billing_address_collection: "required",
        success_url: `${process.env.FRONTEND_URL}/dashboard/${serverId}?upgraded=true`,
        cancel_url: `${process.env.FRONTEND_URL}/dashboard/${serverId}?canceled=true`,
        metadata: { serverId, plan, interval },
      },
      // L1 — Idempotency-Key със стабилен ключ за кратък прозорец: при ретрай на
      // същия POST (timeout/мрежа) Stripe връща СЪЩАТА сесия вместо да създаде
      // втора. Date.now() обезсмисляше идемпотентността (всеки ретрай = нов ключ).
      // Ключираме по serverId + UTC дата, така че опит за нов checkout на
      // следващия ден (напр. след изтекла сесия) пак минава.
      {
        idempotencyKey: `checkout-${serverId}-${plan}-${interval}-${new Date()
          .toISOString()
          .slice(0, 10)}`,
      }
    );

    res.json({ url: session.url });
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/stripe/portal/:serverId ────────────────────────────────────────
// Open the Stripe Customer Portal (manage/cancel subscription).
//
// IDOR fix: serverId е PATH параметър → минава през requireServerAdmin. Преди
// това всеки логнат потребител можеше да отвори чужд Customer Portal (вижда
// фактури/платежен метод, отказва абонамента на чужд сървър).
router.post(
  "/portal/:serverId",
  requireAuth,
  loadUser,
  requireServerAdmin,
  requireStripe,
  async (req, res, next) => {
  const { serverId } = req.params;

  try {
    const server = await prisma.server.findUnique({ where: { id: serverId } });
    if (!server?.stripeCustomerId) {
      return res.status(404).json({ error: "No Stripe customer found" });
    }

    // К14 — порталът е САМО за управление (карта, фактури, отказ в края на
    // периода): без смяна на план, значи без втори път за покупка покрай Discord.
    // Конфигурацията се проверява в lib/stripePortal.js; STRIPE_PORTAL_CONFIGURATION_ID
    // вече не решава нищо. Не зависи от BILLING_PROVIDER (К14.4): заварените
    // клиенти винаги могат да отменят и да сменят карта.
    const portalSession = await createPortalSession(stripe, {
      customer: server.stripeCustomerId,
      return_url: `${process.env.FRONTEND_URL}/dashboard/${serverId}`,
    });

    res.json({ url: portalSession.url });
  } catch (err) {
    // Fail-closed: без проверена конфигурация няма сесия. Грешката не се кешира —
    // следващият клик пита Stripe пак.
    if (err instanceof PortalUnavailableError) {
      console.warn(`⚠️ Stripe портал недостъпен за ${serverId}: ${err.message}`);
      return res.status(503).json({
        code: "PORTAL_UNAVAILABLE",
        error: "Billing management is temporarily unavailable. Try again in a few minutes, or email info@carbonstealth.eu to cancel.",
      });
    }
    next(err);
  }
});

// ─── POST /api/stripe/webhook ─────────────────────────────────────────────────
// Handle Stripe events (raw body required — mounted before express.json())

// ─── Живият абонамент е истината, не снимката в събитието ────────────────────
// Webhook събитията носят СНИМКА от момента на изпращане. Доставката може да
// закъснее, да се повтори или да дойде извън ред — и тогава провизирането по
// снимката ВЪЗКРЕСЯВА достъп, който вече е отнет:
//   • закъснял `invoice.paid` след `customer.subscription.deleted` връщаше пълния
//     платен tier, а нищо не го сваляше после (syncServerPaidFlag вижда ownPaid,
//     дунингът гледа само past_due);
//   • повторен `checkout.session.completed` пишеше хардкоднат статус „trialing"
//     върху реалния past_due/canceled.
// Затова питаме Stripe какъв е абонаментът СЕГА. Това пази и обратния ред
// (invoice.paid ПРЕДИ checkout.completed) — по-добро от сравнение с локалния id.
// (Продавача, 07.08.2026)
const LIVE_SUBSCRIPTION_STATUSES = new Set(["active", "trialing"]);

/** id-то на абонамента от фактура (SDK 22.x: няма скаларно invoice.subscription). */
function subscriptionIdFromInvoice(invoice) {
  return invoice?.parent?.subscription_details?.subscription || null;
}

/**
 * Върни абонамента от Stripe, ако е ЖИВ; иначе null.
 * При грешка в мрежата ХВЪРЛЯМЕ — по-добре Stripe да ретрайне, отколкото да
 * провизираме на сляпо или тихо да пропуснем плащане.
 */
async function liveSubscription(subId) {
  if (!subId) return null;
  let sub;
  try {
    sub = await stripe.subscriptions.retrieve(String(subId));
  } catch (err) {
    // `resource_missing` не е мрежова грешка, а ОКОНЧАТЕЛЕН отговор: този
    // абонамент вече го няма, значи отговорът на „жив ли е“ е не и няма да се
    // промени. Хвърлянето тук връщаше 500, Stripe ретрайваше с дни и всеки
    // опит раждаше нов инцидент — шум, който изглежда като авария, при напълно
    // знаен изход. Всичко останало (мрежа, 5xx, лимит) ОСТАВА хвърлено: там
    // ретраят е точно каквото искаме.
    if (err?.code === "resource_missing" || err?.statusCode === 404) return null;
    throw err;
  }
  return LIVE_SUBSCRIPTION_STATUSES.has(sub?.status) ? sub : null;
}

/**
 * Сървърът плаща СЕГА през Discord (К15.2): платеното право идва от entitlement,
 * не от Stripe. Събитие по стария му Stripe абонамент пипа само Stripe маркерите.
 */
function isDiscordPaid(server) {
  return server?.planSource === "discord" && !!server?.discordEntitlementId;
}

/** Д13 (3.19.0) — достъпът свършва с това събитие; `unix` е моментът в Stripe (секунди). */
const accessEnded = (server, unix) => accessEndPatch(server, unix ? new Date(unix * 1000) : null);

/**
 * MO4 — статусът на абонамента СЕГА, прочетен от Stripe, а не снимката в
 * събитието: закъсняло `updated` „active“ след отмяна иначе възкресява мъртъв
 * абонамент и блокира следващите Discord покупки. `resource_missing` е
 * окончателен отговор („canceled“); мрежа, 5xx и лимит се хвърлят (Stripe ретрайва).
 */
async function currentSubscriptionStatus(subId) {
  let sub;
  try {
    sub = await stripe.subscriptions.retrieve(String(subId));
  } catch (err) {
    if (err?.code === "resource_missing" || err?.statusCode === 404) return "canceled";
    throw err;
  }
  if (!sub?.status) throw new Error(`Stripe абонамент ${subId} без статус — не гадаем, ретрай`);
  return sub.status;
}

// ─── v40 · ДОСТЪП ДО КРАЯ НА ПЛАТЕНИЯ ПЕРИОД (решение на собственика) ────────
// Две различни неща, които досега се третираха еднакво:
//   • ОТМЯНА          → клиентът е платил текущия период → ползва го докрай;
//   • REFUND/CHARGEBACK → парите се връщат → достъпът пада ВЕДНАГА.
// Затова отмяната пише accessUntil+gracePlan, а връщането на пари ги занулява
// и на всичкото отгоре отменя самия абонамент в Stripe, за да няма следващо
// таксуване по спорна карта.

/** Статуси, при които парите са върнати — гратис НЕ се дава. */
/**
 * Статуси, при които ТЕКУЩИЯТ период е реално платен — единствените, които
 * заслужават гратис след отмяна.
 *
 * ЗАЩО ALLOWLIST (червен екип, 07.08.2026): гратисът се даваше на всичко, което
 * не е `refunded`/`disputed` — denylist от два статуса. Само че „не са върнати
 * пари“ НЕ значи „платено е“. Пропадне ли картата, Stripe изчерпва Smart Retries
 * (`past_due` → `unpaid`) и отменя абонамента; `customer.subscription.deleted`
 * идва с `current_period_end` в БЪДЕЩЕТО, защото периодът е започнал — просто
 * фактурата за него никога не е платена. При годишен план това е до ~12 месеца
 * пълен достъп, подарен на човек, който не е платил нито стотинка за него.
 *
 * Същият дефектен клас като fail-open denylist-а в `lib/premium.js`: изброяваш
 * лошите и всяко ново състояние влиза през вратата като добро. Тук изброяваме
 * добрите — ново/непознато състояние не дава достъп.
 *
 * `trialing` е вътре нарочно: пробният период е ДАДЕН, а не платен, и отмяна по
 * време на пробата пак го оставя до края му. Всеки друг статус (`past_due`,
 * `unpaid`, `incomplete`, `refunded`, `disputed`, липсващ) → нула гратис.
 */
const PAID_PERIOD_STATUSES = new Set(["active", "trialing"]);

/** Заслужава ли този абонат достъп до края на периода след отмяна? */
function periodWasPaid(status) {
  return PAID_PERIOD_STATUSES.has(String(status || "").toLowerCase());
}

/**
 * Статуси, които `customer.subscription.deleted` НЕ бива да презаписва.
 *
 * ЗАЩО (червен екип, кръг 2, 07.08.2026): след refund/chargeback Stripe праща и
 * `subscription.deleted` (нашата собствена отмяна го поражда), а той пишеше
 * `canceled` върху `refunded`/`disputed`. Достъпът си оставаше отнет — решението
 * за гратиса вече е взето по-горе — но СИГНАЛЪТ за злоупотреба изчезваше от
 * реда. „Отменил е" и „поискал е чарджбек" са различни клиенти, а колоната
 * започваше да ги показва еднакво.
 */
const STICKY_STATUSES = new Set(["refunded", "disputed", "partially_refunded"]);

/** Новият статус, освен ако редът вече не носи по-важен (money-back) сигнал. */
function keepStickyStatus(current, next) {
  return STICKY_STATUSES.has(String(current || "").toLowerCase()) ? current : next;
}

// Краят на платения период (`paidThroughFromSubscription`) живее в
// lib/stripePaidThrough.js — същата логика ползва и agency-sunset стъпката.

/**
 * Отменя абонамента в Stripe веднага (refund/chargeback).
 *
 * ИДЕМПОТЕНТНА по устройство, защото се вика ИЗВЪН `runOnce`: ако провалът ѝ
 * върне 500, Stripe ретрайва цялото събитие, маркерът вече е записан, значи
 * DB ефектът се пропуска, а ТАЗИ функция трябва да мине пак. Затова:
 *   • несъществуващ абонамент (`resource_missing`) → не е грешка;
 *   • вече отменен → не е грешка (Stripe отказва update на `canceled`, което
 *     иначе би вдигнало 500 в безкраен цикъл при всеки ретрай).
 * Всичко друго се хвърля: премълчан провал значи следващо таксуване по карта,
 * чиито пари вече сме върнали.
 */
async function cancelSubscriptionNow(subscriptionId, why) {
  if (!subscriptionId) return false;
  try {
    const sub = await stripe.subscriptions.retrieve(String(subscriptionId));
    if (sub?.status === "canceled") return false; // вече спрян — нищо за правене
    await stripe.subscriptions.cancel(String(subscriptionId));
    console.log(`🛑 Stripe абонамент ${subscriptionId} отменен веднага — ${why}`);
    return true;
  } catch (err) {
    if (err?.code === "resource_missing" || err?.statusCode === 404) return false;
    throw err;
  }
}

// ─── Легаси пазач за бившите Agency абонаменти (3.18.0, спец раздел Д) ───────
// Таблицата с агенциите я няма; абонаментите и клиентите в Stripe — още да.
// Пазачът не дава и не отнема права: спира таксуването, пише одит и алармира.
// Пари не връща (решение б) — refund-ът е ръчен, в Stripe Dashboard.

/** Статуси, при които абонаментът вече не може да таксува — няма какво да се спира. */
const ENDED_SUBSCRIPTION_STATUSES = new Set(["canceled", "incomplete_expired"]);

/**
 * Абонаментите на агенционен клиент, или null, ако клиентът не е агенционен.
 * Липсващ/изтрит клиент → null (окончателен отговор); мрежова грешка → хвърля
 * (Stripe ретрайва — по-добре от тихо пропуснато спиране на таксуване).
 */
async function legacyAgencyCustomerSubscriptions(customerId) {
  if (!customerId) return null;
  let customer;
  try {
    customer = await stripe.customers.retrieve(String(customerId));
  } catch (err) {
    if (err?.code === "resource_missing" || err?.statusCode === 404) return null;
    throw err;
  }
  if (!isLegacyAgencyCustomer(customer)) return null;

  // Всички абонаменти на клиента (и отменените — за пълен одит). Страниране
  // ръчно: `autoPagingToArray` живее на promise-а, не на резултата.
  const subscriptions = [];
  let startingAfter;
  for (let page = 0; page < 20; page++) {
    const list = await stripe.subscriptions.list({
      customer: String(customerId), status: "all", limit: 100,
      ...(startingAfter && { starting_after: startingAfter }),
    });
    const data = Array.isArray(list?.data) ? list.data : [];
    subscriptions.push(...data);
    if (!list?.has_more || data.length === 0) break;
    startingAfter = data[data.length - 1].id;
  }
  return subscriptions;
}

router.post("/webhook", requireStripe, async (req, res) => {
  const sig = req.headers["stripe-signature"];

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.rawBody, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error("Stripe webhook signature error:", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  // F1+F2 — Идемпотентност по event.id. Stripe ПОВТАРЯ webhook-и при всеки
  // не-2xx/timeout и при ретраи. Затова всеки handler пуска бизнес-ефекта си
  // в една prisma.$transaction, чието ПЪРВО действие е create на
  // ProcessedStripeEvent(event.id). Ако събитието вече е обработено → Prisma
  // хвърля P2002 (unique violation) → отказва цялата транзакция → връщаме 200
  // и спираме, без да дублираме ефекта (двойно таксуване/двойна комисионна).
  //
  // Помощник: обвива даден ефект в транзакция с маркер за идемпотентност.
  // Връща true ако ефектът е изпълнен, false ако събитието вече е обработено.
  // Единствените статуси, при които сесията е реално платена. Старият гард беше
  // `unpaid && !subscription` — тоест „unpaid" СЪС subscription даваше Premium.
  // При асинхронни методи (SEPA/ACH) плащането се обработва с дни, а сесията вече
  // носи subscription; истинският сигнал идва по-късно с invoice.paid, съответно
  // checkout.session.async_payment_failed. (Продавача, 07.08.2026)
  const PAID_SESSION_STATUSES = new Set(["paid", "no_payment_required"]);

  // Ключ за advisory lock-а: сериализираме по КЛИЕНТ, не глобално. Два
  // webhook-а за различни клиенти не се засичат; два за един клиент — да.
  //
  // ЗАЩО (Продавача, одит 07.08.2026): идемпотентността по `event.id` пази от
  // ДУБЪЛ, но не от КОНКУРЕНЦИЯ. Handler-ите четат реда ИЗВЪН транзакцията
  // (`findFirst` преди `runOnce`) и после пишат вътре — класически загубен
  // ъпдейт, ако Stripe достави две събития за същия клиент едновременно
  // (напр. `invoice.paid` и `customer.subscription.updated`). Едното решение се
  // взима по СТАРО състояние и презаписва другото.
  //
  // `pg_advisory_xact_lock` се държи до края на транзакцията и се пуска сам —
  // без ръчно освобождаване, значи не може да остане заключено при изключение.
  function lockKeyFor(ev) {
    const obj = ev?.data?.object || {};
    const raw = String(
      obj.customer || obj.stripeCustomerId || obj.id || ev.id || "",
    );
    // Стабилен 32-битов хеш (djb2) — advisory lock-ът иска число.
    let h = 5381;
    for (let i = 0; i < raw.length; i++) h = ((h << 5) + h + raw.charCodeAt(i)) | 0;
    return h;
  }

  async function runOnce(effect) {
    try {
      await prisma.$transaction(async (tx) => {
        // ПЪРВИЯТ ред в транзакцията: сериализира събитията за този клиент.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKeyFor(event)}::int)`;
        // Маркерът е втори — при дубъл P2002 спира преди ефекта.
        await tx.processedStripeEvent.create({
          data: { id: event.id, type: event.type },
        });
        await effect(tx);
      });
      return true;
    } catch (err) {
      // P2002 значи „вече обработено“ САМО ако е ударил маркера. Ефектът пише и
      // в PaymentLog, чийто stripeInvoiceId е @unique — легитимна колизия там
      // (invoice.paid след invoice.payment_failed за СЪЩАТА фактура) се четеше
      // като дубъл на събитие: цялата транзакция се отменяше, връщахме 200 и
      // Stripe не ретрайваше. Клиентът е платил, достъпът не се възстановява.
      //
      // Няма ли маркер, ХВЪРЛЯМЕ (Stripe ретрайва). Повторният опит е безобиден
      // — маркерът пази идемпотентността, — докато мълчаливото гълтане губи пари.
      if (err?.code === "P2002") {
        // Дубъл ли е събитието, или колизията е другаде? Не гадаем по err.meta
        // (формата ѝ зависи от версията на Prisma) — питаме базата: маркерът се
        // записва САМО от committed runOnce, значи наличието му е доказателство,
        // че това събитие вече е минало.
        const seen = await prisma.processedStripeEvent
          .findUnique({ where: { id: event.id } })
          .catch(() => null);
        if (seen) {
          console.log(`↩️  Stripe event ${event.id} (${event.type}) вече обработено — пропускам`);
          return false;
        }
        console.error(
          `⚠️  P2002 в ефекта на ${event.id} (${event.type}) — НЕ е дубъл на събитие (маркерът липсва); хвърлям, за да ретрайне Stripe`,
        );
      }
      throw err;
    }
  }

  // Легаси пазач: един одит ред, идемпотентен по event.id. Без сървър и без
  // платежен лог — бившата агенция няма ред в нашата база.
  function legacyAudit(action, targetId, metadata) {
    return runOnce(async (tx) => {
      await tx.auditLog.create({
        data: { actorTag: "STRIPE", action, targetId: targetId ?? null, metadata: { eventId: event.id, ...metadata } },
      });
    });
  }

  // Аларма към собственика. Видът носи id-то на обекта, за да не я глътне
  // 15-минутният дросел на alertOwner при второ такова събитие. Никога не хвърля.
  function legacyAlert(objectId, title, description) {
    return Promise.resolve(alertOwner(`agency-legacy:${objectId}`, title, description)).catch(() => false);
  }

  // Д3 — събитие по бивш агенционен абонамент: само одит, 200.
  function legacySubscriptionEvent(sub) {
    return legacyAudit(LEGACY_AGENCY_AUDIT.EVENT, sub?.id, {
      type: event.type, subscriptionId: sub?.id ?? null, status: sub?.status ?? null,
    });
  }
  function legacyInvoiceEvent(invoice) {
    const subId = subscriptionIdFromInvoice(invoice);
    return legacyAudit(LEGACY_AGENCY_AUDIT.EVENT, subId, {
      type: event.type, subscriptionId: subId, status: invoice?.status ?? null, invoiceId: invoice?.id ?? null,
    });
  }

  /**
   * Пълен refund или спор по бивш агенционен клиент, когато нито един сървър
   * няма този Stripe клиент (Д5). Спира всеки жив абонамент, пише одит и
   * алармира. Грантовете НЕ се пипат — собственикът решава през админа.
   * @returns {Promise<boolean>} true, ако клиентът е агенционен и е обработен
   */
  async function legacyAgencyMoneyBack(customerId, action, extra) {
    const subscriptions = await legacyAgencyCustomerSubscriptions(customerId);
    if (!subscriptions) return false;
    const subscriptionIds = subscriptions.map((s) => s.id).filter(Boolean);
    const toCancel = subscriptions.filter((s) => !ENDED_SUBSCRIPTION_STATUSES.has(s.status)).map((s) => s.id);
    const serversWithGrant = subscriptionIds.length
      ? (await prisma.server.findMany({
          where: { grantRef: { in: subscriptionIds } },
          select: { id: true },
        })).map((s) => s.id)
      : [];

    const did = await legacyAudit(action, String(customerId), {
      customerId: String(customerId), subscriptionIds, serversWithGrant, ...extra,
    });
    if (did) {
      await legacyAlert(
        `${action}:${customerId}`,
        action === LEGACY_AGENCY_AUDIT.DISPUTE ? "Dispute on a former Agency customer" : "Full refund on a former Agency customer",
        `Stripe customer ${customerId} (former Agency plan). Its live subscriptions are being canceled now; ` +
          `no rights were changed. Servers with a White-label grant from these subscriptions: ` +
          `${serversWithGrant.length ? serversWithGrant.join(", ") : "none"}. ` +
          "Decide in the admin panel whether to remove their grant.",
      );
    }
    // Извън транзакцията и при всеки опит (и при ретрай след 500): отмяната е
    // идемпотентна, а пропусната отмяна значи ново таксуване по върната карта.
    for (const id of toCancel) await cancelSubscriptionNow(id, `${action} ${customerId}`);
    return true;
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object;

        // Легаси: агенционен checkout не може да се случи (410 от 3.3, Agency е
        // махнат в 3.18.0). Случи ли се — права НЯМА; одит и аларма (Д4).
        if (isLegacyAgencyCheckout(session)) {
          const did = await legacyAudit(LEGACY_AGENCY_AUDIT.CHECKOUT, session.id, {
            type: event.type,
            sessionId: session.id ?? null,
            subscriptionId: session.subscription ?? null,
            customerId: session.customer ?? null,
            paymentStatus: session.payment_status ?? null,
          });
          if (did) {
            await legacyAlert(
              `checkout:${session.id}`,
              "Agency checkout completed after the Agency plan ended",
              `Checkout session ${session.id} (customer ${session.customer ?? "unknown"}, ` +
                `subscription ${session.subscription ?? "none"}, payment ${session.payment_status ?? "unknown"}) ` +
                "carries the removed Agency plan. No rights were granted. " +
                "Cancel the subscription and refund it in the Stripe Dashboard if money was taken.",
            );
          }
          break;
        }

        const serverId = session.metadata?.serverId;
        if (!serverId) break;

        // M2 — payment_status guard: не активирай Premium при неплатена сесия.
        // За subscription mode с trial Stripe праща payment_status="no_payment_required"
        // (валидно — trial-ът дава достъп) и session.subscription е попълнено.
        // "unpaid" БЕЗ subscription означава, че няма нито плащане, нито абонамент
        // → НЕ даваме достъп; реалната активация ще дойде по-късно през
        // invoice.paid / customer.subscription.updated.
        if (!PAID_SESSION_STATUSES.has(session.payment_status)) {
          console.warn(
            `⚠️  checkout.session.completed за ${serverId} с payment_status=${session.payment_status} — пропускам активацията (реалната ще дойде през invoice.paid)`
          );
          break;
        }

        // Статусът идва от ЖИВИЯ абонамент, не от литерал. Досега тук се пишеше
        // хардкоднато „trialing" при всяка сесия с абонамент — дори без пробен
        // период, — а закъсняла/повторна доставка презаписваше реалния
        // past_due/canceled и връщаше достъпа. (Продавача, 07.08.2026)
        const liveSub = await liveSubscription(session.subscription);
        if (session.subscription && !liveSub) {
          console.warn(
            `⚠️  checkout.session.completed за ${serverId}: абонаментът вече не е активен — пропускам (закъсняло/повторно събитие)`,
          );
          break;
        }
        const initialStatus = liveSub?.status || "active";

        // ДВОЙНО ТАКСУВАНЕ: гардът при създаване на сесия чете server.isPremium,
        // който се вдига чак оттук, а idempotency key-ът включва плана — значи
        // сесия за „premium" и сесия за „whitelabel" в един ден са ДВЕ сесии.
        // Платят ли се и двете, вторият completed презаписваше
        // stripeSubscriptionId, а първият абонамент оставаше жив и се таксуваше
        // месечно, невидим за нас. Отменяме по-стария. (Продавача, 07.08.2026)
        const existingSub = (await prisma.server.findUnique({
          where: { id: serverId }, select: { stripeSubscriptionId: true },
        }))?.stripeSubscriptionId;
        if (existingSub && session.subscription && existingSub !== session.subscription) {
          console.warn(`⚠️  ${serverId} има ВТОРИ абонамент — отменям стария ${existingSub}`);
          await stripe.subscriptions
            .cancel(existingSub, undefined, { idempotencyKey: `dup-cancel-${event.id}` })
            .catch((err) => console.error(`[stripe] неуспешна отмяна на дублиран ${existingSub}: ${err?.message}`));
          await prisma.auditLog.create({
            data: {
              actorId: null, actorTag: "STRIPE", serverId,
              action: "DUPLICATE_SUBSCRIPTION_CANCELED", targetId: existingSub,
              metadata: { kept: session.subscription, eventId: event.id },
            },
          }).catch(() => {});
        }

        // Tier from checkout metadata (set at session creation). Fallback keeps
        // legacy single-price sessions working (→ whitelabel, matching the old
        // €9.99 bundle that included white-label).
        const plan = SERVER_PLANS.includes(session.metadata?.plan) ? session.metadata.plan : "whitelabel";
        const interval = session.metadata?.interval === "year" ? "year" : "month";

        const did = await runOnce(async (tx) => {
          await tx.server.update({
            where: { id: serverId },
            data: {
              isPremium: true,
              plan,
              billingInterval: interval,
              planSource: "stripe",
              premiumSince: new Date(),
              stripeSubscriptionId: session.subscription,
              stripeStatus: initialStatus,
              // v40 — нова покупка гаси гратиса от предишна отмяна: живият план
              // вече покрива достъпа, а остатъчен accessUntil би надживял и
              // следващата отмяна (гратис върху гратис).
              accessUntil: null,
              gracePlan: null,
              // Срокът за транскриптите не се пипа (K2, 16.12.2026): изборът на оператора.
            },
          });

          await tx.paymentLog.create({
            data: {
              serverId,
              amount: session.amount_total || 0,
              // F6 — fallback "eur": продуктът таксува в евро (ЕС).
              currency: session.currency || "eur",
              status: "paid",
              description: "Premium subscription started",
            },
          });
        });

        if (did) console.log(`✅ Server ${serverId} upgraded to Premium`);
        break;
      }

      case "invoice.paid": {
        const invoice = event.data.object;
        const customer = invoice.customer;

        // Легаси: плащане по бивш агенционен абонамент (Д2). Права НЯМА и запис
        // в servers/payment_logs няма; таксуването спира веднага. Покрито ли е
        // плащането от безплатния White-label грант, решава одит редът на
        // sunset стъпката: период, почнал преди платено-до, е покрит.
        if (isLegacyAgencyInvoice(invoice)) {
          const subId = subscriptionIdFromInvoice(invoice);
          const sunsetRows = subId
            ? await prisma.auditLog.findMany({
                where: { action: SUNSET_AUDIT_ACTION, metadata: { path: ["subscriptionId"], equals: subId } },
                select: { metadata: true },
                orderBy: { createdAt: "desc" },
                take: 20,
              })
            : [];
          const paidThrough = sunsetPaidThrough(sunsetRows, subId);
          // MO3 — покрито е само ако периодът е преди платено-до И има грант от
          // този абонамент. Агенция, свалена от стария дунинг, няма грант (v65
          // иска active или бъдещ accessUntil): плащането по старата ѝ просрочена
          // фактура би било пари без права и без аларма.
          const grantServers = subId && legacyPaymentCovered(invoice, paidThrough)
            ? await prisma.server.count({ where: { grantRef: subId } })
            : 0;
          const covered = grantServers > 0;
          const action = covered ? LEGACY_AGENCY_AUDIT.PAYMENT_COVERED : LEGACY_AGENCY_AUDIT.PAYMENT_UNCOVERED;

          const did = await legacyAudit(action, subId, {
            type: event.type,
            subscriptionId: subId,
            invoiceId: invoice.id ?? null,
            customerId: customer ? String(customer) : null,
            amountPaid: invoice.amount_paid ?? null,
            currency: invoice.currency || null,
            paidThrough: paidThrough ? paidThrough.toISOString() : null,
            grantServers,
          });
          if (did && !covered) {
            await legacyAlert(
              `payment:${invoice.id}`,
              "Payment on a former Agency subscription without rights",
              `Invoice ${invoice.id} (subscription ${subId ?? "unknown"}, customer ${customer ?? "unknown"}) ` +
                `was paid (${invoice.amount_paid ?? "?"} ${String(invoice.currency || "").toUpperCase()} in cents), ` +
                "but the Agency plan has ended and this payment is not covered by the free White-label period. " +
                "The subscription is being canceled now. Refund it in the Stripe Dashboard — the code never refunds.",
            );
          }
          // Извън транзакцията и при всеки опит: идемпотентна отмяна, без refund.
          await cancelSubscriptionNow(subId, `legacy agency invoice ${invoice.id}`);
          break;
        }

        const server = await prisma.server.findFirst({
          where: { stripeCustomerId: String(customer) },
        });
        if (!server) break;

        // Абонаментът трябва да е ЖИВ СЕГА. Закъснял/ретрайнат invoice.paid след
        // отмяна иначе възкресяваше платения tier безсрочно и безплатно.
        const paidSub = await liveSubscription(subscriptionIdFromInvoice(invoice));
        if (!paidSub) {
          console.warn(
            `⚠️ invoice.paid за ${server.id}: абонаментът вече не е активен — НЕ провизирам (закъсняло/повторно събитие)`,
          );
          break;
        }

        // Целият ефект е в ЕДНА транзакция,
        // ключирана по event.id. Така ретрай на invoice.paid НЕ дублира нито
        // payment log-а, нито 20% комисионната за афилиейта.
        // Тарифата се чете от ЖИВИЯ абонамент, не от редовете на фактурата.
        //
        // При смяна на план през портала Stripe издава прорационна фактура с
        // редове за ДВЕ различни цени — кредит по старата и такса по новата — а
        // `planFromInvoice` взима първия ред с цена, без правило кой е
        // меродавен. Клиент, качил се Premium → White-label, можеше да получи
        // обратно premium. Абонаментът носи текущите items, значи той е
        // истината; фактурата остава резерва за случаите без жив обект.
        // (Продавача, одит 07.08.2026)
        const paidTier = planFromSubscription(paidSub) || planFromInvoice(invoice);
        // Тих drift guard: платена фактура, чиято цена не мапва към тарифа,
        // значи env price map е разминат с реалния Stripe акаунт — достъпът
        // пак се дава (isPremium), но етикетът на тарифата би застоял.
        if (!paidTier) {
          console.warn(`⚠️ invoice.paid за ${server.id}: цената не мапва към тарифа (провери STRIPE_PRICE_* env)`);
        }
        // К15.4 (същият клас) — сървър на Discord не минава към Stripe и през
        // платена фактура: плащането се записва, тарифата и planSource остават.
        const discordOwnedPaid = server.planSource === "discord" && !!server.discordEntitlementId;

        const paidDid = await runOnce(async (tx) => {
          // B2 — успешно плащане ПРОВИЗИРА достъп: платил клиент не бива да
          // зависи само от checkout.session.completed (може да се загуби или
          // да дойде извън ред). Сетваме isPremium=true идемпотентно в СЪЩАТА
          // runOnce транзакция, ключирана по event.id.
          // C3 — същевременно нулираме pastDueSince (dunning възстановен), за
          // да не отнеме достъпа scheduler-ът.
          await tx.server.update({
            where: { id: server.id },
            data: {
              isPremium: true,
              // Срокът не се пипа и при повторно платен след дунинг (K2, 16.12.2026).
              // premiumSince само при първо активиране (пазим оригиналната дата).
              ...(server.premiumSince ? {} : { premiumSince: new Date() }),
              // Sync the tier if the invoice's price maps to a known plan.
              ...(!discordOwnedPaid && paidTier && { plan: paidTier.plan, billingInterval: paidTier.interval, planSource: "stripe" }),
              // Немапната цена + текущ plan=free → безопасен под premium (не
              // разчитаме на grandfather fallback-а, който дава whitelabel).
              ...(!discordOwnedPaid && !paidTier && server.plan === "free" && { plan: "premium", planSource: "stripe" }),
              // Статусът идва от ЖИВИЯ абонамент, не остава „past_due"/„unpaid"
              // след успешно събиране — иначе UI банерът и всеки бъдещ гейт по
              // статус четат застояла истина.
              stripeStatus: paidSub.status,
              pastDueSince: null,
            },
          });

          // UPSERT, не create. `PaymentLog.stripeInvoiceId` е @unique, а
          // ЕДНА И СЪЩА фактура минава през ДВА handler-а: payment_failed при
          // всеки неуспешен опит на Smart Retries, после paid при успеха.
          // Вторият create хвърляше P2002 — а сблъсъкът е ДЕТЕРМИНИРАН, значи
          // политиката „P2002 без маркер → хвърли, за да ретрайне Stripe"
          // ставаше безкраен цикъл: клиентът Е ПЛАТИЛ, isPremium никога не се
          // вдига, pastDueSince не се нулира и дунингът му отнема достъпа след
          // 14 дни. (Продавача, 07.08.2026)
          //
          // Ретраят не може да разреши детерминиран сблъсък — записът трябва да
          // е идемпотентен сам по себе си.
          await tx.paymentLog.upsert({
            where: { stripeInvoiceId: invoice.id },
            update: {
              amount: invoice.amount_paid,
              currency: invoice.currency || "eur",
              status: "paid",
              description: "Recurring subscription payment",
            },
            create: {
              serverId: server.id,
              stripeInvoiceId: invoice.id,
              amount: invoice.amount_paid,
              // F6 — fallback "eur" вместо "usd".
              currency: invoice.currency || "eur",
              status: "paid",
              description: "Recurring subscription payment",
            },
          });

        });
        if (paidDid && discordOwnedPaid) await flagDiscordStripeConflict(server, paidSub.status, event.type);
        break;
      }

      case "invoice.payment_failed": {
        const invoice = event.data.object;

        // Легаси: бивш агенционен абонамент → само одит (Д3). Без ЛС, без права,
        // без платежен лог — не е на нито един сървър.
        if (isLegacyAgencyInvoice(invoice)) {
          await legacyInvoiceEvent(invoice);
          break;
        }

        // ЗАСТОЯЛО СЪБИТИЕ не бива да сваля жив платец.
        //
        // `invoice.paid` вече иска абонаментът да е жив СЕГА, а този клон
        // нямаше нищо: пишеше `past_due` + `pastDueSince` безусловно. Stripe
        // ретрайва до 3 дни при не-2xx и не гарантира ред, значи ретрайнат
        // `payment_failed` СЛЕД успешното плащане слагаше ПЛАТЕН клиент в
        // дунинг — а `jobs/dunning.js` му сваля достъпа след 14 дни. При
        // годишен план няма следващо събитие, което да го спаси. Отгоре на
        // това `PaymentLog` за платената фактура се обръщаше на „failed".
        // (Червен екип, кръг 2, 07.08.2026)
        const failedSub = await liveSubscription(subscriptionIdFromInvoice(invoice));
        if (failedSub && (failedSub.status === "active" || failedSub.status === "trialing")) {
          console.warn(
            `⚠️ invoice.payment_failed за ${invoice.customer}: абонаментът е ${failedSub.status} — застояло/повторно събитие, НЕ свалям`,
          );
          break;
        }

        const server = await prisma.server.findFirst({
          where: { stripeCustomerId: String(invoice.customer) },
        });
        if (!server) break;

        // MO2 — сървърът е на Discord: провал по стария Stripe абонамент не е
        // дунинг на ТОЗИ сървър. Само Stripe статусът (живият, MO4); без
        // pastDueSince (иначе jobs/dunning.js сваля плана след 14 дни), без
        // платежен лог и без ЛС „Premium ще спре“ — то би било невярно.
        if (isDiscordPaid(server)) {
          const failedSubId = subscriptionIdFromInvoice(invoice) || server.stripeSubscriptionId;
          if (!failedSubId) break;
          const liveStatus = await currentSubscriptionStatus(failedSubId);
          // RT318-2 — събитие за ЧУЖД абонамент (сървърът пази друг sub_…) не пише
          // нищо по сървъра; жив чужд абонамент = двойно плащане → само алармата.
          // runOnce с празен ефект само маркира event.id (идемпотентност).
          if (server.stripeSubscriptionId && server.stripeSubscriptionId !== failedSubId) {
            const didForeign = await runOnce(async () => {});
            if (didForeign && hasLiveStripeSubscription({ stripeSubscriptionId: failedSubId, stripeStatus: liveStatus })) {
              await flagDiscordStripeConflict(server, liveStatus, event.type);
            }
            break;
          }
          const did = await runOnce(async (tx) => {
            await tx.server.update({
              where: { id: server.id },
              data: { stripeStatus: keepStickyStatus(server.stripeStatus, liveStatus) },
            });
          });
          if (did && hasLiveStripeSubscription({ stripeSubscriptionId: failedSubId, stripeStatus: liveStatus })) {
            await flagDiscordStripeConflict(server, liveStatus, event.type);
          }
          break;
        }

        // Д18.10 — фактура по ДРУГ абонамент (сървърът пази нов sub_…, старият е отменен): не е дунинг на
        // този, който се плаща. Иначе pastDueSince сваляше платен план след 14 дни. Само маркерът, като горе.
        const failedId = subscriptionIdFromInvoice(invoice);
        const otherSub = server.stripeSubscriptionId && failedId && server.stripeSubscriptionId !== failedId;
        // Абонаментът е свършил и тече платеният остатък — няма какво да „се провали“ (същото условие като при края).
        const paidTail = !server.stripeSubscriptionId && server.planSource !== "stripe" && server.accessUntil > new Date();
        if (otherSub || paidTail) {
          await runOnce(async () => {});
          break;
        }

        const didFail = await runOnce(async (tx) => {
          await tx.server.update({
            where: { id: server.id },
            data: {
              stripeStatus: "past_due",
              // C3 — маркираме началото на past_due само ако още не е маркиран
              // (за да броим от ПЪРВИЯ провал, не от всеки последващ ретрай).
              ...(server.pastDueSince ? {} : { pastDueSince: new Date() }),
            },
          });

          // Виж бележката при invoice.paid — същата фактура, същият @unique ключ.
          await tx.paymentLog.upsert({
            where: { stripeInvoiceId: invoice.id },
            update: {
              amount: invoice.amount_due,
              currency: invoice.currency || "eur",
              status: "failed",
              description: "Payment failed",
            },
            create: {
              serverId: server.id,
              stripeInvoiceId: invoice.id,
              amount: invoice.amount_due,
              // F6 — fallback "eur" вместо "usd".
              currency: invoice.currency || "eur",
              status: "failed",
              description: "Payment failed",
            },
          });
        });

        // Dunning известие до собственика — СТРАНИЧЕН ефект, нарочно ИЗВЪН
        // runOnce транзакцията: DM-ът не е бизнес-ефект и не бива да проваля
        // или забавя webhook-а (Stripe брои не-2xx/>5s за провал и ретрайва).
        // Fire-and-forget: не чакаме резултата, dmUser никога не хвърля.
        //
        // Идемпотентност: пращаме САМО когато runOnce реално е приложил ефекта
        // (didFail === true), т.е. точно веднъж на event.id. Преддоставка на
        // същото събитие → без втори DM. Всеки НОВ неуспешен опит на Smart
        // Retries е ново събитие с нов id → ново, желано напомняне.
        //
        // Линкът е към нашето табло (auth-gated), НЕ към Stripe portal сесия:
        // portal URL-ът дава достъп до фактури/платежен метод БЕЗ логин, а DM
        // може да бъде препратен или видян от друг.
        if (didFail) {
          dmUser(server.ownerId, {
            title: "⚠️ Payment failed for your Supreme Bot subscription",
            description:
              `We couldn't charge your payment method for **${server.name}**.\n\n` +
              "Your Premium features stay active for now while we retry automatically, " +
              "but they will be switched off if the payment keeps failing.\n\n" +
              "Most common causes: expired card, insufficient funds, or a bank block " +
              "requiring 3-D Secure confirmation.\n\n" +
              `**[Update your payment method](${process.env.FRONTEND_URL}/dashboard/${server.id}/premium)** ` +
              "— open “Manage subscription” there to reach the secure Stripe billing portal.",
            color: 0xff6b6b,
            footer: { text: "Supreme Bot · You receive this because you own this Discord server." },
            timestamp: new Date().toISOString(),
            // К11 — ЛС само с цел; получателят се сверява със собственика на сървъра.
          }, { purpose: "PAYMENT_FAILED", serverId: server.id }).catch(() => {});
        }
        break;
      }

      case "customer.subscription.deleted": {
        const sub = event.data.object;

        // Легаси: бивш агенционен абонамент → само одит (Д3). Грантът на
        // преместените сървъри е отделен и не зависи от този абонамент.
        if (isLegacyAgencySubscription(sub)) {
          await legacySubscriptionEvent(sub);
          break;
        }

        // v40 — докога е платено. При ОТМЯНА планът живее дотогава.
        const paidThrough = paidThroughFromSubscription(sub);

        // B4 — lookup с fallback по sub.metadata.serverId (out-of-order).
        const server = await findServerForSubscription(sub);
        if (!server) break;

        // RT3-1 — краят на ЧУЖД абонамент (сървърът пази друг sub_…, намерен е по
        // metadata.serverId) не пише нищо по сървъра — и в Discord, и в Stripe
        // клона. Иначе живият stripeSubscriptionId се нулира: hasLiveStripeSubscription
        // го губи, а refund/dispute не отменят живия абонамент → Stripe таксува пак.
        // runOnce с празен ефект само маркира event.id (идемпотентност, като RT318-2).
        if (server.stripeSubscriptionId && server.stripeSubscriptionId !== sub.id) {
          await runOnce(async () => {});
          break;
        }

        // Д18.10 — сървърът вече е отменен с платен остатък (без записан абонамент): закъснял край на по-стар
        // абонамент не отнема дните, за които е платено.
        if (!server.stripeSubscriptionId && server.planSource !== "stripe" && server.accessUntil > new Date()) {
          await runOnce(async () => {});
          break;
        }

        // К15.2 — краят на стария Stripe абонамент не спира Discord правото:
        // сървърът е на Discord → чистим само Stripe маркерите, план/достъп остават.
        if (server.planSource === "discord" && server.discordEntitlementId) {
          await runOnce(async (tx) => {
            await tx.server.update({
              where: { id: server.id },
              data: {
                stripeStatus: keepStickyStatus(server.stripeStatus, "canceled"),
                stripeSubscriptionId: null,
                pastDueSince: null,
              },
            });
          });
          break;
        }

        // v40 — ОТМЯНА ≠ REFUND. Отмененият клиент е платил текущия период и го
        // ползва докрай: `plan` пада на "free" (за да няма ново таксуване и да
        // не блокира нова покупка), а платеното живее в accessUntil+gracePlan,
        // които getServerTier чете. Върнати ли са парите (refunded/disputed),
        // гратис НЯМА — достъпът пада в същата секунда.
        // Гратис само ако периодът е бил ПЛАТЕН (виж PAID_PERIOD_STATUSES).
        // Изчерпан дунинг (`past_due` → `unpaid`) не е „отмяна“, а неплащане:
        // периодът е започнал, фактурата за него — никога платена.
        const graceUntil = periodWasPaid(server.stripeStatus) && paidThrough && paidThrough > new Date()
          ? paidThrough
          : null;
        // Тарифата, за която е платено: собствената колона, иначе цената по
        // абонамента. Без нея gracePlan би върнал „premium“ на whitelabel клиент.
        const gracePlan = graceUntil
          ? (server.plan && server.plan !== "free" ? server.plan : planFromSubscription(sub)?.plan || "premium")
          : null;

        const did = await runOnce(async (tx) => {
          await tx.server.update({
            where: { id: server.id },
            data: {
              // Гратисът Е платено състояние → суровата колона трябва да го
              // отразява, иначе четците на isPremium (списъкът с сървъри, bot
              // config) показват отменен-но-платен сървър като безплатен, докато
              // getServerTier връща платения gracePlan — разминаване. При churn
              // (без гратис) пада на false. (Одит 07.08.2026)
              isPremium: !!graceUntil,
              plan: "free",
              billingInterval: null,
              // planSource също пада: иначе остатъчното "stripe" блокира
              // по-късен Discord re-grant (mutual-exclusion guard-а).
              planSource: null,
              stripeStatus: keepStickyStatus(server.stripeStatus, "canceled"),
              stripeSubscriptionId: null,
              pastDueSince: null, // C3 — приключен абонамент, маркерът отпада.
              accessUntil: graceUntil,
              gracePlan,
              // С гратис котвата е самият accessUntil.
              ...(!graceUntil && accessEnded(server, sub.ended_at ?? event.created)),
            },
          });
          if (graceUntil) {
            await tx.auditLog.create({
              data: {
                actorTag: "STRIPE",
                serverId: server.id,
                action: "PREMIUM_GRACE_UNTIL_PERIOD_END",
                targetId: server.id,
                metadata: { accessUntil: graceUntil.toISOString(), gracePlan, subscriptionId: sub.id },
              },
            });
          }
        });

        if (did) {
          // Собствен план падна → сверявай бранд бота на ТОЗИ сървър. При grace с
          // whitelabel клиентът остава (tier още покрива); без grace — слиза.
          reconcileWhitelabel(server.id);
          console.log(
            graceUntil
              ? `⏳ Server ${server.id} отменен — достъп (${gracePlan}) до ${graceUntil.toISOString()}`
              : `❌ Server ${server.id} subscription canceled (churn)`,
          );
        }
        break;
      }

      case "customer.subscription.updated": {
        const sub = event.data.object;

        // Легаси: бивш агенционен абонамент → само одит (Д3).
        if (isLegacyAgencySubscription(sub)) {
          await legacySubscriptionEvent(sub);
          break;
        }

        // B4 — lookup с fallback по sub.metadata.serverId (out-of-order).
        const server = await findServerForSubscription(sub);
        if (!server) break;

        // ─── F5 — Политика на достъп спрямо статуса на абонамента ────────────
        // active/trialing → Premium ВКЛ. (платено или валиден пробен период).
        // past_due        → GRACE: оставяме isPremium=true до края на периода;
        //                   Smart Retries още опитват да съберат плащането.
        //                   Реалното отнемане при изчерпани ретраи идва после
        //                   като subscription.updated→unpaid/canceled или
        //                   subscription.deleted.
        // unpaid          → ретраите се изчерпаха → СВАЛЯМЕ isPremium=false.
        // incomplete_expired → първото плащане никога не мина (SCA/картов
        //                   провал в рамките на ~23ч) → достъп НЕ се дава →
        //                   isPremium=false.
        // canceled/paused → достъпът се отнема (canceled обикновено идва и
        //                   през subscription.deleted; тук е за подсигуряване).
        const isOff = (s) => ["unpaid", "incomplete_expired", "canceled", "paused"].includes(s);
        // past_due НЕ е в нито един списък → isPremium остава непроменен (grace).
        // C3 — но маркираме pastDueSince, за да може scheduler-ът да отнеме
        // достъпа, ако grace продължи >14 дни (Stripe не винаги довежда до
        // unpaid/canceled при определени dunning настройки).

        // К15.4 — сървърът е на Discord (платено право от entitlement). Старият
        // Stripe абонамент НЕ си връща сървъра: без planSource "stripe", без
        // смяна на план/достъп (нито вкл., нито изкл. — К15.2: мъртъв Stripe не
        // спира Discord правото). Пише се само Stripe статусът; жив статус = двойно
        // плащане → същият одит/аларма като при блокирано Discord дарение.
        if (server.planSource === "discord" && server.discordEntitlementId) {
          // MO4 — статусът от Stripe СЕГА, не от снимката (закъсняло „active“
          // след отмяна иначе възкресява мъртъв абонамент → вечен конфликт).
          const liveStatus = await currentSubscriptionStatus(sub.id);
          const live = hasLiveStripeSubscription({ stripeSubscriptionId: sub.id, stripeStatus: liveStatus });
          // RT318-2 — чужд абонамент (сървърът пази друг sub_…, намерен е по
          // metadata.serverId): нищо по сървъра; жив = двойно плащане → алармата.
          if (server.stripeSubscriptionId && server.stripeSubscriptionId !== sub.id) {
            const didForeign = await runOnce(async () => {});
            if (didForeign && live) await flagDiscordStripeConflict(server, liveStatus, event.type);
            break;
          }
          const did = await runOnce(async (tx) => {
            await tx.server.update({
              where: { id: server.id },
              data: {
                // id се записва само за ЖИВ абонамент — мъртъв няма какво да блокира.
                ...(!server.stripeSubscriptionId && live && { stripeSubscriptionId: sub.id }),
                stripeStatus: keepStickyStatus(server.stripeStatus, liveStatus),
                // RT2 — останалият от Stripe маркер не бива да вкара Discord
                // сървъра в дунинга (jobs/dunning.js).
                pastDueSince: null,
              },
            });
          });
          if (did && live) {
            await flagDiscordStripeConflict(server, liveStatus, event.type);
          }
          break;
        }

        // Д13.2 (3.19.0) — събитие за ДРУГ абонамент, докато сървърът има собствен жив: нищо по сървъра.
        // Иначе „canceled“ на стария сваля достъпа, платен с новия.
        const own = server.stripeSubscriptionId === sub.id;
        if (!own && hasLiveStripeSubscription(server)) {
          await runOnce(async () => {});
          break;
        }
        // Снимката в събитието важи само за собствен абонамент, който и при нас още тече. Във всеки друг
        // случай питаме Stripe: закъсняло „active“ или „past_due“ след отмяна иначе връща плана без плащане
        // или закача мъртъв абонамент, който блокира следваща покупка.
        const status = own && ["active", "trialing", "past_due"].includes(server.stripeStatus)
          ? sub.status
          : await currentSubscriptionStatus(sub.id);
        const premiumOn = ["active", "trialing"].includes(status);
        const premiumOff = isOff(status);
        // Приключен и вече откачен от сървъра: „deleted“ е записало края, няма какво да се добави. Сървър,
        // платен през Stripe, но още без записано ID (събитията идват разбъркано), се сваля — друг край няма.
        if (premiumOff && !own && (server.stripeSubscriptionId || server.planSource !== "stripe")) {
          await runOnce(async () => {});
          break;
        }

        const wasTrialing = server.stripeStatus === "trialing";
        // Reflect the current tier from the subscription's price (portal plan
        // switches are off since 3.18.0 (К14), but a Dashboard change still lands here).
        const subTier = planFromSubscription(sub);
        // Тих drift guard (както при invoice.paid): активен абонамент без
        // разпознаваема цена → env map разминат; логваме за диагностика.
        if (premiumOn && !subTier) {
          console.warn(`⚠️ subscription.updated за ${server.id}: цената не мапва към тарифа (провери STRIPE_PRICE_* env)`);
        }

        await runOnce(async (tx) => {
          await tx.server.update({
            where: { id: server.id },
            data: {
              // B4 — статусът е автентичният от Stripe (не хардкоднат
              // „trialing“). Ако сървърът е намерен по metadata (stripeSubscriptionId
              // още липсва при out-of-order), го записваме сега.
              // Жив абонамент измества и ID-то на мъртъв (3.19.0, Д18.10): иначе следващите му събития се
              // смятаха за чужди и достъпът не се сваляше.
              ...(!own && (premiumOn || !server.stripeSubscriptionId) && { stripeSubscriptionId: sub.id }),
              stripeStatus: premiumOn ? status : keepStickyStatus(server.stripeStatus, status),
              ...(premiumOn && !server.isPremium && {
                isPremium: true,
                premiumSince: new Date(),
              }),
              // Keep the tier in sync whenever access is on and the price maps.
              ...(premiumOn && subTier && { plan: subTier.plan, billingInterval: subTier.interval, planSource: "stripe" }),
              // Немапната цена + plan=free → безопасен под premium (иначе
              // grandfather fallback-ът би дал whitelabel над-грант).
              ...(premiumOn && !subTier && server.plan === "free" && { plan: "premium", planSource: "stripe" }),
              // Отнемане на достъп при изчерпани ретраи / изтекъл incomplete.
              ...(premiumOff && { isPremium: false, plan: "free", billingInterval: null, ...accessEnded(server, event.created) }),
              // C3 — past_due: засичаме началото (само при първи преход).
              ...(status === "past_due" && !server.pastDueSince && {
                pastDueSince: new Date(),
              }),
              // C3 — върнал се е към платен/пробен статус → нулираме маркера.
              ...(premiumOn && { pastDueSince: null }),
            },
          });
        });

        if (status === "active" && wasTrialing) {
          console.log(`✅ Server ${server.id} trial converted to paid subscription`);
        }
        if (premiumOff) {
          console.log(`❌ Server ${server.id} достъп отнет (статус: ${status})`);
        }
        break;
      }

      // ─── Спорът е ПРИКЛЮЧИЛ ────────────────────────────────────────────
      // Досега слушахме само `created` и оставяхме клиента отнет ЗАВИНАГИ дори
      // когато спорът се реши в НАША полза — тоест парите се връщат при нас, а
      // достъпът остава спрян. Клиентът е платил и няма услуга; нищо в системата
      // не го поправя само. (Продавача, одит 07.08.2026)
      case "charge.dispute.closed": {
        const dispute = event.data.object;
        // `won` = банката ни даде право; `lost`/`warning_closed` = парите си
        // отиват и отнемането е правилно, значи нищо не правим.
        if (dispute.status !== "won") {
          console.log(`⚖️ Спор ${dispute.id} приключи като „${dispute.status}“ — достъпът остава отнет.`);
          break;
        }
        let customerId = dispute.customer || null;
        if (!customerId && dispute.charge) {
          const ch = await stripe.charges.retrieve(String(dispute.charge));
          customerId = ch?.customer ? String(ch.customer) : null;
        }
        if (!customerId) break;

        const wonServer = await prisma.server.findFirst({ where: { stripeCustomerId: customerId } });
        if (!wonServer) break;
        // Възстановяваме САМО ако абонаментът наистина е жив в Stripe — иначе
        // печеленето на стар спор би възкресило отдавна прекратен клиент.
        const wonSub = await liveSubscription(wonServer.stripeSubscriptionId);
        if (!wonSub) {
          console.warn(`⚖️ Спор ${dispute.id} спечелен, но абонаментът на ${wonServer.id} не е жив — НЕ възстановявам сам.`);
          break;
        }
        // MO1 — сървърът е на Discord: спечеленият спор по стария Stripe платеж
        // не връща planSource „stripe“ и не пипа плана. Само статус + одит.
        if (isDiscordPaid(wonServer)) {
          const did = await runOnce(async (tx) => {
            await tx.server.update({
              where: { id: wonServer.id },
              data: { stripeStatus: wonSub.status },
            });
            await tx.auditLog.create({
              data: {
                actorTag: "STRIPE", serverId: wonServer.id,
                action: "STRIPE_DISPUTE_WON_DISCORD_PAID", targetId: wonServer.id,
                metadata: { disputeId: dispute.id, subscriptionId: wonSub.id ?? null },
              },
            });
          });
          if (did) await flagDiscordStripeConflict(wonServer, wonSub.status, event.type);
          break;
        }
        const wonTier = planFromSubscription(wonSub);
        await runOnce(async (tx) => {
          await tx.server.update({
            where: { id: wonServer.id },
            data: {
              isPremium: true,
              stripeStatus: wonSub.status,
              ...(wonTier && { plan: wonTier.plan, billingInterval: wonTier.interval, planSource: "stripe" }),
            },
          });
          await tx.auditLog.create({
            data: {
              actorTag: "STRIPE", serverId: wonServer.id,
              action: "PREMIUM_RESTORED_DISPUTE_WON", targetId: wonServer.id,
              metadata: { disputeId: dispute.id },
            },
          });
        });
        reconcileWhitelabel(wonServer.id);
        console.log(`⚖️ Спор ${dispute.id} спечелен — достъпът на ${wonServer.id} е върнат.`);
        break;
      }

      // ─── SCA при ПОДНОВЯВАНЕ ───────────────────────────────────────────────
      // Stripe праща това, а НЕ `payment_failed`, когато картата иска само
      // потвърждение с 3DS. Дунинг известието висеше само на `payment_failed`,
      // значи системата мълчеше точно когато на клиента му трябва едно
      // натискане — и след няколко дни абонаментът пада „необяснимо“.
      // (Продавача, одит 07.08.2026)
      case "invoice.payment_action_required": {
        const invoice = event.data.object;
        // Легаси: бивш агенционен абонамент → само одит (Д3), без ЛС.
        if (isLegacyAgencyInvoice(invoice)) {
          await legacyInvoiceEvent(invoice);
          break;
        }
        const actionServer = invoice.customer
          ? await prisma.server.findFirst({ where: { stripeCustomerId: String(invoice.customer) } })
          : null;
        if (!actionServer) break;

        const did = await runOnce(async (tx) => {
          await tx.auditLog.create({
            data: {
              actorTag: "STRIPE", serverId: actionServer.id,
              action: "PAYMENT_ACTION_REQUIRED", targetId: actionServer.id,
              metadata: { invoiceId: invoice.id, hostedUrl: invoice.hosted_invoice_url || null },
            },
          });
        });
        if (did && actionServer.ownerId) {
          // Достъпът НЕ се пипа — клиентът не е пропуснал плащане, а само не е
          // потвърдил. Свалянето тук би било наказание за банкова процедура.
          //
          // Линкът е към НАШЕТО табло, не към `hosted_invoice_url`: последният
          // отваря плащането БЕЗ логин, а DM може да бъде препратен. Същата
          // причина, поради която dunning известието по-горе също не праща
          // Stripe адрес. Самият Stripe и без това праща имейл за това събитие.
          Promise.resolve(dmUser(actionServer.ownerId, {
            title: "🔐 Плащането иска потвърждение от банката ти",
            description:
              `Подновяването на абонамента за **${actionServer.name}** е спряно на` +
              " 3-D Secure проверка — банката иска да потвърдиш плащането.\n\n" +
              "Premium функциите остават активни. Ако не потвърдиш, плащането ще" +
              " пропадне и след няколко опита достъпът ще спре.\n\n" +
              `**[Отвори билинга](${process.env.FRONTEND_URL}/dashboard/${actionServer.id}/premium)**` +
              " — оттам стигаш до защитения портал на Stripe. Проверù и имейла си.",
            color: 0xf0c24c,
            footer: { text: "Supreme Bot · Получаваш това, защото си собственик на този Discord сървър." },
            timestamp: new Date().toISOString(),
            // К11 — ЛС само с цел; получателят се сверява със собственика на сървъра.
          }, { purpose: "SCA_REQUIRED", serverId: actionServer.id })).catch(() => {});
        }
        console.log(`🔐 ${actionServer.id}: плащането иска 3DS потвърждение`);
        break;
      }

      case "charge.dispute.created": {
        // Chargeback — reclaim access immediately (funds are being pulled back).
        // Requires this event to be enabled on the Stripe webhook endpoint.
        const dispute = event.data.object;
        // Dispute НЯМА поле `customer` (SDK 22.x: само charge и payment_intent),
        // значи винаги минаваме през retrieve. Ако той се провали и сме го
        // гълтали, customerId оставаше null → break → 200 → събитието се губи
        // ЗАВИНАГИ, а парите вече са изтеглени. Сега хвърляме, за да ретрайне
        // Stripe. (Продавача, 07.08.2026)
        let customerId = dispute.customer || null;
        if (!customerId && dispute.charge) {
          customerId = (await stripe.charges.retrieve(dispute.charge)).customer;
        }
        if (!customerId && dispute.payment_intent) {
          const pi = await stripe.paymentIntents.retrieve(String(dispute.payment_intent));
          customerId = pi?.customer || null;
        }
        const server = customerId
          ? await prisma.server.findFirst({ where: { stripeCustomerId: customerId } })
          : null;
        if (!server) {
          // Легаси: никой сървър няма клиента, но той е бивш агенционен (Д5) →
          // спиране на абонаментите, одит и аларма; грантовете не се пипат.
          if (await legacyAgencyMoneyBack(customerId, LEGACY_AGENCY_AUDIT.DISPUTE, { disputeId: dispute.id })) break;
          console.warn(`⚠️ dispute ${dispute.id}: няма сървър за customer ${customerId ?? "неизвестен"}`);
          break;
        }
        // v40 — парите се теглят обратно: спираме и самия абонамент, за да няма
        // следващо таксуване по оспорена карта, и зануляваме гратиса (ако
        // subscription.deleted е дошло преди това и е дало достъп до края).
        const disputedSubId = server.stripeSubscriptionId;
        // MO1 — сървърът е на Discord: чарджбекът е по СТАР Stripe платеж, а
        // правото се плаща в Discord. Само Stripe маркерът + одит; план, достъп
        // и бранд ботът остават. Старият абонамент пак се отменя (по-долу).
        if (isDiscordPaid(server)) {
          await runOnce(async (tx) => {
            await tx.server.update({ where: { id: server.id }, data: { stripeStatus: "disputed" } });
            await tx.auditLog.create({ data: { actorTag: "STRIPE", serverId: server.id, action: "STRIPE_DISPUTE_DISCORD_PAID", targetId: server.id, metadata: { disputeId: dispute.id, canceledSubscriptionId: disputedSubId ?? null } } });
          });
          await cancelSubscriptionNow(disputedSubId, `chargeback ${dispute.id}`);
          console.log(`⚠️ Server ${server.id} — chargeback по стар Stripe платеж; Discord правото остава`);
          break;
        }
        await runOnce(async (tx) => {
          await tx.server.update({
            where: { id: server.id },
            data: {
              isPremium: false, plan: "free", billingInterval: null,
              stripeStatus: "disputed",
              accessUntil: null, gracePlan: null,
              ...accessEnded(server, event.created),
              // `stripeSubscriptionId` НЕ се занулява тук. Отмяната в Stripe
              // става ИЗВЪН транзакцията: провали ли се, връщаме 500, Stripe
              // ретрайва, маркерът вече е записан → този update се пропуска.
              // Занулен ли беше id-то, ретраят не намира какво да отмени и
              // абонаментът остава ЖИВ по картата, чиито пари сме върнали.
              // Не е и вредно да остане: `stripeStatus` е в списъка с прекратени
              // статуси, значи никакъв grandfather не минава през него.
            },
          });
          await tx.auditLog.create({ data: { actorTag: "STRIPE", serverId: server.id, action: "PREMIUM_REVOKED_DISPUTE", targetId: server.id, metadata: { disputeId: dispute.id, canceledSubscriptionId: disputedSubId ?? null } } });
        });
        // Извън транзакцията: мрежово извикване не бива да държи ред заключен, а
        // провалът му вече не може да отмени записа (достъпът Е отнет). Хвърля
        // при истинска грешка → Stripe ретрайва → маркерът спира двойния ефект.
        await cancelSubscriptionNow(disputedSubId, `chargeback ${dispute.id}`);
        reconcileWhitelabel(server.id); // chargeback → бранд ботът на сървъра слиза
        console.log(`⚠️ Server ${server.id} Premium revoked — chargeback/dispute`);
        break;
      }

      case "charge.refunded": {
        // Full refund → revoke access. Partial refund (e.g. proportional consumer
        // withdrawal under Art. 14(3)) → keep access. Requires the charge.refunded
        // event enabled on the Stripe webhook endpoint.
        const charge = event.data.object;
        if (charge.amount_refunded < charge.amount) {
          // ЧАСТИЧНО връщане: достъпът ОСТАВА (клиентът е платил остатъка), но
          // състоянието трябва да се отбележи, иначе по-късна отмяна дава
          // ГРАТИС за същия период — тоест връщаме част от парите И подаряваме
          // остатъка от периода. При годишен White-label това е ~€90 обратно
          // плюс 11 месеца безплатно. Allowlist-ът `PAID_PERIOD_STATUSES` не
          // хващаше този вход, защото съди по колона, която частичното връщане
          // нарочно не пипаше. (Червен екип, кръг 2, 07.08.2026)
          //
          // `partially_refunded` НЕ е в allowlist-а → нула гратис при отмяна.
          // `isPremium`/`plan` НЕ се пипат — достъпът тече до края на периода.
          const partialTarget = charge.customer
            ? await prisma.server.findFirst({ where: { stripeCustomerId: String(charge.customer) } })
            : null;
          if (partialTarget) {
            await runOnce(async (tx) => {
              await tx.server.update({
                where: { id: partialTarget.id },
                data: { stripeStatus: "partially_refunded" },
              });
              await tx.auditLog.create({
                data: {
                  actorTag: "STRIPE", serverId: partialTarget.id,
                  action: "PREMIUM_PARTIAL_REFUND", targetId: partialTarget.id,
                  metadata: { chargeId: charge.id, refunded: charge.amount_refunded, total: charge.amount },
                },
              });
            });
            console.log(`↩️ Server ${partialTarget.id} — частично връщане, достъпът остава, гратис НЯМА`);
          }
          break;
        }
        const server = charge.customer
          ? await prisma.server.findFirst({ where: { stripeCustomerId: charge.customer } })
          : null;
        if (!server) {
          // Легаси: пълен refund по бивш агенционен клиент без сървър (Д5).
          if (charge.customer) {
            await legacyAgencyMoneyBack(charge.customer, LEGACY_AGENCY_AUDIT.REFUND, { chargeId: charge.id });
          }
          break;
        }
        // v40 — върнати пари: и абонаментът спира, и гратисът се занулява.
        const refundedSubId = server.stripeSubscriptionId;
        // MO1 — сървърът е на Discord: върнат е СТАР Stripe платеж (алармата К15
        // подканва точно към това), а правото се плаща в Discord. Само Stripe
        // маркерът + одит; план, достъп и бранд ботът остават. Старият
        // абонамент пак се отменя — иначе следва таксуване по върнатата карта.
        if (isDiscordPaid(server)) {
          await runOnce(async (tx) => {
            await tx.server.update({ where: { id: server.id }, data: { stripeStatus: "refunded" } });
            await tx.auditLog.create({ data: { actorTag: "STRIPE", serverId: server.id, action: "STRIPE_REFUND_DISCORD_PAID", targetId: server.id, metadata: { chargeId: charge.id, canceledSubscriptionId: refundedSubId ?? null } } });
          });
          await cancelSubscriptionNow(refundedSubId, `refund ${charge.id}`);
          console.log(`↩️ Server ${server.id} — пълно връщане по стар Stripe платеж; Discord правото остава`);
          break;
        }
        await runOnce(async (tx) => {
          await tx.server.update({
            where: { id: server.id },
            data: {
              isPremium: false, plan: "free", billingInterval: null,
              stripeStatus: "refunded",
              accessUntil: null, gracePlan: null,
              ...accessEnded(server, event.created),
              // `stripeSubscriptionId` НЕ се занулява тук. Отмяната в Stripe
              // става ИЗВЪН транзакцията: провали ли се, връщаме 500, Stripe
              // ретрайва, маркерът вече е записан → този update се пропуска.
              // Занулен ли беше id-то, ретраят не намира какво да отмени и
              // абонаментът остава ЖИВ по картата, чиито пари сме върнали.
              // Не е и вредно да остане: `stripeStatus` е в списъка с прекратени
              // статуси, значи никакъв grandfather не минава през него.
            },
          });
          await tx.auditLog.create({ data: { actorTag: "STRIPE", serverId: server.id, action: "PREMIUM_REVOKED_REFUND", targetId: server.id, metadata: { chargeId: charge.id, canceledSubscriptionId: refundedSubId ?? null } } });
        });
        await cancelSubscriptionNow(refundedSubId, `refund ${charge.id}`);
        reconcileWhitelabel(server.id); // refund → бранд ботът на сървъра слиза
        console.log(`↩️ Server ${server.id} Premium revoked — full refund`);
        break;
      }
    }

    res.json({ received: true });
  } catch (err) {
    // Провалът на webhook е ПАРИЧЕН инцидент: Stripe ще ретрайва, но ако
    // причината е трайна (бъг, схема, недостъпна база), правата на платил
    // клиент мълчаливо не се дават. Досега това стигаше само до `console.error`
    // — `next(err)` не се вика, значи Sentry error handler-ът на index.js
    // никога не го вижда и в таблото няма нито едно събитие. Затова тук
    // залавяме изрично, с типа на събитието като таг, за да се вижда КОЙ
    // webhook гори. (Наблюдателят, одит 07.08.2026)
    console.error("Stripe webhook processing error:", err);
    try {
      const Sentry = await import("@sentry/node");
      Sentry.captureException(err, {
        tags: { webhook: "stripe", eventType: event?.type || "unknown" },
        extra: { eventId: event?.id || null },
      });
    } catch { /* Sentry по избор — логът остава */ }
    // 500 нарочно: това е сигналът, по който Stripe ретрайва.
    res.status(500).json({ error: "Webhook processing failed" });
  }
});

// ─── GET /api/stripe/status/:serverId ────────────────────────────────────────

router.get("/status/:serverId", requireAuth, loadUser, requireServerAdmin, requireStripe, async (req, res, next) => {
  try {
    const server = await prisma.server.findUnique({
      where: { id: req.params.serverId },
      select: {
        isPremium: true, plan: true, billingInterval: true, premiumSince: true,
        stripeStatus: true, stripeSubscriptionId: true,
        // v40 — отменен, но платен до края: планът е "free", достъпът не е.
        accessUntil: true, gracePlan: true,
      },
    });

    if (!server) return res.status(404).json({ error: "Server not found" });

    let subscriptionDetails = null;
    if (server.stripeSubscriptionId) {
      try {
        const sub = await stripe.subscriptions.retrieve(server.stripeSubscriptionId, {
          expand: ["items.data"],
        });
        // B1 — в API 2026-06-24.dahlia current_period_end е на ниво
        // subscription item, НЕ на самия subscription (потвърдено в SDK v22
        // типовете: SubscriptionItems.d.ts). Ръчният fallback към несъществуващ
        // sub.current_period_end е премахнат — четем директно от items.data[0].
        const periodEnd = sub.items?.data?.[0]?.current_period_end ?? null;
        subscriptionDetails = {
          status: sub.status,
          currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
          cancelAtPeriodEnd: sub.cancel_at_period_end,
        };
      } catch (e) {
        // Subscription might not exist in Stripe anymore
        console.warn(`Could not retrieve Stripe sub ${server.stripeSubscriptionId}: ${e.message}`);
      }
    }

    // Effective поглед: суровите полета остават за обратна съвместимост, а
    // ефективният план (вкл. безплатния White-label грант) идва от getServerTier.
    // v40 — резолвът на плана вече не се преписва тук. Локалната формула не
    // знаеше за гратиса след отмяна (accessUntil/gracePlan) и връщаше „free“ на
    // клиент, който ползва платен период — дашбордът му предлагаше да купи
    // това, за което вече е платил. getServerTier е източникът на истината.
    const tier = await getServerTier(req.params.serverId);
    const graceActive = !!(server.accessUntil && server.accessUntil > new Date());

    res.json({
      ...server,
      isPremium: tier.isPremium,
      effectivePlan: tier.plan,
      // Гратис след отмяна — фронтендът показва „достъп до …“ вместо „купи“.
      graceActive,
      subscriptionDetails,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
