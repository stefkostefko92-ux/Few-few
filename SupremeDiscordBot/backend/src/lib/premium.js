// backend/src/lib/premium.js
// Central source of truth for tiers, feature-gating and limits.
// Routes, middleware, the bot and the public API all reference this so
// enforcement stays consistent.
//
// v3.0 tier ladder (see docs/PRICING.md):
//   free       — base limits, no premium features
//   premium    — €4.99/mo · €49/yr — all premium features EXCEPT white-label
//   whitelabel — €9.99/mo · €99/yr — premium + white-label custom bot
//
// 3.18.0: многосървърните пакети са приключили (docs/AGENCY_REMOVAL_SPEC.md).
// Сървърите в тях носят отделен безплатен White-label грант (`grantPlan`,
// `grantUntil`) — втори, независим източник на права с крайна дата.
//
// `Server.isPremium` (boolean) is retained and kept in sync (платено ⇔ true)
// for backward-compat; the authoritative value is the resolved plan.

import { prisma } from "./prisma.js";

// ═══════════════════════════════════════════════════════════════════════════
// FEATURE MATRIX
// ═══════════════════════════════════════════════════════════════════════════
// Each entry: { label, category }. `minPlan` (optional) raises the tier a
// feature needs; default is "premium". Only white-label lives higher.

export const PREMIUM_FEATURES = {
  // ─── Ticket panel features ─────────────────────────────────────────────
  "panel.observerRoles":       { label: "Observer Roles",              category: "Tickets" },
  "panel.dmOnOpen":            { label: "DM on Ticket Open",           category: "Tickets" },
  "panel.dmOnClose":           { label: "DM on Ticket Close",          category: "Tickets" },
  "panel.closeAskMessage":     { label: "Custom Close Confirmation",   category: "Tickets" },
  "panel.feedbackEnabled":     { label: "Feedback Ratings",            category: "Tickets" },
  "panel.inactivityAutoClose": { label: "Inactivity Auto-Close",       category: "Tickets" },
  "panel.autoCloseOnLeave":    { label: "Auto-Close on User Leave",    category: "Tickets" },
  "panel.multipleCategories":  { label: "Separate Open/Closed Categories", category: "Tickets" },
  "panel.unlimitedCount":      { label: "Up to 50 Panels",             category: "Tickets" },
  "panel.sla":                 { label: "SLA Tracking",                category: "Tickets" },

  // ─── Ticket actions ────────────────────────────────────────────────────
  "ticket.claim":              { label: "Ticket Claiming",             category: "Tickets" },
  "ticket.escalate":           { label: "Panel Escalation",            category: "Tickets" },
  "ticket.rename":             { label: "Rename Tickets",              category: "Tickets" },

  // ─── Forms / Applications ──────────────────────────────────────────────
  "form.conditionalBranching": { label: "Conditional Form Branching",  category: "Forms" },
  "form.validationRegex":      { label: "Regex Validation",            category: "Forms" },
  "form.cooldowns":            { label: "Submission Cooldowns",        category: "Forms" },
  "form.autoRoleOnReview":     { label: "Auto Role on Accept/Deny",    category: "Forms" },
  "form.customDmMessages":     { label: "Custom DM Messages",          category: "Forms" },
  "form.maxQuestions50":       { label: "50 Questions per Form",       category: "Forms" },
  "form.unlimited":            { label: "Up to 50 Forms",              category: "Forms" },

  // ─── Verification ──────────────────────────────────────────────────────
  // НАРОЧНО ПРАЗНО. Защитата срещу рейд НЕ се продава.
  //
  // Дотук „Math Captcha" и „Account Age Requirement" бяха платени. Това
  // създаваше три проблема, всеки по-тежък от приходите, които носеха:
  //   1. Безплатният план оставаше с BUTTON верификация — „натисни бутон, за
  //      да те пуснем". Бот натиска бутон тривиално, тоест защитата беше
  //      театър точно за сървърите, които най-често са мишена.
  //   2. Изтичането на плана СВАЛЯШЕ защитата ТИХО и със задна дата: панелът
  //      в таблото изглежда същият, а ботът вече приема гол клик от акаунт,
  //      създаден вчера. Никой не научава.
  //   3. Вредата пада върху ТРЕТИ ЛИЦА — членовете на общността, — не върху
  //      неплатилия клиент.
  //
  // CISA „Secure by Design" (доброволен ангажимент, подписан от голяма част
  // от индустрията) казва право: защитните функции (MFA, логване, SSO) трябва
  // да са налични БЕЗ допълнително заплащане. Възрастта на акаунта е основната
  // защита срещу еднократни акаунти — точно тя не бива да е зад каса.
  //
  // Приходите остават в удобството и мащаба: бранд бот, публично API,
  // аналитика, задържане. Ако някога това се преобърне, връщането е
  // един ред — но решението трябва да е съзнателно, не по инерция.

  // ─── Automation ────────────────────────────────────────────────────────
  "automation.sticky":         { label: "Sticky Messages",             category: "Automation" },
  "automation.scheduled":      { label: "Scheduled Messages",          category: "Automation" },
  "automation.recurring":      { label: "Recurring Messages",          category: "Automation" },

  // ─── Integrations ──────────────────────────────────────────────────────
  "integrations.webhooks":     { label: "Webhook Integrations",        category: "Integrations" },
  "integrations.restApi":      { label: "Public REST API",             category: "Integrations" },
  "integrations.roundRobin":   { label: "Round-Robin Assignment",      category: "Integrations" },
  // White-label lives one tier above the rest.
  "integrations.whiteLabel":   { label: "White-Label Bot",             category: "Integrations", minPlan: "whitelabel" },

  // ─── Data ──────────────────────────────────────────────────────────────
  "data.csvExport":            { label: "CSV Export",                  category: "Data" },
  "data.longRetention":        { label: "Unlimited Transcript Retention", category: "Data" },
  "data.panelDuplicate":       { label: "Duplicate Panels",            category: "Data" },
  // v50 — Server Season (играта)
  "game.shop50":               { label: "50 Shop Items",               category: "Game" },
  "game.levelRolesUnlimited":  { label: "100 Level Roles",             category: "Game" },
  "game.companionsFull":       { label: "Full Companion Collection",   category: "Game" },
  "game.quests3":              { label: "3 Active Server Quests",      category: "Game" },
  "game.kbTrivia":             { label: "Knowledge Base Trivia",       category: "Game" },
};

