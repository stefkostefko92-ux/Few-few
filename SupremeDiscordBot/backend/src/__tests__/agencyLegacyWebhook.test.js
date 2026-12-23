// backend/src/__tests__/agencyLegacyWebhook.test.js
// 3.18.0 — Agency се маха (docs/AGENCY_REMOVAL_SPEC.md, раздел Д).
//
// На мястото на агенционните клонове в Stripe webhook-а остава тесен ЛЕГАСИ
// ПАЗАЧ: не дава и не отнема права, а само спира таксуването, записва в одита
// и алармира собственика. Парите никога не се връщат от кода (решение б).
//
// Тестовете са написани ПРЕДИ кода. Договорът (имена и форми) е в спецификацията:
//   • lib/legacyAgency.js → isLegacyAgencySubscription / isLegacyAgencyInvoice /
//     isLegacyAgencyCustomer
//   • одит редове AGENCY_LEGACY_PAYMENT_COVERED / _UNCOVERED / _EVENT / _REFUND /
//     _DISPUTE; аларма през lib/securityAlerts.js → alertOwner
//
// Хармонията е същата като в stripeWebhook.test.js / invoicePaidGuards.test.js:
// подписано събитие през мокнат constructEvent, мокната Prisma с $transaction,
// мокнат Stripe клиент. РАЗЛИКА: `prisma.agency` е нарочно „унищожена“ — всеки
// достъп до него (и през `tx`) хвърля и се записва (Д7), защото след махането
// моделът `Agency` го няма в Prisma клиента.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.STRIPE_SECRET_KEY = "sk_test_fake";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_fake";
process.env.FRONTEND_URL = "https://supreme.example.com";
process.env.STRIPE_PRICE_PREMIUM_MONTH = "price_pm";
process.env.STRIPE_PRICE_WHITELABEL_MONTH = "price_wm";
// Легаси агенционни цени: остават само като маркери в ценовата карта (Д6).
process.env.STRIPE_PRICE_AGENCY5_MONTH = "price_a5m";
process.env.STRIPE_PRICE_AGENCY10_YEAR = "price_a10y";

// ─── Мокове ───────────────────────────────────────────────────────────────────
const inner = createPrismaMock();
const agencyAccesses = [];
let agencyLookupsAllowed = false;
const lenientAgencyModel = { findFirst: vi.fn(), findUnique: vi.fn() };

// $transaction подава ВЪНШНИЯ прокси като `tx`, за да се хване и `tx.agency`.
const transactionMock = vi.fn(async (arg) => {
  if (typeof arg === "function") return arg(prismaMock);
  return Promise.all(arg);
});

const prismaMock = new Proxy(inner, {
  get(target, prop) {
    if (prop === "agency") {
      if (agencyLookupsAllowed) return lenientAgencyModel; // само в Д6 (чист ред за плана)
      agencyAccesses.push("agency");
      throw new Error("prisma.agency не съществува след 3.18.0 — агенционният клон още е в кода");
    }
    if (prop === "$transaction") return transactionMock;
    return target[prop];
  },
});
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const stripeInstance = {
  webhooks: { constructEvent: vi.fn() },
  customers: { create: vi.fn(), retrieve: vi.fn() },
  checkout: { sessions: { create: vi.fn() } },
  billingPortal: { sessions: { create: vi.fn() } },
  subscriptions: { retrieve: vi.fn(), cancel: vi.fn(), list: vi.fn() },
  charges: { retrieve: vi.fn() },
  paymentIntents: { retrieve: vi.fn() },
  refunds: { create: vi.fn() },
};
vi.mock("stripe", () => ({ default: vi.fn(function () { return stripeInstance; }) })); // function, не arrow: vitest ≥4 строи мока с `new`

vi.mock("../services/botNotifier.js", () => ({
  notifyBot: vi.fn(), dmUser: vi.fn(), reconcileWhitelabel: vi.fn(),
}));
// Истинските ALERT_KINDS остават; подменя се само изпращането.
vi.mock("../lib/securityAlerts.js", async (importOriginal) => ({
  ...(await importOriginal()),
  alertOwner: vi.fn(),
}));

const { dmUser } = await import("../services/botNotifier.js");
const { alertOwner } = await import("../lib/securityAlerts.js");
const stripeRouter = (await import("../routes/stripe.js")).default;

const app = express();
app.use(express.json());
app.use("/api/stripe", stripeRouter);

// ─── Фикстури ─────────────────────────────────────────────────────────────────
const DAY = 86400;
const PAID_THROUGH = new Date("2027-01-15T00:00:00.000Z"); // докъде е платено от агенцията
const unix = (date) => Math.floor(date.getTime() / 1000);

/** Агенционен абонамент — само checkout-ът на агенцията е слагал тези метаданни. */
function agencySubscription(over = {}) {
  return {
    id: "sub_ag", status: "active", customer: "cus_ag",
    metadata: { kind: "agency", agencyId: "ag_1" },
    items: { data: [{ price: { id: "price_a5m" }, current_period_end: unix(PAID_THROUGH) }] },
    ...over,
  };
}

/** Фактура на агенционен абонамент; `periodStarts` са началата на редовете (unix сек). */
function agencyInvoice(periodStarts = [unix(PAID_THROUGH) - 5 * DAY], over = {}) {
  return {
    id: "in_ag1", customer: "cus_ag", amount_paid: 1999, currency: "eur",
    parent: { subscription_details: { subscription: "sub_ag", metadata: { kind: "agency", agencyId: "ag_1" } } },
    lines: { data: periodStarts.map((start) => ({ period: { start, end: start + 30 * DAY } })) },
    ...over,
  };
}

