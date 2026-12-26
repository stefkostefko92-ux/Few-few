// 3.19.0 (Д13, docs/AUDIT_319_SPEC.md) — краят на платения достъп през Stripe.
//
// Прозорецът за износ (30 дни, чл. 16(4) Дир. 2019/770) се мери от `paidAccessEndedAt`. Само Discord пътят
// го записваше: клиент на Stripe, спрян за неплащане или след върната сума, губеше износа веднага, а
// нощната метла можеше да изтрие архивите му същата нощ.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.STRIPE_SECRET_KEY = "sk_test_fake";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_fake";
process.env.FRONTEND_URL = "https://supreme.example.com";
process.env.STRIPE_PRICE_PREMIUM_MONTH = "price_pm";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
const stripeInstance = {
  webhooks: { constructEvent: vi.fn() },
  subscriptions: { retrieve: vi.fn(), cancel: vi.fn() },
  charges: { retrieve: vi.fn() },
  paymentIntents: { retrieve: vi.fn() },
};
vi.mock("stripe", () => ({ default: vi.fn(function () { return stripeInstance; }) }));
vi.mock("../services/botNotifier.js", () => ({ notifyBot: vi.fn(), dmUser: vi.fn(async () => true), reconcileWhitelabel: vi.fn() }));

const stripeRouter = (await import("../routes/stripe.js")).default;
const { dmUser } = await import("../services/botNotifier.js");
const { paidAccessEnd, inExportWindow } = await import("../lib/premium.js");
const app = express().use(express.json()).use("/api/stripe", stripeRouter);

const DAY = 86400_000;
const sec = (d) => Math.floor(d.getTime() / 1000);
const HOUR_AGO = new Date(Math.floor((Date.now() - 3600_000) / 1000) * 1000);
let n = 0;
async function fire(type, object, created = HOUR_AGO) {
  const event = { id: `evt_319_${++n}`, type, created: sec(created), data: { object } };
  stripeInstance.webhooks.constructEvent.mockReturnValue(event);
  const res = await request(app).post("/api/stripe/webhook").set("stripe-signature", "t=1,v1=x").send({});
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return prismaMock.server.update.mock.calls.at(-1)?.[0]?.data;
}
const srv = (o = {}) => ({
  id: "s1", isPremium: true, plan: "premium", planSource: "stripe", stripeStatus: "active", stripeSubscriptionId: "sub_1",
  stripeCustomerId: "cus_1", pastDueSince: null, paidAccessEndedAt: null, ...o,
});
const sub = (o = {}) => ({ id: "sub_1", metadata: { serverId: "s1" }, status: "active", items: { data: [{ price: { id: "price_pm" } }] }, ...o });
const has = (server) => { prismaMock.server.findFirst.mockResolvedValue(server); prismaMock.server.findUnique.mockResolvedValue(server); };

beforeEach(() => {
  vi.clearAllMocks();
  dmUser.mockResolvedValue(true);
  prismaMock.$transaction.mockImplementation(async (fn) => (typeof fn === "function" ? fn(prismaMock) : Promise.all(fn)));
  prismaMock.processedStripeEvent.findUnique.mockResolvedValue(null);
  stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_1", status: "active" });
});

describe("paidAccessEnd — истинският край, никога в бъдещето и никога назад", () => {
  const now = new Date("2027-01-10T00:00:00Z");
  const at = (d) => new Date(now.getTime() + d * DAY);
  it("връща края, а не момента на обработка", () => expect(paidAccessEnd({}, at(-3), now)).toEqual(at(-3)));
  it("бъдещ край → сега", () => expect(paidAccessEnd({}, at(20), now)).toEqual(now));
  it("по-късна записана дата се пази", () => expect(paidAccessEnd({ paidAccessEndedAt: at(-1) }, at(-9), now)).toEqual(at(-1)));
  it("без дата → сега", () => expect(paidAccessEnd({}, null, now)).toEqual(now));
});