// ═══════════════════════════════════════════════════════════════════════════
// LIMITS
// ═══════════════════════════════════════════════════════════════════════════
export const BASE_LIMITS = {
  panels:             1,
  forms:              2,
  questionsPerForm:   5,
  verificationPanels: 1,
  webhooks:           0,
  stickiesPerServer:  0,
  scheduledPerServer: 0,
  recurringScheduled: false,
  transcriptRetentionDays: 30,
  kbArticles:         3, // v32 — Knowledge Base
  reactionRoleMessages: 2, // v33 — Reaction Roles
  // v50 — Server Season
  shopItems:          5,
  levelRoles:         5,
  companionSlots:     1,
  activeQuests:       1,
  // v57 — резервни копия на сървъра (docs/BACKUP_SPEC.md, Б4). Връщането НЕ зависи от плана (Б6).
  manualBackups:       2,
  autoBackupsKept:     1,
  autoBackupEveryDays: 7,
};

export const PREMIUM_LIMITS = {
  panels:             50,
  forms:              50,
  questionsPerForm:   50,
  verificationPanels: 10,
  webhooks:           20,
  stickiesPerServer:  100,
  scheduledPerServer: 100,
  recurringScheduled: true,
  transcriptRetentionDays: null, // null = forever
  kbArticles:         50, // v32 — Knowledge Base
  reactionRoleMessages: 25, // v33 — Reaction Roles
  // v50 — Server Season
  shopItems:          50,
  levelRoles:         100,
  companionSlots:     1000,
  activeQuests:       3,
  // v57 — резервни копия на сървъра
  manualBackups:       25,
  autoBackupsKept:     7,
  autoBackupEveryDays: 1,
};

// ═══════════════════════════════════════════════════════════════════════════
// PLANS
// ═══════════════════════════════════════════════════════════════════════════
// rank is used for "does plan X satisfy feature/limit Y" comparisons.
export const PLANS = {
  free:       { rank: 0, id: "free",       label: "Free",        whiteLabel: false, maxServers: 1,  limits: BASE_LIMITS },
  premium:    { rank: 1, id: "premium",    label: "Premium",     whiteLabel: false, maxServers: 1,  limits: PREMIUM_LIMITS },
  whitelabel: { rank: 2, id: "whitelabel", label: "White-label", whiteLabel: true,  maxServers: 1,  limits: PREMIUM_LIMITS },
};

/** Normalize an arbitrary plan string to a known plan config (defaults to free). */
export function planConfig(plan) {
  return PLANS[plan] || PLANS.free;
}

/** Minimum plan rank a feature requires. */
function featureMinRank(featureKey) {
  const min = PREMIUM_FEATURES[featureKey]?.minPlan;
  return min ? planConfig(min).rank : PLANS.premium.rank;
}

/** Does a resolved plan satisfy a feature? */
export function planHasFeature(plan, featureKey) {
  return planConfig(plan).rank >= featureMinRank(featureKey);
}

// ═══════════════════════════════════════════════════════════════════════════
// TIER SANITIZATION — гейт при ЧЕТЕНЕ, не само при запис
// ═══════════════════════════════════════════════════════════════════════════
// Premium полетата на панела се записваха гейтнати (validatePremiumFields), но
// ботът ги ИЗПЪЛНЯВА суров, ако са truthy — независимо от tier. Значи свален на
// free сървър (край на грант, отмяна, дунинг) продължаваше да праща DM при отваряне,
// да добавя observer роли, да авто-затваря по неактивност и т.н. от запазените
// стойности. Тук ги нулираме според ЕФЕКТИВНИЯ план, преди конфигът да стигне
// до бота. Всяко поле → своя feature ключ. (Одит 07.08.2026)
const PANEL_FEATURE_STRIP = {
  "panel.dmOnOpen":            (p) => { p.dmOnOpen = false; p.dmOnOpenMessage = null; },
  "panel.dmOnClose":           (p) => { p.dmOnClose = false; p.dmOnCloseMessage = null; },
  // Двустъпковото затваряне (closeAskEnabled) е базово; само CUSTOM текстът е premium.
  "panel.closeAskMessage":     (p) => { p.closeAskMessage = null; },
  "panel.feedbackEnabled":     (p) => { p.feedbackEnabled = false; },
  "panel.inactivityAutoClose": (p) => { p.inactivityCloseHours = null; },
  "panel.autoCloseOnLeave":    (p) => { p.autoCloseOnLeave = false; },
  "panel.observerRoles":       (p) => { p.observerRoleIds = []; },
  "panel.sla":                 (p) => { p.slaFirstResponseMinutes = null; p.slaResolutionMinutes = null; },
  "panel.multipleCategories":  (p) => { p.categoryClosedId = null; },
  // 3.25.0: приоритетът мести тикета — същото право като /ticket move. Ключовете са само в настройките на формата.
  "ticket.escalate":           (p) => { for (const k of Object.keys(p)) if (/^priorityCategory\w+Id$/.test(k)) p[k] = null; },
};