/** Одит редът от агенционния sunset (А6): абонаментът е насрочен за край. */
const sunsetRow = {
  id: "al_1", action: "AGENCY_SUNSET_SCHEDULED", targetId: "ag_1",
  metadata: {
    agencyId: "ag_1", subscriptionId: "sub_ag", status: "active",
    paidThrough: PAID_THROUGH.toISOString(), alreadyEnding: false,
  },
};

/** Има одит ред AGENCY_SUNSET_SCHEDULED: отговаря само на заявка по това действие. */
function sunsetAuditRowExists({ grant = true } = {}) {
  const matches = (args) => JSON.stringify(args?.where ?? {}).includes("AGENCY_SUNSET_SCHEDULED");
  prismaMock.auditLog.findFirst.mockImplementation(async (args) => (matches(args) ? sunsetRow : null));
  prismaMock.auditLog.findMany.mockImplementation(async (args) => (matches(args) ? [sunsetRow] : []));
  // MO3 — обичайното състояние след sunset: миграцията е дала грант с grantRef = абонамента.
  prismaMock.server.count.mockImplementation(async ({ where } = {}) => (grant && where?.grantRef === "sub_ag" ? 1 : 0));
}

/** Минимален Stripe ListObject: чете се като `.data`, `autoPagingToArray()` или `for await`. */
function stripeList(items) {
  return {
    data: items, has_more: false,
    autoPagingToArray: async () => items,
    async *[Symbol.asyncIterator]() { for (const item of items) yield item; },
  };
}

/** Агенционен клиент без сървър, с два неотменени абонамента и един вече отменен. */
function legacyCustomerWithSubscriptions() {
  const byId = {
    sub_a1: { id: "sub_a1", status: "active" },
    sub_a2: { id: "sub_a2", status: "past_due" },
    sub_old: { id: "sub_old", status: "canceled" },
  };
  stripeInstance.customers.retrieve.mockResolvedValue({ id: "cus_ag", metadata: { agencyId: "ag_1" } });
  stripeInstance.subscriptions.list.mockResolvedValue(stripeList(Object.values(byId)));
  stripeInstance.subscriptions.retrieve.mockImplementation(async (id) => byId[id]);
  // Сървър, чийто грант е покрит от абонамента sub_a1 (grantRef).
  prismaMock.server.findMany.mockResolvedValue([{ id: "srv_g1", grantRef: "sub_a1" }]);
}

let eventSeq = 0;
function fire(type, object) {
  const event = { id: `evt_${++eventSeq}`, type, data: { object } };
  stripeInstance.webhooks.constructEvent.mockReturnValue(event);
  return request(app).post("/api/stripe/webhook").set("stripe-signature", "t=1,v1=fake").send({});
}

const auditData = () => prismaMock.auditLog.create.mock.calls.map(([arg]) => arg.data);
const auditActions = () => auditData().map((d) => d.action);
const auditOf = (action) => auditData().find((d) => d.action === action);
const canceledSubscriptionIds = () => stripeInstance.subscriptions.cancel.mock.calls.map(([id]) => id);

beforeEach(() => {
  vi.resetAllMocks();
  agencyAccesses.length = 0;
  agencyLookupsAllowed = false;
  eventSeq = 0;

  stripeInstance.webhooks.constructEvent.mockImplementation((raw) => raw);
  stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_ag", status: "active" });
  stripeInstance.subscriptions.cancel.mockResolvedValue({});
  stripeInstance.subscriptions.list.mockResolvedValue(stripeList([]));
  stripeInstance.customers.retrieve.mockResolvedValue({ id: "cus_x", metadata: {} });
  stripeInstance.charges.retrieve.mockResolvedValue({ id: "ch_1", customer: "cus_ag" });

  prismaMock.server.findFirst.mockResolvedValue(null);
  prismaMock.server.findUnique.mockResolvedValue(null);
  prismaMock.server.findMany.mockResolvedValue([]);
  prismaMock.auditLog.findFirst.mockResolvedValue(null);
  prismaMock.auditLog.findMany.mockResolvedValue([]);
  prismaMock.auditLog.create.mockResolvedValue({});
  alertOwner.mockResolvedValue(true);
  dmUser.mockResolvedValue(undefined);
});

// ═════════════════════════════════════════════════════════════════════════════
// Д1 — lib/legacyAgency.js: разпознаване
// Динамичен import вътре в теста: докато модулът липсва, пада САМО този тест
// (а не целият файл), и то със „не може да се зареди модул“.
// ═════════════════════════════════════════════════════════════════════════════
describe("Д1 · isLegacyAgencySubscription", () => {
  it("Д1: абонамент с metadata.kind = „agency“ е агенционен", async () => {
    const { isLegacyAgencySubscription } = await import("../lib/legacyAgency.js");
    expect(isLegacyAgencySubscription({ id: "sub_1", metadata: { kind: "agency" } })).toBe(true);
  });

  it("Д1: абонамент с друг kind (или със serverId) не е агенционен", async () => {
    const { isLegacyAgencySubscription } = await import("../lib/legacyAgency.js");
    expect(isLegacyAgencySubscription({ id: "sub_1", metadata: { kind: "server", serverId: "s1" } })).toBe(false);
    expect(isLegacyAgencySubscription({ id: "sub_1", metadata: { serverId: "s1" } })).toBe(false);
  });

  it("Д1: само kind решава — metadata.agencyId без kind не прави абонамента агенционен", async () => {
    const { isLegacyAgencySubscription } = await import("../lib/legacyAgency.js");
    expect(isLegacyAgencySubscription({ id: "sub_1", metadata: { agencyId: "ag_1" } })).toBe(false);
  });

  it("Д1: липсващи полета не хвърлят и дават false (null, undefined, {}, metadata null)", async () => {
    const { isLegacyAgencySubscription } = await import("../lib/legacyAgency.js");
    expect(isLegacyAgencySubscription(undefined)).toBe(false);
    expect(isLegacyAgencySubscription(null)).toBe(false);
    expect(isLegacyAgencySubscription({})).toBe(false);
    expect(isLegacyAgencySubscription({ metadata: null })).toBe(false);
    expect(isLegacyAgencySubscription({ metadata: {} })).toBe(false);
  });
});

