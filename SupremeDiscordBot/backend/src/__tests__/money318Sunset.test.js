// backend/src/__tests__/money318Sunset.test.js
// 3.18.0, кръг 2 — scripts/agency-sunset.mjs:
//   MO6  абонамент, който го няма в Stripe (resource_missing / 404), е приключил, не
//        грешка: action „ended“ без платено-до, одит със status „missing“. Мрежова
//        грешка и 5xx остават грешка (fail-closed, А7).
//   VP1  режим --check за deploy.sh: само четене (никога subscriptions.update, никога
//        запис в базата), всеки ред на изхода почва с „[agency-sunset:check]“, ключът
//        не се печата никога.
import { describe, it, expect, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "..", "..", "scripts", "agency-sunset.mjs");
const NOW = new Date("2026-12-17T10:00:00.000Z");
const PREFIX = "[agency-sunset:check]";
// Фалшив ключ, сглобен в runtime (secret-scan не бива да го флагва).
const FAKE_KEY = ["sk", "test", "m318" + "Z".repeat(20)].join("_");

const mod = await import("../../scripts/agency-sunset.mjs");

function makePrisma({ tableExists = true, agencies = [] } = {}) {
  const writes = [];
  return {
    writes,
    $queryRaw: vi.fn(async (strings) => {
      const sql = strings.join("?");
      if (/to_regclass/i.test(sql)) return [{ present: tableExists }];
      if (/agencies/i.test(sql)) return agencies;
      return [];
    }),
    $executeRaw: vi.fn(async (strings, ...values) => {
      writes.push({ sql: strings.join("?"), values });
      return 1;
    }),
  };
}
const agency = (id, sub) => ({ id, stripeSubscriptionId: sub, accessUntil: null });
const stripeErr = (message, extra) => Object.assign(new Error(message), extra);

function makeStripe(byId) {
  return {
    subscriptions: {
      retrieve: vi.fn(async (id) => {
        const v = byId[id];
        if (v instanceof Error) throw v;
        return structuredClone(v);
      }),
      update: vi.fn(async (id) => ({ ...byId[id], cancel_at_period_end: true })),
      cancel: vi.fn(),
    },
  };
}
function makeLog() {
  const lines = [];
  const push = (level) => vi.fn((msg) => lines.push({ level, msg: String(msg) }));
  return { lines, log: push("log"), info: push("info"), warn: push("warn"), error: push("error") };
}
const auditMeta = (prisma) => prisma.writes
  .filter((w) => /audit_logs/i.test(w.sql))
  .map((w) => JSON.parse(w.values.find((v) => typeof v === "string" && v.startsWith("{"))));