/** Нулира premium полетата на панел, които планът не покрива. Мутира и връща p. */
export function sanitizePanelForTier(panel, plan) {
  if (!panel) return panel;
  for (const [featureKey, strip] of Object.entries(PANEL_FEATURE_STRIP)) {
    if (!planHasFeature(plan, featureKey)) strip(panel);
  }
  return panel;
}

/**
 * Колко дълго СЛЕД края на платения период клиентът още може да си вземе данните.
 *
 * Живее тук, защото го ползват две несвързани места и трябва да са СЪГЛАСНИ:
 * `routes/export.js` (пуска експорта) и `services/scheduler.js` (отлага метлата).
 * Разминат ли се, правото на експорт остава на хартия — метлата минава първа.
 * Основание: чл. 16(4) Дир. (ЕС) 2019/770 (ЗПЦСЦУПС).
 */
export const EXPORT_GRACE_DAYS = 30;

/**
 * Котвата на прозореца: най-късният от края на платения период (Stripe),
 * края на пробата и `paidAccessEndedAt` (край на Discord абонамент, А1).
 * `paidAccessEndedAt` НЕ е `accessUntil`: то не вдига плана, само държи прозореца.
 */
function exportAnchor(server) {
  return [server?.accessUntil, server?.trialEndsAt, server?.paidAccessEndedAt]
    .filter(Boolean)
    .sort((a, b) => b - a)[0];
}

/**
 * Стойността за `paidAccessEndedAt`, когато платеният достъп свършва (3.19.0, Д13): истинският край, а не
 * моментът, в който сме го научили. Никога в бъдещето (прозорецът щеше да се удължи с неплатено време) и
 * никога по-рано от вече записаното (по-късен край през друг доставчик се пази).
 */
export function paidAccessEnd(server, endedAt, now = new Date()) {
  const end = endedAt instanceof Date && endedAt < now ? endedAt : now;
  const saved = server?.paidAccessEndedAt;
  return saved && saved > end ? saved : end;
}

/**
 * Записът при край на платен достъп (3.19.0, Д13) — само ако е имало такъв: „deleted“ месец след „unpaid“ не
 * отваря прозореца наново, а никога неплатен няма какво да изнася по това право. Остатъкът след отмяна
 * (`accessUntil`) също е платен достъп: който го нулира, иначе губеше датата, от която тече прозорецът (Д18.10).
 */
export function accessEndPatch(server, endedAt = null) {
  if (server.isPremium || (server.plan && server.plan !== "free")) return { paidAccessEndedAt: paidAccessEnd(server, endedAt) };
  return server.accessUntil ? { paidAccessEndedAt: paidAccessEnd(server, server.accessUntil) } : {};
}

/** Още ли е в прозореца за експорт този сървър? Котва: край на платения период. */
export function inExportWindow(server, now = Date.now()) {
  const anchor = exportAnchor(server);
  return !!anchor && anchor.getTime() + EXPORT_GRACE_DAYS * 86400_000 > now;
}

/**
 * Същото правило като `inExportWindow`, но като Prisma `where` върху Server:
 * сървърите, чийто прозорец за експорт е ЗАТВОРЕН (или никога не е имало платен
 * период). За заявки, които трият данни на безплатни сървъри — те трябва да
 * прескачат сървър, чийто план е свършил преди по-малко от 30 дни.
 *
 * ЗАЩО е отделна функция, а не проверка в цикъл: чистката избира ТИКЕТИ с
 * `take: 500`; ако филтърът е след заявката, първите 500 може да са все на
 * сървъри в прозореца и останалите никога няма да дойдат на ред.
 */
export function exportWindowClosedWhere(now = new Date()) {
  const cutoff = new Date(now.getTime() - EXPORT_GRACE_DAYS * 86400_000);
  const closed = (field) => ({ OR: [{ [field]: null }, { [field]: { lte: cutoff } }] });
  return { AND: [closed("accessUntil"), closed("trialEndsAt"), closed("paidAccessEndedAt")] };
}

/** Колко дни пази затворените тикети безплатният план: избраният срок, но най-много 30 (виж syncServerPaidFlag). */
export const freeRetentionDays = (server) => Math.min(server?.archiveRetentionDays ?? 30, 30);