describe("Д1 · isLegacyAgencyInvoice", () => {
  it("Д1: фактура с parent.subscription_details.metadata.kind = „agency“ е агенционна", async () => {
    const { isLegacyAgencyInvoice } = await import("../lib/legacyAgency.js");
    expect(isLegacyAgencyInvoice({
      id: "in_1", parent: { subscription_details: { metadata: { kind: "agency" } } },
    })).toBe(true);
  });

  it("Д1: фактура с друг kind или без метаданни на абонамента не е агенционна", async () => {
    const { isLegacyAgencyInvoice } = await import("../lib/legacyAgency.js");
    expect(isLegacyAgencyInvoice({
      id: "in_1", parent: { subscription_details: { metadata: { kind: "server" } } },
    })).toBe(false);
    expect(isLegacyAgencyInvoice({
      id: "in_1", parent: { subscription_details: { subscription: "sub_1" } },
    })).toBe(false);
  });

  it("Д1: старата плоска форма invoice.metadata.kind не се брои — меродавен е само parent.subscription_details", async () => {
    const { isLegacyAgencyInvoice } = await import("../lib/legacyAgency.js");
    expect(isLegacyAgencyInvoice({ id: "in_1", metadata: { kind: "agency" } })).toBe(false);
  });

  it("Д1: липсващи полета не хвърлят и дават false (null, {}, без parent, parent.subscription_details null)", async () => {
    const { isLegacyAgencyInvoice } = await import("../lib/legacyAgency.js");
    expect(isLegacyAgencyInvoice(undefined)).toBe(false);
    expect(isLegacyAgencyInvoice(null)).toBe(false);
    expect(isLegacyAgencyInvoice({})).toBe(false);
    expect(isLegacyAgencyInvoice({ parent: null })).toBe(false);
    expect(isLegacyAgencyInvoice({ parent: { subscription_details: null } })).toBe(false);
  });
});