// ═════════════════════════════════════════════════════════════════════════════
describe("MO6 — липсващ абонамент в Stripe е приключил, не грешка", () => {
  it.each([
    ["resource_missing", { code: "resource_missing", statusCode: 404 }],
    ["само 404", { statusCode: 404 }],
  ])("%s → action ended, без платено-до, одит status missing, ok", async (_n, extra) => {
    const prisma = makePrisma({ agencies: [agency("ag_1", "sub_gone"), agency("ag_2", "sub_ok")] });
    const stripe = makeStripe({
      sub_gone: stripeErr("No such subscription: 'sub_gone'", extra),
      sub_ok: { id: "sub_ok", status: "active", cancel_at_period_end: true, items: { data: [{ current_period_end: 1800000000 }] } },
    });

    const result = await mod.runAgencySunset({ prisma, stripe, log: makeLog(), now: NOW });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.results.find((r) => r.subscriptionId === "sub_gone"))
      .toMatchObject({ agencyId: "ag_1", action: "ended", paidThrough: null });
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
    // Няма платено-до → няма UPDATE на agencies за липсващия.
    const agencyUpdates = prisma.writes.filter((w) => /UPDATE\s+"agencies"/i.test(w.sql));
    expect(agencyUpdates.some((w) => w.values.includes("ag_1"))).toBe(false);
    expect(auditMeta(prisma).find((m) => m.subscriptionId === "sub_gone"))
      .toMatchObject({ agencyId: "ag_1", status: "missing", paidThrough: null });
  });

  it.each([
    ["мрежова грешка", stripeErr("ECONNRESET", { type: "StripeConnectionError" })],
    ["5xx", stripeErr("api error", { type: "StripeAPIError", statusCode: 500 })],
    ["429", stripeErr("rate limit", { type: "StripeRateLimitError", statusCode: 429, code: "rate_limit" })],
  ])("%s → остава грешка, ok:false (fail-closed, А7)", async (_n, err) => {
    const prisma = makePrisma({ agencies: [agency("ag_1", "sub_x")] });
    const stripe = makeStripe({ sub_x: err });

    const result = await mod.runAgencySunset({ prisma, stripe, log: makeLog(), now: NOW });

    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(auditMeta(prisma)).toEqual([]);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("VP1 — runAgencySunsetCheck (само четене)", () => {
  async function check({ prisma, stripe = null }) {
    const log = makeLog();
    const res = await mod.runAgencySunsetCheck({ prisma, stripe, log });
    for (const { msg } of log.lines) {
      for (const line of msg.split("\n")) expect(line.startsWith(PREFIX), `ред без префикс: ${line}`).toBe(true);
      expect(msg).not.toContain(FAKE_KEY);
    }
    // Само четене: никакъв запис в базата и никакъв update/cancel в Stripe.
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    if (stripe) {
      expect(stripe.subscriptions.update).not.toHaveBeenCalled();
      expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
    }
    return { ...res, lines: log.lines };
  }

  it("таблицата agencies я няма (вече мигрирано) → ok, без Stripe", async () => {
    const res = await check({ prisma: makePrisma({ tableExists: false }) });
    expect(res.ok).toBe(true);
    expect(res.lines.length).toBeGreaterThan(0);
  });

  it("няма агенции с чакащ абонамент → ok и без ключ", async () => {
    const res = await check({ prisma: makePrisma({ agencies: [] }) });
    expect(res.ok).toBe(true);
  });

  it("има чакащи, но STRIPE_SECRET_KEY липсва → ok:false", async () => {
    const res = await check({ prisma: makePrisma({ agencies: [agency("ag_1", "sub_1")] }) });
    expect(res.ok).toBe(false);
    expect(res.lines.some((l) => /STRIPE_SECRET_KEY/.test(l.msg))).toBe(true);
  });

  it("всеки чакащ абонамент се чете → ok; липсващ (resource_missing) е ok с предупреждение", async () => {
    const stripe = makeStripe({
      sub_1: { id: "sub_1", status: "active", cancel_at_period_end: false },
      sub_2: stripeErr("No such subscription", { code: "resource_missing", statusCode: 404 }),
    });
    const res = await check({ prisma: makePrisma({ agencies: [agency("ag_1", "sub_1"), agency("ag_2", "sub_2")] }), stripe });
    expect(res.ok).toBe(true);
    expect(stripe.subscriptions.retrieve.mock.calls.map(([id]) => id)).toEqual(["sub_1", "sub_2"]);
    expect(res.lines.some((l) => l.level === "warn" && /sub_2/.test(l.msg))).toBe(true);
  });

  it("грешка при четене (ключ, мрежа, 5xx) → ok:false; ключът не изтича в изхода", async () => {
    const stripe = makeStripe({
      sub_1: stripeErr(`Invalid API Key provided: ${FAKE_KEY}`, { type: "StripeAuthenticationError", statusCode: 401 }),
    });
    const res = await check({ prisma: makePrisma({ agencies: [agency("ag_1", "sub_1")] }), stripe });
    expect(res.ok).toBe(false);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("VP1 — CLI: node scripts/agency-sunset.mjs --check", () => {
  function run(args, env = {}) {
    return spawnSync(process.execPath, [SCRIPT, ...args], {
      encoding: "utf8",
      timeout: 60_000,
      env: {
        PATH: process.env.PATH,
        // Недостъпна база: проверката трябва да падне шумно (изход 1), не да мине.
        DATABASE_URL: "postgresql://nobody@127.0.0.1:1/none?connect_timeout=2",
        STRIPE_SECRET_KEY: FAKE_KEY,
        ...env,
      },
    });
  }

  it("недостъпна база → изход 1, всеки ред с префикса, ключът не е отпечатан", () => {
    const r = run(["--check"]);
    expect(r.status).toBe(1);
    const out = `${r.stdout}${r.stderr}`;
    expect(out).not.toContain(FAKE_KEY);
    const lines = out.split("\n").filter((l) => l.trim());
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.startsWith(PREFIX), `ред без префикс: ${line}`).toBe(true);
  }, 70_000);

  it("непознат аргумент (напр. правописна грешка в --check) → изход 2 и нищо не се пуска", () => {
    const r = run(["--chek"]);
    expect(r.status).toBe(2);
    expect(`${r.stdout}${r.stderr}`).not.toContain(FAKE_KEY);
  }, 70_000);
});

// ═════════════════════════════════════════════════════════════════════════════
// MO3 (решение на собственика 17.12.2026: анулиране) — за чакащ абонамент със статус
// past_due, unpaid или incomplete sunset анулира отворените фактури (voidInvoice). Не е
// refund и не е такса; одит AGENCY_INVOICE_VOIDED за всяка; --check само брои.
const inv = (id, extra = {}) => ({ id, status: "open", amount_due: 1990, currency: "eur", ...extra });
const sub = (id, status, extra = {}) => ({
  id, status, cancel_at_period_end: true, items: { data: [{ current_period_end: 1800000000 }] }, ...extra,
});

function withInvoices(stripe, bySub, { listFails = {}, voidFails = {}, pageSize = 100 } = {}) {
  stripe.invoices = {
    list: vi.fn(async ({ subscription, status, starting_after }) => {
      if (listFails[subscription]) throw listFails[subscription];
      const all = (bySub[subscription] ?? []).filter((i) => !status || i.status === status);
      const from = starting_after ? all.findIndex((i) => i.id === starting_after) + 1 : 0;
      const data = all.slice(from, from + pageSize);
      return { data: structuredClone(data), has_more: from + pageSize < all.length };
    }),
    voidInvoice: vi.fn(async (id) => {
      if (voidFails[id]) throw voidFails[id];
      for (const list of Object.values(bySub)) {
        const hit = list.find((i) => i.id === id);
        if (hit) { hit.status = "void"; return structuredClone(hit); }
      }
      throw stripeErr(`No such invoice: '${id}'`, { code: "resource_missing", statusCode: 404 });
    }),
    pay: vi.fn(),
    create: vi.fn(),
  };
  stripe.refunds = { create: vi.fn() };
  stripe.creditNotes = { create: vi.fn() };
  return stripe;
}
const voidedAudits = (prisma) => prisma.writes
  .filter((w) => /AGENCY_INVOICE_VOIDED/.test(w.sql))
  .map((w) => JSON.parse(w.values.find((v) => typeof v === "string" && v.startsWith("{"))));

describe("MO3 — sunset анулира отворените фактури на неплатен агенционен абонамент", () => {
  it.each(["past_due", "unpaid", "incomplete"])("%s → voidInvoice за всяка отворена фактура + одит; без refund/такса", async (status) => {
    const prisma = makePrisma({ agencies: [agency("ag_1", "sub_1")] });
    const stripe = withInvoices(makeStripe({ sub_1: sub("sub_1", status) }), {
      sub_1: [inv("in_1"), inv("in_2", { amount_due: 500, currency: "bgn" }), inv("in_paid", { status: "paid" })],
    });

    const result = await mod.runAgencySunset({ prisma, stripe, log: makeLog(), now: NOW });

    expect(result.ok).toBe(true);
    expect(stripe.invoices.list).toHaveBeenCalledWith(expect.objectContaining({ subscription: "sub_1", status: "open" }));
    expect(stripe.invoices.voidInvoice.mock.calls.map(([id]) => id)).toEqual(["in_1", "in_2"]);
    for (const [id, , opts] of stripe.invoices.voidInvoice.mock.calls) {
      expect(opts).toEqual({ idempotencyKey: `agency-sunset-void-${id}` });
    }
    expect(voidedAudits(prisma)).toEqual([
      expect.objectContaining({ invoiceId: "in_1", amountDue: 1990, currency: "eur" }),
      expect.objectContaining({ invoiceId: "in_2", amountDue: 500, currency: "bgn" }),
    ]);
    expect(result.results[0].voidedInvoices).toEqual(["in_1", "in_2"]);
    expect(stripe.invoices.pay).not.toHaveBeenCalled();
    expect(stripe.invoices.create).not.toHaveBeenCalled();
    expect(stripe.refunds.create).not.toHaveBeenCalled();
    expect(stripe.creditNotes.create).not.toHaveBeenCalled();
  });

  it("active / trialing абонамент → фактурите не се пипат (не се и четат)", async () => {
    const prisma = makePrisma({ agencies: [agency("ag_1", "sub_a"), agency("ag_2", "sub_t")] });
    const stripe = withInvoices(makeStripe({ sub_a: sub("sub_a", "active"), sub_t: sub("sub_t", "trialing") }), {
      sub_a: [inv("in_a")], sub_t: [inv("in_t")],
    });

    const result = await mod.runAgencySunset({ prisma, stripe, log: makeLog(), now: NOW });

    expect(result.ok).toBe(true);
    expect(stripe.invoices.list).not.toHaveBeenCalled();
    expect(stripe.invoices.voidInvoice).not.toHaveBeenCalled();
    expect(voidedAudits(prisma)).toEqual([]);
  });

  it("идемпотентно: повторен пуск след анулирането не вика voidInvoice и не пише нов одит", async () => {
    const bySub = { sub_1: [inv("in_1")] };
    const stripe = withInvoices(makeStripe({ sub_1: sub("sub_1", "past_due") }), bySub);
    await mod.runAgencySunset({ prisma: makePrisma({ agencies: [agency("ag_1", "sub_1")] }), stripe, log: makeLog(), now: NOW });
    expect(stripe.invoices.voidInvoice).toHaveBeenCalledTimes(1);

    const prisma2 = makePrisma({ agencies: [agency("ag_1", "sub_1")] });
    const again = await mod.runAgencySunset({ prisma: prisma2, stripe, log: makeLog(), now: NOW });

    expect(again.ok).toBe(true);
    expect(stripe.invoices.voidInvoice).toHaveBeenCalledTimes(1);
    expect(voidedAudits(prisma2)).toEqual([]);
  });

  it("фактура, която списъкът дава, но вече не е open (void/paid) → пропуска", async () => {
    const prisma = makePrisma({ agencies: [agency("ag_1", "sub_1")] });
    const stripe = withInvoices(makeStripe({ sub_1: sub("sub_1", "unpaid") }), { sub_1: [] });
    // Stripe върнал снимка с вече сменен статус (състезание между list и void).
    stripe.invoices.list.mockResolvedValueOnce({ data: [inv("in_v", { status: "void" }), inv("in_p", { status: "paid" })], has_more: false });

    const result = await mod.runAgencySunset({ prisma, stripe, log: makeLog(), now: NOW });

    expect(result.ok).toBe(true);
    expect(stripe.invoices.voidInvoice).not.toHaveBeenCalled();
    expect(voidedAudits(prisma)).toEqual([]);
  });

  it("страниране: has_more → следваща страница със starting_after, всички отворени се анулират", async () => {
    const prisma = makePrisma({ agencies: [agency("ag_1", "sub_1")] });
    const stripe = withInvoices(makeStripe({ sub_1: sub("sub_1", "past_due") }),
      { sub_1: [inv("in_1"), inv("in_2"), inv("in_3")] }, { pageSize: 2 });

    const result = await mod.runAgencySunset({ prisma, stripe, log: makeLog(), now: NOW });

    expect(result.ok).toBe(true);
    expect(stripe.invoices.voidInvoice.mock.calls.map(([id]) => id)).toEqual(["in_1", "in_2", "in_3"]);
  });

  it.each([
    ["list", { listFails: { sub_1: stripeErr("ECONNRESET", { type: "StripeConnectionError" }) } }],
    ["voidInvoice", { voidFails: { in_2: stripeErr("api error", { type: "StripeAPIError", statusCode: 500 }) } }],
  ])("мрежова грешка/5xx при %s → ok:false (А7), без одит за неанулираната", async (_n, fails) => {
    const prisma = makePrisma({ agencies: [agency("ag_1", "sub_1"), agency("ag_2", "sub_2")] });
    const stripe = withInvoices(makeStripe({ sub_1: sub("sub_1", "past_due"), sub_2: sub("sub_2", "past_due") }),
      { sub_1: [inv("in_1"), inv("in_2")], sub_2: [inv("in_9")] }, fails);

    const result = await mod.runAgencySunset({ prisma, stripe, log: makeLog(), now: NOW });

    expect(result.ok).toBe(false);
    expect(result.errors.map((e) => e.subscriptionId)).toEqual(["sub_1"]);
    expect(voidedAudits(prisma).map((m) => m.invoiceId)).not.toContain("in_2");
    // Един провал не спира останалите (А7): sub_2 е обработен.
    expect(voidedAudits(prisma).map((m) => m.invoiceId)).toContain("in_9");
  });
});

describe("MO3 — --check само брои фактурите, които биха се анулирали", () => {
  it("печата броя с префикса и НЕ вика voidInvoice", async () => {
    const prisma = makePrisma({ agencies: [agency("ag_1", "sub_1"), agency("ag_2", "sub_2"), agency("ag_3", "sub_3")] });
    const stripe = withInvoices(makeStripe({
      sub_1: sub("sub_1", "past_due"), sub_2: sub("sub_2", "active"), sub_3: sub("sub_3", "unpaid"),
    }), { sub_1: [inv("in_1"), inv("in_2")], sub_2: [inv("in_x")], sub_3: [inv("in_3")] });
    const log = makeLog();

    const res = await mod.runAgencySunsetCheck({ prisma, stripe, log });

    expect(res.ok).toBe(true);
    expect(res.invoicesToVoid).toBe(3);
    expect(stripe.invoices.voidInvoice).not.toHaveBeenCalled();
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    for (const { msg } of log.lines) expect(msg.startsWith(PREFIX), msg).toBe(true);
    expect(log.lines.some((l) => l.msg.startsWith(PREFIX) && /3 фактури/.test(l.msg))).toBe(true);
  });

  it("грешка при четене на фактурите → ok:false", async () => {
    const prisma = makePrisma({ agencies: [agency("ag_1", "sub_1")] });
    const stripe = withInvoices(makeStripe({ sub_1: sub("sub_1", "past_due") }), { sub_1: [] },
      { listFails: { sub_1: stripeErr("ECONNRESET", { type: "StripeConnectionError" }) } });

    const res = await mod.runAgencySunsetCheck({ prisma, stripe, log: makeLog() });

    expect(res.ok).toBe(false);
    expect(stripe.invoices.voidInvoice).not.toHaveBeenCalled();
  });
});