/** ISO краят на прозореца (за таблото: `exportUntil`) или null, ако няма/е изтекъл. */
export function exportWindowUntil(server, now = Date.now()) {
  const anchor = exportAnchor(server);
  if (!anchor) return null;
  const until = anchor.getTime() + EXPORT_GRACE_DAYS * 86400_000;
  return until > now ? new Date(until).toISOString() : null;
}

// ─── Форми ────────────────────────────────────────────────────────────────────
// ЗАЩО (червен екип, одит 07.08.2026): premium полетата на формите се гейтваха
// САМО при запис (`routes/forms.js`). Тоест клиент, който е конфигурирал
// cooldown, таван на подаванията, regex валидация и разклоняване, докато е
// плащал, продължаваше да ги ползва след свалянето на плана — `routes/bot.js`
// връщаше формите сурови, а `applicationSubmit.js` изпълняваше правилата, без
// изобщо да пита за тарифа. Панелите вече бяха покрити; формите — не.
//
// Това е дефектен клас Г: гейт на ЗАПИСА, не на ИЗПЪЛНЕНИЕТО. Записът е само
// една от вратите; изпълнението е единственото място, което наистина решава.
/**
 * Базов cooldown между подавания за БЕЗПЛАТНАТА тарифа.
 *
 * ЗАЩО НЕ НУЛА (червен екип, кръг 2, 07.08.2026): първата версия на санитайзера
 * зануляваше `cooldownSeconds` на free — тоест свалянето на плана махаше и
 * последната пречка пред спама. Преди санитайзера конфигурираният cooldown
 * важеше за всяка тарифа, значи поправката ОТСЛАБИ безплатния план вместо само
 * да отнеме платената функция.
 *
 * Платеното е „сам си избираш cooldown-а и таван на подаванията“. Защитата от
 * злоупотреба не е платена функция — тя пази НАС. Затова free пада на базов
 * праг, не на нула. Таванът (`maxSubmissions`) си остава изцяло платен: 60
 * секунди вече спират спама, а „максимум N кандидатури“ е продуктово правило.
 */
export const BASE_FORM_COOLDOWN_SECONDS = 60;

const FORM_FEATURE_STRIP = {
  "form.autoRoleOnReview": (f) => { f.acceptRoleIds = []; f.denyRoleIds = []; f.removeRoleIds = []; },
  "form.customDmMessages": (f) => { f.acceptMessage = null; f.denyMessage = null; },
  "form.cooldowns":        (f) => {
    f.cooldownSeconds = BASE_FORM_COOLDOWN_SECONDS;
    f.maxSubmissions = null;
  },
};

const QUESTION_FEATURE_STRIP = {
  "form.validationRegex":      (q) => { q.validationRegex = null; q.validationMessage = null; },
  "form.conditionalBranching": (q) => { q.branches = null; },
};

/**
 * Нулира premium полетата на форма (и на въпросите ѝ), които планът не покрива.
 * Мутира и връща формата — същият договор като `sanitizePanelForTier`.
 */
export function sanitizeFormForTier(form, plan) {
  if (!form) return form;
  for (const [featureKey, strip] of Object.entries(FORM_FEATURE_STRIP)) {
    if (!planHasFeature(plan, featureKey)) strip(form);
  }
  for (const q of form.questions || []) {
    for (const [featureKey, strip] of Object.entries(QUESTION_FEATURE_STRIP)) {
      if (!planHasFeature(plan, featureKey)) strip(q);
    }
  }
  return form;
}

// ═══════════════════════════════════════════════════════════════════════════
// STRIPE PRICE ↔ PLAN and DISCORD SKU ↔ PLAN mapping (env-driven)
// ═══════════════════════════════════════════════════════════════════════════
// Populate these envs from scripts/stripe-setup.sh output / Discord Dev Portal.

function stripePriceMap() {
  const e = process.env;
  const m = new Map();
  // Всеки env може да носи СПИСЪК от price id-та (запетая-разделен): при
  // ценова промяна Stripe цените са неизменими → новата е ПЪРВА (checkout),
  // старите остават в списъка, за да се разпознават при подновяване на
  // grandfather-нати абонати (иначе webhook-ът би ги „свалил“ на грешен план).
  const add = (ids, plan, interval) => {
    for (const id of String(ids || "").split(",").map((s) => s.trim()).filter(Boolean)) {
      m.set(id, { plan, interval });
    }
  };
  add(e.STRIPE_PRICE_PREMIUM_MONTH,    "premium",    "month");
  add(e.STRIPE_PRICE_PREMIUM_YEAR,     "premium",    "year");
  add(e.STRIPE_PRICE_WHITELABEL_MONTH, "whitelabel", "month");
  add(e.STRIPE_PRICE_WHITELABEL_YEAR,  "whitelabel", "year");
  // Д6 (3.18.0) — легаси маркери: многосървърните цени вече не се продават, но
  // сървърен абонамент може да е сменен на такава цена през портала. Правата им
  // са White-label (същият ранг), никога тихият резервен „premium“ в webhook-а.
  add(e.STRIPE_PRICE_AGENCY5_MONTH,    "whitelabel", "month");
  add(e.STRIPE_PRICE_AGENCY5_YEAR,     "whitelabel", "year");
  add(e.STRIPE_PRICE_AGENCY10_MONTH,   "whitelabel", "month");
  add(e.STRIPE_PRICE_AGENCY10_YEAR,    "whitelabel", "year");
  // Legacy single price (€9.99 which historically INCLUDED white-label) →
  // grandfather those subscribers into the white-label tier.
  add(e.STRIPE_PRICE_ID, "whitelabel", "month");
  return m;
}