describe("Д1 · isLegacyAgencyCustomer", () => {
  it("Д1: клиент с непразен низ в metadata.agencyId е агенционен", async () => {
    const { isLegacyAgencyCustomer } = await import("../lib/legacyAgency.js");
    expect(isLegacyAgencyCustomer({ id: "cus_1", metadata: { agencyId: "ag_1" } })).toBe(true);
  });

  it("Д1: празен низ в metadata.agencyId не прави клиента агенционен", async () => {
    const { isLegacyAgencyCustomer } = await import("../lib/legacyAgency.js");
    expect(isLegacyAgencyCustomer({ id: "cus_1", metadata: { agencyId: "" } })).toBe(false);
  });

  it("Д1: agencyId, който не е низ (число, true, обект), не прави клиента агенционен", async () => {
    const { isLegacyAgencyCustomer } = await import("../lib/legacyAgency.js");
    expect(isLegacyAgencyCustomer({ id: "cus_1", metadata: { agencyId: 42 } })).toBe(false);
    expect(isLegacyAgencyCustomer({ id: "cus_1", metadata: { agencyId: true } })).toBe(false);
    expect(isLegacyAgencyCustomer({ id: "cus_1", metadata: { agencyId: { id: "ag_1" } } })).toBe(false);
  });

  it("Д1: клиент само с kind = „agency“, без agencyId, не е агенционен", async () => {
    const { isLegacyAgencyCustomer } = await import("../lib/legacyAgency.js");
    expect(isLegacyAgencyCustomer({ id: "cus_1", metadata: { kind: "agency" } })).toBe(false);
  });

  it("Д1: липсващи полета не хвърлят и дават false (null, {}, metadata null, без agencyId)", async () => {
    const { isLegacyAgencyCustomer } = await import("../lib/legacyAgency.js");
    expect(isLegacyAgencyCustomer(undefined)).toBe(false);
    expect(isLegacyAgencyCustomer(null)).toBe(false);
    expect(isLegacyAgencyCustomer({})).toBe(false);
    expect(isLegacyAgencyCustomer({ metadata: null })).toBe(false);
    expect(isLegacyAgencyCustomer({ metadata: {} })).toBe(false);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Д2 — invoice.paid за агенционен абонамент
// ═════════════════════════════════════════════════════════════════════════════
describe("Д2 · invoice.paid за агенционен абонамент", () => {
  it("Д2: плащането минава през runOnce — маркер за събитието в транзакция и одит ред", async () => {
    sunsetAuditRowExists();
    const res = await fire("invoice.paid", agencyInvoice());

    expect(res.status).toBe(200);
    expect(transactionMock).toHaveBeenCalled();
    expect(prismaMock.processedStripeEvent.create).toHaveBeenCalledWith({
      data: { id: "evt_1", type: "invoice.paid" },
    });
    expect(auditActions()).toContain("AGENCY_LEGACY_PAYMENT_COVERED");
  });

  it("Д2: не пише нищо в servers и в payment_logs", async () => {
    sunsetAuditRowExists();
    const res = await fire("invoice.paid", agencyInvoice());

    expect(res.status).toBe(200);
    expect(auditActions()).toContain("AGENCY_LEGACY_PAYMENT_COVERED"); // клонът наистина е минал
    expect(prismaMock.server.update).not.toHaveBeenCalled();
    expect(prismaMock.server.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.paymentLog.create).not.toHaveBeenCalled();
    expect(prismaMock.paymentLog.upsert).not.toHaveBeenCalled();
  });

  it("Д2: спира абонамента веднага — stripe.subscriptions.cancel за агенционния абонамент", async () => {
    sunsetAuditRowExists();
    const res = await fire("invoice.paid", agencyInvoice());

    expect(res.status).toBe(200);
    expect(canceledSubscriptionIds()).toEqual(["sub_ag"]);
  });

  it("Д2: покрито плащане (има AGENCY_SUNSET_SCHEDULED, периодът почва преди paidThrough) → одит COVERED и НЯМА аларма", async () => {
    sunsetAuditRowExists();
    const res = await fire("invoice.paid", agencyInvoice([unix(PAID_THROUGH) - 5 * DAY]));

    expect(res.status).toBe(200);
    expect(auditActions()).toContain("AGENCY_LEGACY_PAYMENT_COVERED");
    expect(auditActions()).not.toContain("AGENCY_LEGACY_PAYMENT_UNCOVERED");
    expect(alertOwner).not.toHaveBeenCalled();
  });

  it("Д2: меродавен е най-ранният ред — един ред преди paidThrough стига за покритие, дори да не е първият", async () => {
    sunsetAuditRowExists();
    const after = unix(PAID_THROUGH) + 10 * DAY;
    const before = unix(PAID_THROUGH) - 10 * DAY;
    const res = await fire("invoice.paid", agencyInvoice([after, before]));

    expect(res.status).toBe(200);
    expect(auditActions()).toContain("AGENCY_LEGACY_PAYMENT_COVERED");
    expect(alertOwner).not.toHaveBeenCalled();
  });

  it("Д2: без AGENCY_SUNSET_SCHEDULED за абонамента → одит UNCOVERED и аларма към собственика", async () => {
    // Няма одит ред от sunset стъпката (beforeEach: findFirst → null, findMany → []).
    const res = await fire("invoice.paid", agencyInvoice());

    expect(res.status).toBe(200);
    expect(auditActions()).toContain("AGENCY_LEGACY_PAYMENT_UNCOVERED");
    expect(auditActions()).not.toContain("AGENCY_LEGACY_PAYMENT_COVERED");
    expect(alertOwner).toHaveBeenCalledTimes(1);
  });

  it("Д2: текстът на алармата казва, че refund-ът е в Stripe Dashboard", async () => {
    await fire("invoice.paid", agencyInvoice());

    expect(alertOwner).toHaveBeenCalledTimes(1);
    const description = String(alertOwner.mock.calls[0][2]);
    expect(description).toMatch(/Stripe Dashboard/i);
  });

  it("Д2: плащане за период, който почва след paidThrough, не е покрито → UNCOVERED и аларма", async () => {
    sunsetAuditRowExists();
    const res = await fire("invoice.paid", agencyInvoice([unix(PAID_THROUGH) + 3 * DAY]));

    expect(res.status).toBe(200);
    expect(auditActions()).toContain("AGENCY_LEGACY_PAYMENT_UNCOVERED");
    expect(auditActions()).not.toContain("AGENCY_LEGACY_PAYMENT_COVERED");
    expect(alertOwner).toHaveBeenCalledTimes(1);
  });

  it("Д2: период, който почва точно в paidThrough, не е покрит (строго „преди“)", async () => {
    sunsetAuditRowExists();
    const res = await fire("invoice.paid", agencyInvoice([unix(PAID_THROUGH)]));

    expect(res.status).toBe(200);
    expect(auditActions()).toContain("AGENCY_LEGACY_PAYMENT_UNCOVERED");
    expect(alertOwner).toHaveBeenCalledTimes(1);
  });

  it("Д2: непокритото плащане също спира абонамента (cancel), за да няма следващо таксуване", async () => {
    const res = await fire("invoice.paid", agencyInvoice());

    expect(res.status).toBe(200);
    expect(canceledSubscriptionIds()).toEqual(["sub_ag"]);
  });

  it("Д2: кодът никога не връща пари — stripe.refunds.create не се вика нито при покрито, нито при непокрито плащане", async () => {
    const uncovered = await fire("invoice.paid", agencyInvoice());
    sunsetAuditRowExists();
    const covered = await fire("invoice.paid", agencyInvoice());

    // Без тези два реда тестът минава празно и днес (500 → нищо не е извикано).
    expect(uncovered.status).toBe(200);
    expect(covered.status).toBe(200);
    expect(auditActions()).toEqual(expect.arrayContaining([
      "AGENCY_LEGACY_PAYMENT_UNCOVERED", "AGENCY_LEGACY_PAYMENT_COVERED",
    ]));
    expect(stripeInstance.refunds.create).not.toHaveBeenCalled();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Д3 — останалите агенционни събития: само одит
// ═════════════════════════════════════════════════════════════════════════════
describe("Д3 · customer.subscription.* и invoice.payment_* за агенционен абонамент", () => {
  it("Д3: customer.subscription.updated → само одит AGENCY_LEGACY_EVENT с type, subscriptionId и status", async () => {
    const res = await fire("customer.subscription.updated", agencySubscription({ status: "past_due" }));

    expect(res.status).toBe(200);
    expect(auditOf("AGENCY_LEGACY_EVENT")?.metadata).toEqual(expect.objectContaining({
      type: "customer.subscription.updated", subscriptionId: "sub_ag", status: "past_due",
    }));
  });

  it("Д3: customer.subscription.deleted → само одит AGENCY_LEGACY_EVENT с type, subscriptionId и status", async () => {
    const res = await fire("customer.subscription.deleted", agencySubscription({ status: "canceled" }));

    expect(res.status).toBe(200);
    expect(auditOf("AGENCY_LEGACY_EVENT")?.metadata).toEqual(expect.objectContaining({
      type: "customer.subscription.deleted", subscriptionId: "sub_ag", status: "canceled",
    }));
  });

  it("Д3: invoice.payment_failed → одит AGENCY_LEGACY_EVENT с type и subscriptionId", async () => {
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_ag", status: "past_due" });
    const res = await fire("invoice.payment_failed", agencyInvoice());

    expect(res.status).toBe(200);
    expect(auditOf("AGENCY_LEGACY_EVENT")?.metadata).toEqual(expect.objectContaining({
      type: "invoice.payment_failed", subscriptionId: "sub_ag",
    }));
  });

  it("Д3: invoice.payment_action_required → одит AGENCY_LEGACY_EVENT с type и subscriptionId", async () => {
    const res = await fire("invoice.payment_action_required", agencyInvoice());

    expect(res.status).toBe(200);
    expect(auditOf("AGENCY_LEGACY_EVENT")?.metadata).toEqual(expect.objectContaining({
      type: "invoice.payment_action_required", subscriptionId: "sub_ag",
    }));
  });

  it("Д3: invoice.payment_failed не праща ЛС на клиента и не пише в сървър или платежен лог", async () => {
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_ag", status: "past_due" });
    // Дори ако някой сървър е вързан за този клиент, агенционният абонамент не е негов.
    prismaMock.server.findFirst.mockResolvedValue({
      id: "s_x", ownerId: "u_1", name: "Тест", stripeCustomerId: "cus_ag", pastDueSince: null,
    });
    const res = await fire("invoice.payment_failed", agencyInvoice());

    expect(res.status).toBe(200);
    expect(auditActions()).toContain("AGENCY_LEGACY_EVENT"); // клонът наистина е минал
    expect(dmUser).not.toHaveBeenCalled();
    expect(prismaMock.server.update).not.toHaveBeenCalled();
    expect(prismaMock.paymentLog.upsert).not.toHaveBeenCalled();
    expect(prismaMock.paymentLog.create).not.toHaveBeenCalled();
  });

  it("Д3: invoice.payment_action_required не праща ЛС на клиента", async () => {
    prismaMock.server.findFirst.mockResolvedValue({
      id: "s_x", ownerId: "u_1", name: "Тест", stripeCustomerId: "cus_ag",
    });
    const res = await fire("invoice.payment_action_required", agencyInvoice());

    expect(res.status).toBe(200);
    expect(auditActions()).toContain("AGENCY_LEGACY_EVENT");
    expect(dmUser).not.toHaveBeenCalled();
  });

  it("Д3: customer.subscription.updated не пише в сървър (нито права, нито план)", async () => {
    prismaMock.server.findFirst.mockResolvedValue({
      id: "s_x", stripeSubscriptionId: "sub_ag", plan: "free", isPremium: false,
    });
    const res = await fire("customer.subscription.updated", agencySubscription());

    expect(res.status).toBe(200);
    expect(auditActions()).toContain("AGENCY_LEGACY_EVENT");
    expect(prismaMock.server.update).not.toHaveBeenCalled();
    expect(prismaMock.server.updateMany).not.toHaveBeenCalled();
  });

  it("Д3: customer.subscription.deleted не пише в сървър (няма гратис, няма отнемане)", async () => {
    prismaMock.server.findFirst.mockResolvedValue({
      id: "s_x", stripeSubscriptionId: "sub_ag", plan: "premium", isPremium: true, stripeStatus: "active",
    });
    const res = await fire("customer.subscription.deleted", agencySubscription({ status: "canceled" }));

    expect(res.status).toBe(200);
    expect(auditActions()).toContain("AGENCY_LEGACY_EVENT");
    expect(prismaMock.server.update).not.toHaveBeenCalled();
    expect(prismaMock.server.updateMany).not.toHaveBeenCalled();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Д4 — checkout.session.completed с kind = agency
// ═════════════════════════════════════════════════════════════════════════════
describe("Д4 · checkout.session.completed с metadata.kind = „agency“", () => {
  const agencySession = (metadata = { kind: "agency", agencyId: "ag_1", plan: "agency5", interval: "month" }) => ({
    id: "cs_1", mode: "subscription", payment_status: "paid", customer: "cus_ag",
    subscription: "sub_ag", amount_total: 1999, currency: "eur", metadata,
  });

  it("Д4: записва одит ред и алармира собственика", async () => {
    const res = await fire("checkout.session.completed", agencySession());

    expect(res.status).toBe(200);
    expect(prismaMock.auditLog.create).toHaveBeenCalledTimes(1);
    expect(alertOwner).toHaveBeenCalledTimes(1);
  });

  it("Д4: не дава права — няма запис в сървър и в платежен лог", async () => {
    const res = await fire("checkout.session.completed", agencySession());

    expect(res.status).toBe(200);
    expect(alertOwner).toHaveBeenCalledTimes(1); // клонът наистина е минал
    expect(prismaMock.server.update).not.toHaveBeenCalled();
    expect(prismaMock.server.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.paymentLog.create).not.toHaveBeenCalled();
    expect(prismaMock.paymentLog.upsert).not.toHaveBeenCalled();
  });

  it("Д4: алармира и когато липсва agencyId — решава само kind = „agency“", async () => {
    const res = await fire("checkout.session.completed", agencySession({ kind: "agency" }));

    expect(res.status).toBe(200);
    expect(prismaMock.auditLog.create).toHaveBeenCalledTimes(1);
    expect(alertOwner).toHaveBeenCalledTimes(1);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Д5 — refund / dispute по агенционен клиент (никой сървър няма клиента)
// ═════════════════════════════════════════════════════════════════════════════
describe("Д5 · charge.refunded (пълен) по агенционен клиент", () => {
  const fullRefund = () => ({ id: "ch_1", customer: "cus_ag", amount: 1999, amount_refunded: 1999 });

  it("Д5: отменя всеки неотменен абонамент на клиента", async () => {
    legacyCustomerWithSubscriptions();
    const res = await fire("charge.refunded", fullRefund());

    expect(res.status).toBe(200);
    expect(canceledSubscriptionIds()).toEqual(expect.arrayContaining(["sub_a1", "sub_a2"]));
  });

  it("Д5: вече отменен абонамент не се отменя повторно", async () => {
    legacyCustomerWithSubscriptions();
    const res = await fire("charge.refunded", fullRefund());

    expect(res.status).toBe(200);
    expect(canceledSubscriptionIds()).toContain("sub_a1"); // клонът наистина е минал
    expect(canceledSubscriptionIds()).not.toContain("sub_old");
  });

  it("Д5: одит AGENCY_LEGACY_REFUND с customerId и subscriptionIds", async () => {
    legacyCustomerWithSubscriptions();
    const res = await fire("charge.refunded", fullRefund());

    expect(res.status).toBe(200);
    expect(auditOf("AGENCY_LEGACY_REFUND")?.metadata).toEqual(expect.objectContaining({
      customerId: "cus_ag",
      subscriptionIds: expect.arrayContaining(["sub_a1", "sub_a2"]),
    }));
  });

  it("Д5: serversWithGrant в одита изброява сървърите с grantRef от абонамента на клиента", async () => {
    legacyCustomerWithSubscriptions();
    const res = await fire("charge.refunded", fullRefund());

    expect(res.status).toBe(200);
    const served = auditOf("AGENCY_LEGACY_REFUND")?.metadata?.serversWithGrant;
    expect(Array.isArray(served)).toBe(true);
    expect(JSON.stringify(served)).toContain("srv_g1");
  });

  it("Д5: алармира собственика", async () => {
    legacyCustomerWithSubscriptions();
    const res = await fire("charge.refunded", fullRefund());

    expect(res.status).toBe(200);
    expect(alertOwner).toHaveBeenCalledTimes(1);
  });

  it("Д5: грантовете не се пипат автоматично — няма запис в servers", async () => {
    legacyCustomerWithSubscriptions();
    const res = await fire("charge.refunded", fullRefund());

    expect(res.status).toBe(200);
    expect(auditActions()).toContain("AGENCY_LEGACY_REFUND"); // клонът наистина е минал
    expect(prismaMock.server.update).not.toHaveBeenCalled();
    expect(prismaMock.server.updateMany).not.toHaveBeenCalled();
  });

  it("Д5: кодът никога не връща пари — stripe.refunds.create не се вика", async () => {
    legacyCustomerWithSubscriptions();
    const res = await fire("charge.refunded", fullRefund());

    expect(res.status).toBe(200);
    expect(canceledSubscriptionIds()).toContain("sub_a1"); // клонът наистина е минал
    expect(stripeInstance.refunds.create).not.toHaveBeenCalled();
  });

  it("Д5: клиент без agencyId в metadata не е агенционен — нито отмяна, нито одит, нито аларма", async () => {
    stripeInstance.customers.retrieve.mockResolvedValue({ id: "cus_ag", metadata: {} });
    const res = await fire("charge.refunded", fullRefund());

    expect(res.status).toBe(200);
    expect(stripeInstance.subscriptions.cancel).not.toHaveBeenCalled();
    expect(auditActions()).not.toContain("AGENCY_LEGACY_REFUND");
    expect(alertOwner).not.toHaveBeenCalled();
  });

  it("Д5: когато сървър има този клиент, важи обичайният път — сървърът се отнема и няма агенционен одит", async () => {
    prismaMock.server.findFirst.mockResolvedValue({
      id: "s1", stripeCustomerId: "cus_ag", stripeSubscriptionId: "sub_s1", plan: "premium",
    });
    const res = await fire("charge.refunded", fullRefund());

    expect(res.status).toBe(200);
    expect(prismaMock.server.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "s1" },
      data: expect.objectContaining({ isPremium: false, plan: "free", stripeStatus: "refunded" }),
    }));
    expect(auditActions()).not.toContain("AGENCY_LEGACY_REFUND");
    expect(alertOwner).not.toHaveBeenCalled();
  });

  it("Д5: частично връщане на агенционен клиент не отменя абонаментите (само пълният refund)", async () => {
    legacyCustomerWithSubscriptions();
    const res = await fire("charge.refunded", { id: "ch_1", customer: "cus_ag", amount: 1999, amount_refunded: 500 });

    expect(res.status).toBe(200);
    expect(stripeInstance.subscriptions.cancel).not.toHaveBeenCalled();
    expect(auditActions()).not.toContain("AGENCY_LEGACY_REFUND");
  });
});

describe("Д5 · charge.dispute.created по агенционен клиент", () => {
  // Спорът няма поле `customer` — клиентът идва от плащането (charges.retrieve).
  const dispute = () => ({ id: "dp_1", charge: "ch_1", payment_intent: null });

  it("Д5: отменя всеки неотменен абонамент на клиента", async () => {
    legacyCustomerWithSubscriptions();
    const res = await fire("charge.dispute.created", dispute());

    expect(res.status).toBe(200);
    expect(canceledSubscriptionIds()).toEqual(expect.arrayContaining(["sub_a1", "sub_a2"]));
    expect(canceledSubscriptionIds()).not.toContain("sub_old");
  });

  it("Д5: одит AGENCY_LEGACY_DISPUTE с customerId, subscriptionIds и serversWithGrant", async () => {
    legacyCustomerWithSubscriptions();
    const res = await fire("charge.dispute.created", dispute());

    expect(res.status).toBe(200);
    const metadata = auditOf("AGENCY_LEGACY_DISPUTE")?.metadata;
    expect(metadata).toEqual(expect.objectContaining({
      customerId: "cus_ag",
      subscriptionIds: expect.arrayContaining(["sub_a1", "sub_a2"]),
    }));
    expect(JSON.stringify(metadata?.serversWithGrant)).toContain("srv_g1");
  });

  it("Д5: алармира собственика, не пипа грантовете и не връща пари", async () => {
    legacyCustomerWithSubscriptions();
    const res = await fire("charge.dispute.created", dispute());

    expect(res.status).toBe(200);
    expect(auditActions()).toContain("AGENCY_LEGACY_DISPUTE"); // клонът наистина е минал
    expect(alertOwner).toHaveBeenCalledTimes(1);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
    expect(prismaMock.server.updateMany).not.toHaveBeenCalled();
    expect(stripeInstance.refunds.create).not.toHaveBeenCalled();
  });

  it("Д5: клиент без agencyId в metadata не е агенционен — нито отмяна, нито одит, нито аларма", async () => {
    stripeInstance.customers.retrieve.mockResolvedValue({ id: "cus_ag", metadata: {} });
    const res = await fire("charge.dispute.created", dispute());

    expect(res.status).toBe(200);
    expect(stripeInstance.subscriptions.cancel).not.toHaveBeenCalled();
    expect(auditActions()).not.toContain("AGENCY_LEGACY_DISPUTE");
    expect(alertOwner).not.toHaveBeenCalled();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Д6 — сървърен абонамент с легаси агенционна цена → whitelabel
// Тук `prisma.agency` се разрешава (връща null), за да е чиста причината на
// червеното: планът, а не липсващият модел. Достъпът до модела е тема на Д7.
// ═════════════════════════════════════════════════════════════════════════════
describe("Д6 · сървърен абонамент с цена STRIPE_PRICE_AGENCY* → whitelabel", () => {
  const premiumServer = () => ({
    id: "s1", stripeCustomerId: "cus_s", stripeSubscriptionId: "sub_s", plan: "premium",
    isPremium: true, premiumSince: new Date("2026-01-01"), pastDueSince: null, stripeStatus: "active",
  });
  /** Сървърен абонамент (без kind и без agencyId), сменен през портала на агенционна цена. */
  const serverSubscription = (priceId) => ({
    id: "sub_s", status: "active", customer: "cus_s", metadata: { serverId: "s1" },
    items: { data: [{ price: { id: priceId }, current_period_end: unix(PAID_THROUGH) }] },
  });
  /** Фактурата на същия абонамент: без агенционни метаданни. */
  const serverInvoice = () => ({
    id: "in_s1", customer: "cus_s", amount_paid: 999, currency: "eur",
    parent: { subscription_details: { subscription: "sub_s" } },
    lines: { data: [{ pricing: { price_details: { price: "price_pm" } }, amount: 999 }] },
  });
  const lastServerUpdate = () => prismaMock.server.update.mock.calls.at(-1)?.[0]?.data;

  beforeEach(() => {
    agencyLookupsAllowed = true;
    prismaMock.server.findFirst.mockResolvedValue(premiumServer());
  });

  it("Д6: subscription.updated с цена AGENCY5 записва план whitelabel", async () => {
    const res = await fire("customer.subscription.updated", serverSubscription("price_a5m"));

    expect(res.status).toBe(200);
    expect(prismaMock.server.update).toHaveBeenCalled();
    expect(lastServerUpdate().plan).toBe("whitelabel");
  });

  it("Д6: subscription.updated с цена AGENCY10 (годишна) записва план whitelabel", async () => {
    const res = await fire("customer.subscription.updated", serverSubscription("price_a10y"));

    expect(res.status).toBe(200);
    expect(prismaMock.server.update).toHaveBeenCalled();
    expect(lastServerUpdate().plan).toBe("whitelabel");
  });

  it("Д6: invoice.paid с цена AGENCY5 на сървър с plan=free дава whitelabel, не резервния premium", async () => {
    prismaMock.server.findFirst.mockResolvedValue({ ...premiumServer(), plan: "free", isPremium: false });
    stripeInstance.subscriptions.retrieve.mockResolvedValue(serverSubscription("price_a5m"));
    const res = await fire("invoice.paid", serverInvoice());

    expect(res.status).toBe(200);
    expect(prismaMock.server.update).toHaveBeenCalled();
    expect(lastServerUpdate().plan).toBe("whitelabel");
  });

  it("Д6: invoice.paid с цена AGENCY5 на premium сървър (смяна през портала) дава whitelabel", async () => {
    stripeInstance.subscriptions.retrieve.mockResolvedValue(serverSubscription("price_a5m"));
    const res = await fire("invoice.paid", serverInvoice());

    expect(res.status).toBe(200);
    expect(prismaMock.server.update).toHaveBeenCalled();
    expect(lastServerUpdate().plan).toBe("whitelabel");
    expect(lastServerUpdate().isPremium).toBe(true);
  });

  it("Д6: нито една от записаните стойности за план не е agency5 или agency10", async () => {
    await fire("customer.subscription.updated", serverSubscription("price_a5m"));
    await fire("customer.subscription.updated", serverSubscription("price_a10y"));

    const plans = prismaMock.server.update.mock.calls.map(([arg]) => arg.data.plan);
    expect(plans.length).toBeGreaterThan(0);
    for (const plan of plans) expect(plan).not.toMatch(/^agency/);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Д7 — нито един агенционен клон не докосва prisma.agency
// (прокси-то по-горе хвърля и записва всеки достъп, включително през `tx`)
// ═════════════════════════════════════════════════════════════════════════════
describe("Д7 · няма достъп до prisma.agency", () => {
  it("Д7: invoice.paid за агенционен абонамент не чете и не пише prisma.agency", async () => {
    const res = await fire("invoice.paid", agencyInvoice());

    expect(agencyAccesses).toEqual([]);
    expect(res.status).toBe(200);
  });

  it("Д7: customer.subscription.updated за агенционен абонамент не докосва prisma.agency", async () => {
    const res = await fire("customer.subscription.updated", agencySubscription());

    expect(agencyAccesses).toEqual([]);
    expect(res.status).toBe(200);
  });

  it("Д7: customer.subscription.deleted за агенционен абонамент не докосва prisma.agency", async () => {
    const res = await fire("customer.subscription.deleted", agencySubscription({ status: "canceled" }));

    expect(agencyAccesses).toEqual([]);
    expect(res.status).toBe(200);
  });

  it("Д7: invoice.payment_failed за агенционен абонамент не докосва prisma.agency", async () => {
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_ag", status: "past_due" });
    const res = await fire("invoice.payment_failed", agencyInvoice());

    expect(agencyAccesses).toEqual([]);
    expect(res.status).toBe(200);
  });

  it("Д7: checkout.session.completed с kind = agency не докосва prisma.agency", async () => {
    const res = await fire("checkout.session.completed", {
      id: "cs_1", payment_status: "paid", subscription: "sub_ag",
      metadata: { kind: "agency", agencyId: "ag_1", plan: "agency5", interval: "month" },
    });

    expect(agencyAccesses).toEqual([]);
    expect(res.status).toBe(200);
  });

  it("Д7: charge.refunded по агенционен клиент не докосва prisma.agency", async () => {
    legacyCustomerWithSubscriptions();
    const res = await fire("charge.refunded", { id: "ch_1", customer: "cus_ag", amount: 1999, amount_refunded: 1999 });

    expect(agencyAccesses).toEqual([]);
    expect(res.status).toBe(200);
  });

  it("Д7: charge.dispute.created по агенционен клиент не докосва prisma.agency", async () => {
    legacyCustomerWithSubscriptions();
    const res = await fire("charge.dispute.created", { id: "dp_1", charge: "ch_1", payment_intent: null });

    expect(agencyAccesses).toEqual([]);
    expect(res.status).toBe(200);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// MO3 — плащане по просрочена агенционна фактура без грант НЕ е покрито
// ═════════════════════════════════════════════════════════════════════════════
// За past_due/unpaid sunset пише платено-до = „сега“, затова периодът на старата
// просрочена фактура почва преди него. Но агенция, свалена от стария дунинг,
// няма грант (v65 иска active или бъдещ accessUntil) — парите се вземат без
// права. Покрито е само ако има сървър с grantRef = абонамента.
describe("MO3 · покрито плащане иска и грант", () => {
  it("MO3: sunset ред има, периодът почва преди платено-до, но няма сървър с grantRef → UNCOVERED и аларма", async () => {
    sunsetAuditRowExists({ grant: false });
    const res = await fire("invoice.paid", agencyInvoice([unix(PAID_THROUGH) - 5 * DAY]));

    expect(res.status).toBe(200);
    expect(prismaMock.server.count).toHaveBeenCalledWith({ where: { grantRef: "sub_ag" } });
    expect(auditActions()).toContain("AGENCY_LEGACY_PAYMENT_UNCOVERED");
    expect(auditActions()).not.toContain("AGENCY_LEGACY_PAYMENT_COVERED");
    expect(alertOwner).toHaveBeenCalledTimes(1);
    expect(canceledSubscriptionIds()).toEqual(["sub_ag"]);
  });

  it("MO3: същото, но с грант → COVERED и без аларма (контрола)", async () => {
    sunsetAuditRowExists({ grant: true });
    const res = await fire("invoice.paid", agencyInvoice([unix(PAID_THROUGH) - 5 * DAY]));

    expect(res.status).toBe(200);
    expect(auditActions()).toContain("AGENCY_LEGACY_PAYMENT_COVERED");
    expect(alertOwner).not.toHaveBeenCalled();
  });
});