describe("Д13.1 — всеки край на платен достъп през Stripe отваря прозореца за износ", () => {
  it("опитите за плащане свършиха (unpaid) → краят е моментът на събитието", async () => {
    has(srv());
    const data = await fire("customer.subscription.updated", sub({ status: "unpaid" }));
    expect(data).toMatchObject({ isPremium: false, plan: "free", paidAccessEndedAt: HOUR_AGO });
    expect(inExportWindow(data)).toBe(true);
  });
  it("изтрит абонамент без платен остатък → `ended_at` на Stripe", async () => {
    has(srv({ stripeStatus: "past_due" }));
    const ended = new Date(HOUR_AGO.getTime() - 2 * DAY);
    expect(await fire("customer.subscription.deleted", sub({ status: "canceled", ended_at: sec(ended) })))
      .toMatchObject({ isPremium: false, accessUntil: null, paidAccessEndedAt: ended });
  });
  it("отмяна с платен остатък → котвата е accessUntil, нищо не се дублира", async () => {
    has(srv());
    const end = new Date(HOUR_AGO.getTime() + 10 * DAY);
    const data = await fire("customer.subscription.deleted", sub({ status: "canceled", items: { data: [{ current_period_end: sec(end), price: { id: "price_pm" } }] } }));
    expect(data.accessUntil).toEqual(end);
    expect(data).not.toHaveProperty("paidAccessEndedAt");
  });
  it("вече спрян сървър: по-късното „deleted“ не отваря прозореца наново", async () => {
    has(srv({ isPremium: false, plan: "free", stripeStatus: "unpaid", paidAccessEndedAt: new Date(HOUR_AGO.getTime() - 60 * DAY) }));
    expect(await fire("customer.subscription.deleted", sub({ status: "canceled" }))).not.toHaveProperty("paidAccessEndedAt");
  });
  it("никога неплатен (incomplete_expired) → няма прозорец", async () => {
    has(srv({ isPremium: false, plan: "free", stripeStatus: "incomplete" }));
    expect(await fire("customer.subscription.updated", sub({ status: "incomplete_expired" }))).not.toHaveProperty("paidAccessEndedAt");
  });
  it("пълно връщане на сумата", async () => {
    has(srv());
    const data = await fire("charge.refunded", { id: "ch_1", customer: "cus_1", amount: 1000, amount_refunded: 1000, refunded: true });
    expect(data).toMatchObject({ stripeStatus: "refunded", accessUntil: null, paidAccessEndedAt: HOUR_AGO });
  });
  it("оспорено плащане", async () => {
    has(srv());
    stripeInstance.charges.retrieve.mockResolvedValue({ id: "ch_1", customer: "cus_1", refunded: false });
    const data = await fire("charge.dispute.created", { id: "dp_1", charge: "ch_1", amount: 1000 });
    expect(data).toMatchObject({ stripeStatus: "disputed", accessUntil: null, paidAccessEndedAt: HOUR_AGO });
  });
});