/**
 * Кои платени двойки (тарифа × период) НЯМАТ конфигурирана Stripe цена.
 *
 * ЗАЩО (VPS-аджията, одит 07.08.2026): `.env.example` носеше само наследения
 * `STRIPE_PRICE_ID`, а `stripePriceMap()` е тих — липсващ env просто не влиза в
 * картата. Деплой по образеца значи ЧАСТИЧНО конфигурирани цени, а частичното
 * е по-опасно от липсващото: checkout за конфигурираните тарифи работи, но
 * webhook-ът не може да върже платената цена към план и пада на резервния клон
 * (`routes/stripe.js`), който дава „premium“. Клиент плаща White-label и
 * получава Premium. Нищо не гърми, парите влизат, правата са грешни.
 *
 * Затова стартът изброява липсите на глас, вместо да ги преглътне.
 */
export function missingStripePrices() {
  const gaps = [];
  for (const plan of ["premium", "whitelabel"]) {
    for (const interval of ["month", "year"]) {
      if (!stripePriceId(plan, interval)) {
        gaps.push(`STRIPE_PRICE_${plan.toUpperCase()}_${interval.toUpperCase()}`);
      }
    }
  }
  return gaps;
}

/** Resolve { plan, interval } for a Stripe price id, or null if unknown. */
export function planFromStripePrice(priceId) {
  if (!priceId) return null;
  return stripePriceMap().get(priceId) || null;
}

/** Look up the configured Stripe price id for a (plan, interval) pair.
 *  При списък (ценова промяна) checkout-ът ползва ПЪРВИЯ — текущата цена. */
export function stripePriceId(plan, interval) {
  const key = `STRIPE_PRICE_${plan.toUpperCase()}_${interval === "year" ? "YEAR" : "MONTH"}`;
  const raw = process.env[key] || "";
  return raw.split(",").map((s) => s.trim()).filter(Boolean)[0] || null;
}

function discordSkuMap() {
  const e = process.env;
  const m = new Map();
  const add = (id, plan) => { if (id) m.set(id, plan); };
  add(e.DISCORD_SKU_PREMIUM,    "premium");
  add(e.DISCORD_SKU_WHITELABEL, "whitelabel");
  return m;
}

/** Resolve a plan for a Discord SKU id, or null if unknown. */
export function planFromDiscordSku(skuId) {
  if (!skuId) return null;
  return discordSkuMap().get(String(skuId)) || null;
}

// ═══════════════════════════════════════════════════════════════════════════
// TIER RESOLUTION
// ═══════════════════════════════════════════════════════════════════════════

function higherPlan(a, b) {
  return planConfig(a).rank >= planConfig(b).rank ? a : b;
}

/**
 * Активен ли е безплатният грант на сървъра (3.18.0, В)?
 * Активен ⇔ `grantPlan` не е NULL И `grantUntil > now`. Без крайна дата грант
 * няма — безсрочен подарък не съществува. Метлата (jobs/dunning.js) зачиства
 * `grantPlan` след изтичане, но четецът не разчита на нея: денят след
 * `grantUntil` вече е „неактивен“ и без метла.
 */
export function grantActive(server, now = new Date()) {
  if (!server?.grantPlan || !server.grantUntil) return false;
  return new Date(server.grantUntil).getTime() > now.getTime();
}

/**
 * Resolve a server's effective tier, combining its own subscription, a still-
 * running legacy trial (which grants the Premium tier — never white-label), and
 * an active free grant (`grantPlan`/`grantUntil`, 3.18.0).
 *
 * SUNSET (v3.3, 12.09.2026): нов пробен период не се стартира по никой път —
 * `trialEndsAt` се зачита само на ЧЕТЕНЕ, докато заварените изтекат сами (≤14
 * дни след деплой). Клиент с текущ trial не се сваля насила; след това
 * колоните се дропват с отделна миграция и този клон изчезва.
 *
 * Returns { plan, planRank, planLabel, isPremium, hasWhiteLabel, isTrial,
 *           trialDaysLeft, limits, maxServers }.
 * `isPremium`/`isTrial`/`trialDaysLeft`/`limits` are kept for backward-compat.
 */
export async function getServerTier(serverId) {
  const server = await prisma.server.findUnique({
    where: { id: serverId },
    select: {
      isPremium: true, plan: true, trialEndsAt: true,
      accessUntil: true, gracePlan: true, planSource: true, stripeStatus: true,
      grantPlan: true, grantUntil: true,
    },
  });

  const now = new Date();
  const isTrial = !!(server?.trialEndsAt && server.trialEndsAt > now);
  const trialDaysLeft = isTrial
    ? Math.ceil((server.trialEndsAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000))
    : 0;

  // Собственият платен план. Колоната `plan` е ЕДИНСТВЕНИЯТ авторитет тук —
  // сурово `isPremium` НЕ се превежда в тарифа на това място (виж по-долу).
  let paidPlan = server?.plan && server.plan !== "free" ? server.plan : "free";

  // v40 — ОТМЕНЕН, но платен до края на периода. Клиентът е платил текущия
  // период и го ползва докрай; `plan` вече е паднал на "free", затова тук
  // връщаме тарифата, за която е платено (`gracePlan`). При refund/chargeback
  // и двете колони се зануляват, значи този клон не се задейства — точно
  // каквото искаме: върнати пари → отнет достъп веднага.
  //
  // `higherPlan`, а не присвояване: gracePlan никога не бива да СВАЛЯ жив план
  // (напр. клиент отмени, после веднага купи по-висок — accessUntil още стои).
  const graceActive = !!(server?.accessUntil && server.accessUntil > now);
  if (graceActive) {
    paidPlan = higherPlan(paidPlan, server.gracePlan || "premium");
  }

  // В1 — безплатен грант (3.18.0). Независим от собствения абонамент: никога не
  // сваля по-висок собствен план и не се пише в `plan`/`accessUntil`/`gracePlan`.
  if (grantActive(server, now)) {
    paidPlan = higherPlan(paidPlan, server.grantPlan);
  }

  // ПОСЛЕДНА инстанция: платено е (сурово `isPremium`), но никой по-конкретен
  // източник не каза КОЯ тарифа.
  //
  // Дефектът (червен екип, 07.08.2026): този клон стоеше ПРЪВ и превеждаше
  // `isPremium` направо в „whitelabel“. Само че v40 нарочно пише точно това
  // състояние — при отмяна с гратис `stripe.js` записва `isPremium: true` +
  // `plan: "free"` (виж routes/stripe.js:839-840). Резултат: ВСЕКИ отменен
  // Premium клиент получаваше White-label — тарифа с +1 ранг, за която не е
  // плащал, и то тъкмо докато си тръгва. Същото при out-of-order webhook:
  // `syncServerPaidFlag` вдига `isPremium` по жив абонамент, преди `plan` да е
  // записан.
  //
  // „Наследени“ редове тук вече НЯМА: миграция v27 попълни
  // `plan='whitelabel'` за всеки `isPremium=true` ред
  // (`20260709000000_v27_tiers_agency_discord/migration.sql:15-16`), тоест
  // истински наследник не стига дотук с `plan='free'`. Затова падаме на
  // НАЙ-НИСКАТА платена тарифа: знаем, че е платено, не знаем за какво —
  // при съмнение даваме по-малкото, а не по-голямото.
  if (paidPlan === "free" && server?.isPremium) paidPlan = "premium";

  const trialPlan = isTrial ? "premium" : "free";
  const plan = higherPlan(paidPlan, trialPlan);
  const cfg = planConfig(plan);

  return {
    plan,
    planRank: cfg.rank,
    planLabel: cfg.label,
    isPremium: cfg.rank >= PLANS.premium.rank,
    hasWhiteLabel: cfg.whiteLabel,
    isTrial,
    trialDaysLeft,
    limits: cfg.limits,
    maxServers: cfg.maxServers,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// PRISMA WHERE FRAGMENTS — „ефективно premium“
// ═══════════════════════════════════════════════════════════════════════════
// Грантът (3.18.0) НЕ пише в `plan`, trial живее само в `trialEndsAt`, а
// суровият `isPremium` може да изостане след тих провал на синхрона. Затова
// batch заявки, които гейтват на суровия isPremium, биха изпуснали тези
// сървъри (напр. изтриване на транскрипти на сървър с жив грант).
// Всички списъчни заявки трябва да минават през тези фрагменти.

/** Server е ефективно premium: собствен план ИЛИ активен trial ИЛИ гратис ИЛИ активен грант. */
export function effectivePremiumWhere(now = new Date()) {
  return {
    OR: [
      { isPremium: true },
      { trialEndsAt: { gt: now } },
      { accessUntil: { gt: now } },   // v40 — отменен, но платен до края
      { grantPlan: { not: null }, grantUntil: { gt: now } },  // 3.18.0 — грант
    ],
  };
}

/** Отрицанието: server НЕ Е ефективно premium (за free-tier клийнъп заявки). */
export function effectiveFreeWhere(now = new Date()) {
  return {
    AND: [
      { isPremium: false },
      { OR: [{ trialEndsAt: null }, { trialEndsAt: { lte: now } }] },
      { OR: [{ accessUntil: null }, { accessUntil: { lte: now } }] },  // v40
      { OR: [{ grantPlan: null }, { grantUntil: null }, { grantUntil: { lte: now } }] },  // 3.18.0
    ],
  };
}

/**
 * Синхронизира суровата `Server.isPremium` колона спрямо ПЛАТЕНОТО състояние:
 * собствен план (≠free) ИЛИ гратис ИЛИ жив собствен абонамент ИЛИ активен грант.
 * Trial НЕ участва тук — той живее в `trialEndsAt` и се OR-ва при четене (виж
 * effectivePremiumWhere).
 *
 * Викай след ВСЕКИ преход на правата (покупка, отмяна, край на грант). Без това
 * колоната изостава, а всички четци на суровата колона (bot config, dashboard,
 * panel функции) третират платен сървър като безплатен — платената функция
 * мълчи. Идемпотентно; тихо при липсващ ред.
 */
// Статуси на Stripe, при които СОБСТВЕН абонамент е ЖИВ и плаща. Allowlist, не
// denylist — това е урокът от червения екип (07.08.2026):
//
// Старата версия пазеше isPremium, ако статусът НЕ е в списък с „прекратени“.
// Това е fail-OPEN: всеки статус, който не сме предвидили (`paused`,
// `incomplete`, празен, бъдещ Stripe статус), минаваше за „още плаща“. Щом
// нещо външно вдигне isPremium на сървър с МЪРТЪВ абонамент, той оставаше
// платен ЗАВИНАГИ, без никой да плаща. Allowlist-ът е fail-CLOSED: пазим достъп само при ПОЛОЖИТЕЛНО
// доказателство за жив абонамент.
//
// `past_due` е тук нарочно: дунинг гратис (jobs/dunning.js сваля достъпа отделно
// след 14 дни, като пише `unpaid`). Всичко друго — прекратено, непълно,
// паузирано, непознато — НЕ пази достъп през тази клауза.
export const LIVE_OWN_SUB_STATUSES = new Set(["active", "trialing", "past_due"]);

/**
 * К15.1 — има ли сървърът ЖИВ собствен Stripe абонамент: записан
 * `stripeSubscriptionId` И статус от allowlist-а по-горе. Едно определение за
 * checkout пазача (втори Checkout = двойно таксуване) и за Discord дарението
 * (К15.2/К15.3). Мъртъв абонамент (unpaid, paused, incomplete_expired, canceled,
 * refunded, disputed — маркерите в базата могат да останат) НЕ е жив.
 */
export function hasLiveStripeSubscription(server) {
  if (!server?.stripeSubscriptionId) return false;
  return LIVE_OWN_SUB_STATUSES.has(String(server.stripeStatus || "").toLowerCase());
}

// К15.3 — одитът за конфликт „жив Stripe + Discord покупка“.
export const DISCORD_GRANT_BLOCKED_STRIPE = "DISCORD_GRANT_BLOCKED_STRIPE";
// Колко дълго таблото показва конфликта след последния ред (един ред на ден →
// 26 ч покриват деня плюс закъснял reconcile, без да остава вечно).
export const STRIPE_CONFLICT_WINDOW_MS = 26 * 3600 * 1000;

function utcDayStart(now) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Записва конфликта точно веднъж на entitlement на UTC ден. Връща true само при
 * НОВ ред — тогава (и само тогава) викащият праща `alertOwner`. Повторена
 * доставка, reconcile на 6 ч и повторен Stripe webhook не плюят редове и ЛС.
 *
 * Детерминистичното `id` пази и от състезание (gateway събитие и reconcile
 * едновременно): вторият `create` удря уникалния ключ (P2002) → не е нов ред.
 * Никога не хвърля — одитът не бива да проваля entitlement-а или webhook-а.
 */
export async function recordStripeDiscordConflict({ serverId, entitlementId, via, stripeStatus }, client = prisma) {
  const now = new Date();
  const dayStart = utcDayStart(now);
  const target = String(entitlementId || serverId);
  try {
    const existing = await client.auditLog.findFirst({
      where: { action: DISCORD_GRANT_BLOCKED_STRIPE, serverId, targetId: target, createdAt: { gte: dayStart } },
      select: { id: true },
    });
    if (existing) return false;
    await client.auditLog.create({
      data: {
        id: `dgbs_${serverId}_${target}_${dayStart.toISOString().slice(0, 10)}`,
        actorTag: "SYSTEM",
        serverId,
        action: DISCORD_GRANT_BLOCKED_STRIPE,
        targetId: target,
        // Без лични данни: само id-та и статуса на абонамента.
        metadata: { entitlementId: entitlementId || null, via: via || null, stripeStatus: stripeStatus || null },
      },
    });
    return true;
  } catch (err) {
    if (err?.code === "P2002") return false;
    console.error(`[audit] ${DISCORD_GRANT_BLOCKED_STRIPE} за ${serverId} пропадна:`, err?.code || err?.name);
    return false;
  }
}

/**
 * К15.3 — последният конфликт в прозореца от 26 ч или null (за GET /api/billing).
 */
export async function recentStripeDiscordConflict(serverId, client = prisma) {
  const since = new Date(Date.now() - STRIPE_CONFLICT_WINDOW_MS);
  const row = await client.auditLog.findFirst({
    where: { action: DISCORD_GRANT_BLOCKED_STRIPE, serverId, createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, targetId: true },
  });
  return row ? { at: row.createdAt, entitlementId: row.targetId ?? null } : null;
}

export async function syncServerPaidFlag(serverId, tx = prisma) {
  const server = await tx.server.findUnique({ where: { id: serverId }, select: { ...PAID_FLAG_SELECT, archiveRetentionDays: true } });
  if (!server) return false;
  const shouldBe = paidFlagFor(server);

  const data = {};
  if (server.isPremium !== shouldBe) data.isPremium = shouldBe;
  // Ретенцията на транскрипти е premium (null = безсрочно). При СВАЛЯНЕ я връщаме
  // на базовите 30 дни ТУК, синхронно — иначе сваленият сървър пазеше транскрипти
  // безсрочно до неделния клийнъп (до 7 дни прозорец). (Кодаджията одит 07.08.2026)
  // 3.17.0 (Р3.4): операторът избира срока — Free {7,14,30}, платен и {90,180,365,безсрочно}.
  // При сваляне само платеният избор (null или над 30) става 30; 7/14/30 остават.
  if (!shouldBe && (server.archiveRetentionDays === null || server.archiveRetentionDays > 30)) data.archiveRetentionDays = 30;
  // Преходът към платено НЕ пипа срока (K2, решение на собственика 16.12.2026): от 3.17.0
  // операторът го избира, а „без срок“ е избор в таблото, не страничен ефект от плащането.
  // Заварените платени сървъри с 30 (преди 3.17.0 срокът не се избираше) оправя еднократно v63.

  if (Object.keys(data).length) {
    await tx.server.update({ where: { id: serverId }, data });
  }
  return shouldBe;
}

export const PAID_FLAG_SELECT = Object.freeze({
  isPremium: true, plan: true, planSource: true, stripeSubscriptionId: true,
  stripeStatus: true, accessUntil: true, grantPlan: true, grantUntil: true,
});

/** Какво трябва да пише в `isPremium` за този ред — едно правило за синхрона и за скрипта за поправка. */
export function paidFlagFor(server, now = new Date()) {
  const ownPaid = !!server.plan && server.plan !== "free";
  // В3 — активният грант е платено състояние (безплатно за клиента, но с правата
  // на платения план): isPremium=true и ретенцията не се реже на 30.
  const granted = grantActive(server, now);

  // v40 — ОТМЕНЕН, но платен до края на периода. Живият гратис Е платено
  // състояние: суровата колона трябва да го отразява, иначе четците на
  // isPremium (bot config, dashboard, panel функции) мълчаливо го третират като
  // безплатен, докато `getServerTier` едновременно връща платения план — двете
  // се разминават. (Червен екип R2, 07.08.2026)
  const graceActive = !!(server.accessUntil && server.accessUntil > now);

  // Собствен абонамент, ЖИВ по статуса си, но с още незаписан `plan` (out-of-
  // order webhook: subscription.updated ПРЕДИ checkout.session.completed).
  // Изисква ПОЛОЖИТЕЛНО доказателство: жив статус + реален собствен абонамент.
  const status = String(server.stripeStatus || "").toLowerCase();
  const ownSubLive = !ownPaid
    && LIVE_OWN_SUB_STATUSES.has(status)
    && (!!server.stripeSubscriptionId || !!server.planSource);

  return ownPaid || granted || graceActive || ownSubLive;
}

// ═══════════════════════════════════════════════════════════════════════════
// ENFORCEMENT HELPERS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Express middleware — blocks servers whose tier doesn't include `featureKey`.
 *   router.post("/foo", requirePremium("automation.sticky"), handler);
 * White-label endpoints use requirePremium("integrations.whiteLabel") and now
 * correctly require the White-label tier.
 */
export function requirePremium(featureKey) {
  return async function premiumGate(req, res, next) {
    const serverId = req.params.serverId;
    if (!serverId) return res.status(400).json({ error: "serverId required" });

    const tier = await getServerTier(serverId);
    if (!planHasFeature(tier.plan, featureKey)) {
      const feature = PREMIUM_FEATURES[featureKey];
      const needed = feature?.minPlan || "premium";
      return res.status(403).json({
        error: `This feature requires the ${planConfig(needed).label} plan.`,
        code: "PREMIUM_REQUIRED",
        feature: featureKey,
        featureLabel: feature?.label || featureKey,
        category: feature?.category,
        requiredPlan: needed,
        currentPlan: tier.plan,
      });
    }
    next();
  };
}

/** Strip Premium-only fields from a request body for non-premium servers. */
export function stripPremiumFields(body, premiumFields) {
  const clean = { ...body };
  const stripped = [];
  for (const field of premiumFields) {
    if (field in clean) {
      stripped.push(field);
      delete clean[field];
    }
  }
  if (stripped.length && process.env.NODE_ENV !== "production") {
    console.log(`[premium] Stripped non-premium fields: ${stripped.join(", ")}`);
  }
  return { cleaned: clean, stripped };
}

/**
 * Per-field premium guard. `fieldMap` maps a body field → feature key; a set
 * field whose feature the current tier lacks yields a 403 with details.
 * Returns null on success, or { status, body }.
 */
export async function validatePremiumFields(serverId, body, fieldMap) {
  const tier = await getServerTier(serverId);

  const violations = [];
  for (const [field, featureKey] of Object.entries(fieldMap)) {
    const set = body[field] != null && body[field] !== "" && body[field] !== false &&
      !(Array.isArray(body[field]) && body[field].length === 0);
    if (set && !planHasFeature(tier.plan, featureKey)) {
      const feat = PREMIUM_FEATURES[featureKey];
      violations.push({ field, feature: featureKey, label: feat?.label, requiredPlan: feat?.minPlan || "premium" });
    }
  }
  if (!violations.length) return null;
  return {
    status: 403,
    body: {
      error: `Upgrade required for: ${violations.map((v) => v.label || v.field).join(", ")}`,
      code: "PREMIUM_REQUIRED",
      violations,
    },
  };
}