describe("Д13.2 — закъсняло „updated“ не възкресява мъртъв абонамент", () => {
  it.each([["active"], ["past_due"]])("„%s“ след отмяна → нито план, нито абонамент", async (status) => {
    has(srv({ isPremium: false, plan: "free", planSource: null, stripeStatus: "canceled", stripeSubscriptionId: null }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_1", status: "canceled" });
    await fire("customer.subscription.updated", sub({ status }));
    for (const [{ data }] of prismaMock.server.update.mock.calls) {
      expect(data).not.toHaveProperty("isPremium", true);
      expect(data).not.toHaveProperty("plan", "premium");
      expect(data).not.toHaveProperty("stripeSubscriptionId", "sub_1");
      expect(data.stripeStatus ?? "canceled").toBe("canceled");
    }
  });
  it("„active“ след unpaid, а Stripe потвърждава active (клиентът плати) → достъпът се връща", async () => {
    has(srv({ isPremium: false, plan: "free", stripeStatus: "unpaid" }));
    expect(await fire("customer.subscription.updated", sub())).toMatchObject({ isPremium: true, plan: "premium", stripeStatus: "active" });
    expect(stripeInstance.subscriptions.retrieve).toHaveBeenCalledWith("sub_1");
  });
  it("обикновено събитие по жив собствен абонамент не пита Stripe", async () => {
    has(srv());
    await fire("customer.subscription.updated", sub());
    expect(stripeInstance.subscriptions.retrieve).not.toHaveBeenCalled();
  });
  it("чужд, стар абонамент не сваля сървър с друг ЖИВ абонамент", async () => {
    prismaMock.server.findFirst.mockResolvedValue(null);
    prismaMock.server.findUnique.mockResolvedValue(srv({ stripeSubscriptionId: "sub_new" }));
    await fire("customer.subscription.updated", sub({ id: "sub_old", status: "canceled" }));
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });
});

describe("Д18.10 — краят на достъпа и кой абонамент е на сървъра", () => {
  it("върната сума след изтекъл гратис → краят е платеният край, не се губи с нулирането", async () => {
    const paidUntil = new Date(Date.now() - 5 * DAY);
    has(srv({ isPremium: false, plan: "free", stripeStatus: "canceled", accessUntil: paidUntil }));
    const data = await fire("charge.refunded", { id: "ch_1", customer: "cus_1", amount: 1000, amount_refunded: 1000, refunded: true });
    expect(data).toMatchObject({ accessUntil: null, paidAccessEndedAt: paidUntil });
  });
  it("нов жив абонамент измества ID-то на мъртвия", async () => {
    has(srv({ isPremium: false, plan: "free", stripeStatus: "canceled", stripeSubscriptionId: "sub_old" }));
    const data = await fire("customer.subscription.updated", sub());
    expect(data).toMatchObject({ stripeSubscriptionId: "sub_1", isPremium: true, plan: "premium" });
  });
  it("незавършен абонамент не измества записания", async () => {
    has(srv({ isPremium: false, plan: "free", stripeStatus: "canceled", stripeSubscriptionId: "sub_old" }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_1", status: "past_due" });
    const data = await fire("customer.subscription.updated", sub({ status: "past_due" }));
    expect(data).not.toHaveProperty("stripeSubscriptionId");
  });
  it("„unpaid“ за сървър, платен през Stripe, но още без записано ID → достъпът се сваля", async () => {
    has(srv({ stripeSubscriptionId: null }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_1", status: "unpaid" });
    const data = await fire("customer.subscription.updated", sub({ status: "unpaid" }));
    expect(data).toMatchObject({ isPremium: false, plan: "free", paidAccessEndedAt: HOUR_AGO });
  });
  it.each([["ръчен план", { stripeSubscriptionId: null, planSource: "manual" }], ["друг записан абонамент", { stripeSubscriptionId: "sub_new", stripeStatus: "canceled" }]])("%s: „unpaid“ на чужд абонамент не го пипа", async (_n, over) => {
    has(srv(over));
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_1", status: "unpaid" });
    expect(await fire("customer.subscription.updated", sub({ status: "unpaid" }))).toBeUndefined();
  });
  it("провалено плащане по стар абонамент не вкарва сървър с друг абонамент в дунинг и не плаши собственика", async () => {
    has(srv({ stripeSubscriptionId: "sub_new", ownerId: "o1" }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_old", status: "canceled" });
    expect(await fire("invoice.payment_failed", { id: "in_1", customer: "cus_1", amount_due: 500, parent: { subscription_details: { subscription: "sub_old" } } })).toBeUndefined();
    expect(prismaMock.paymentLog.upsert).not.toHaveBeenCalled();
    expect(dmUser).not.toHaveBeenCalled();
    expect(prismaMock.processedStripeEvent.create).toHaveBeenCalled(); // събитието е отбелязано, Stripe не го повтаря
  });
  it("закъсняло провалено плащане, докато тече платеният остатък → без дунинг и без „Payment failed“", async () => {
    has(srv({ ownerId: "o1", planSource: null, stripeStatus: "canceled", stripeSubscriptionId: null, accessUntil: new Date(Date.now() + 20 * DAY) }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_old", status: "canceled" });
    expect(await fire("invoice.payment_failed", { id: "in_3", customer: "cus_1", amount_due: 500, parent: { subscription_details: { subscription: "sub_old" } } })).toBeUndefined();
    expect(dmUser).not.toHaveBeenCalled();
    expect(prismaMock.processedStripeEvent.create).toHaveBeenCalled();
  });
  it("провалено плащане по собствения абонамент → дунинг, както преди", async () => {
    has(srv({ ownerId: "o1" }));
    stripeInstance.subscriptions.retrieve.mockResolvedValue({ id: "sub_1", status: "past_due" });
    expect(await fire("invoice.payment_failed", { id: "in_2", customer: "cus_1", amount_due: 500, parent: { subscription_details: { subscription: "sub_1" } } }))
      .toMatchObject({ stripeStatus: "past_due", pastDueSince: expect.any(Date) });
  });
  it("закъснял край на по-стар абонамент не отнема платения остатък", async () => {
    has(srv({ plan: "free", planSource: null, stripeStatus: "canceled", stripeSubscriptionId: null, accessUntil: new Date(Date.now() + 9 * DAY), gracePlan: "premium" }));
    expect(await fire("customer.subscription.deleted", sub({ id: "sub_old", status: "canceled" }))).toBeUndefined();
  });
});
