// backend/src/__tests__/agencySunset.test.js
// Спец 3.18.0 (docs/AGENCY_REMOVAL_SPEC.md), раздел А: стъпката ПРЕДИ миграцията,
// която спира подновяването на Agency абонаментите в Stripe.
//
// Скриптът `scripts/agency-sunset.mjs` работи със суров SQL (новият Prisma клиент
// няма модел Agency), затова тук prisma е фалшива: `$queryRaw` и `$executeRaw`
// са vi.fn, които получават tagged template и записват слепения SQL + параметрите.
// Stripe е фалшив с `subscriptions.retrieve/update`; пази състояние, за да се
// види второто пускане (А8) върху вече насрочени абонаменти.
//
// Тестовете проверяват ПОВЕДЕНИЕТО (какво се вика в Stripe, какво се пише в
// базата, какво се връща), не как е подредена имплементацията.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const NOW = new Date("2026-12-17T10:00:00.000Z");
const sec = (isoDate) => Math.floor(Date.parse(isoDate) / 1000);
const iso = (value) => (value == null ? null : new Date(value).toISOString());

const PERIOD_END = "2027-01-10T00:00:00.000Z";

// Зарежда се лениво, за да пада всеки тест поотделно, докато модулът липсва.
async function runSunset(prisma, stripe) {
  const mod = await import("../../scripts/agency-sunset.mjs");
  const log = { log: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return mod.runAgencySunset({ prisma, stripe, log, now: NOW });
}

// Отговор на `SELECT to_regclass('public.agencies') ...` така, както го връща
// Postgres: колоната се казва както е в `AS`, а `IS NULL` дава boolean.
function regclassRows(sql, tableExists) {
  const alias = /\bAS\s+"?(\w+)"?/i.exec(sql)?.[1]
    ?? (/IS\s+(NOT\s+)?NULL/i.test(sql) ? "?column?" : "to_regclass");
  let value;
  if (/IS\s+NOT\s+NULL/i.test(sql)) value = tableExists;
  else if (/IS\s+NULL/i.test(sql)) value = !tableExists;
  else value = tableExists ? "agencies" : null;
  return [{ [alias]: value }];
}

function makePrisma({ tableExists = true, agencies = [] } = {}) {
  const queries = [];
  const writes = [];
  const $queryRaw = vi.fn(async (strings, ...values) => {
    const sql = strings.join("?");
    queries.push({ sql, values });
    if (/to_regclass/i.test(sql)) return regclassRows(sql, tableExists);
    if (/agencies/i.test(sql)) return agencies;
    return [];
  });
  const $executeRaw = vi.fn(async (strings, ...values) => {
    writes.push({ sql: strings.join("?"), values });
    return 1;
  });
  return { $queryRaw, $executeRaw, queries, writes };
}

const agencyRow = (id, subscriptionId, accessUntil = null) => ({
  id,
  agencyId: id,
  stripeSubscriptionId: subscriptionId,
  accessUntil,
  planSource: "stripe",
});

const makeSub = (id, over = {}) => ({
  id,
  status: "active",
  cancel_at_period_end: false,
  cancel_at: null,
  items: { data: [{ current_period_end: sec(PERIOD_END) }] },
  ...over,
});

function makeStripe(subs, { retrieveFails = {}, updateFails = {} } = {}) {
  const store = new Map(subs.map((s) => [s.id, { ...s }]));
  return {
    subscriptions: {
      retrieve: vi.fn(async (id) => {
        if (retrieveFails[id]) throw new Error(retrieveFails[id]);
        return structuredClone(store.get(id));
      }),
      update: vi.fn(async (id, params) => {
        if (updateFails[id]) throw new Error(updateFails[id]);
        const next = { ...store.get(id), ...params };
        store.set(id, next);
        return structuredClone(next);
      }),
      cancel: vi.fn(),
      del: vi.fn(),
    },
    refunds: { create: vi.fn() },
    charges: { create: vi.fn() },
    paymentIntents: { create: vi.fn() },
    invoices: { pay: vi.fn(), create: vi.fn(), list: vi.fn(async () => ({ data: [], has_more: false })), voidInvoice: vi.fn() },
    creditNotes: { create: vi.fn() },
  };
}

const auditWrites = (prisma) => prisma.writes.filter((w) => /audit_logs/i.test(w.sql));
const accessUntilWrites = (prisma) => prisma.writes.filter((w) => /UPDATE\s+"?agencies"?/i.test(w.sql));
const writtenText = (w) => `${w.sql} ${JSON.stringify(w.values)}`;

// Метаданните на одит реда: JSON низ (`::jsonb`) или обикновен обект.
function auditMetadata(w) {
  for (const v of w.values) {
    if (typeof v === "string" && v.trim().startsWith("{")) {
      try { return JSON.parse(v); } catch { /* не е JSON — следващия параметър */ }
    }
    if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) return v;
  }
  return null;
}

describe("А1–А3: кога скриптът не прави нищо или отказва", () => {
  it("А1: няма таблица agencies → ok, tableMissing, без Stripe и без запис", async () => {
    const prisma = makePrisma({ tableExists: false });
    const stripe = makeStripe([]);

    const result = await runSunset(prisma, stripe);

    expect(result.ok).toBe(true);
    expect(result.tableMissing).toBe(true);
    expect(result.results).toEqual([]);
    expect(stripe.subscriptions.retrieve).not.toHaveBeenCalled();
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it("А1: няма таблица agencies и няма Stripe ключ → пак ok (рестарт на контейнера е празен ход)", async () => {
    const prisma = makePrisma({ tableExists: false });

    const result = await runSunset(prisma, null);

    expect(result.ok).toBe(true);
    expect(result.tableMissing).toBe(true);
  });

  it("А2: таблицата я има, но няма агенции със Stripe абонамент → ok, без Stripe и без запис", async () => {
    const prisma = makePrisma({ agencies: [] });
    const stripe = makeStripe([]);

    const result = await runSunset(prisma, stripe);

    expect(result.ok).toBe(true);
    expect(result.tableMissing).toBe(false);
    expect(result.results).toEqual([]);
    expect(stripe.subscriptions.retrieve).not.toHaveBeenCalled();
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it("А2: заявката избира само агенции с planSource='stripe' и непразен stripeSubscriptionId", async () => {
    const prisma = makePrisma({ agencies: [] });

    await runSunset(prisma, makeStripe([]));

    const select = prisma.queries.find((q) => !/to_regclass/i.test(q.sql));
    expect(select, "липсва заявка за агенциите").toBeDefined();
    expect(select.sql).toMatch(/"?planSource"?/);
    expect(`${select.sql} ${JSON.stringify(select.values)}`).toMatch(/stripe/);
    expect(select.sql).toMatch(/"?stripeSubscriptionId"?\s+IS\s+NOT\s+NULL/i);
  });

  it("А3: има Stripe агенции, но Stripe е null → ok:false и грешка със STRIPE_SECRET_KEY", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1")] });

    const result = await runSunset(prisma, null);

    expect(result.ok).toBe(false);
    expect(JSON.stringify(result.errors)).toContain("STRIPE_SECRET_KEY");
  });

  it("А3: при липсващ ключ нищо не е записано (нито агенция, нито одит)", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1")] });

    await runSunset(prisma, null);

    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it("А3: съобщението казва колко абонамента не могат да бъдат спрени", async () => {
    const prisma = makePrisma({
      agencies: [agencyRow("ag_1", "sub_1"), agencyRow("ag_2", "sub_2"), agencyRow("ag_3", "sub_3")],
    });

    const result = await runSunset(prisma, null);

    expect(JSON.stringify(result.errors)).toMatch(/\b3\b/);
  });
});

describe("А4: какво се вика в Stripe за всеки абонамент", () => {
  it("А4: активен абонамент → update точно с { cancel_at_period_end: true } и ключ agency-sunset-<id>", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1")] });
    const stripe = makeStripe([makeSub("sub_1")]);

    const result = await runSunset(prisma, stripe);

    expect(stripe.subscriptions.retrieve).toHaveBeenCalledWith("sub_1");
    expect(stripe.subscriptions.update).toHaveBeenCalledTimes(1);
    expect(stripe.subscriptions.update).toHaveBeenCalledWith(
      "sub_1",
      { cancel_at_period_end: true },
      { idempotencyKey: "agency-sunset-sub_1" },
    );
    expect(result.results[0]).toMatchObject({
      agencyId: "ag_1",
      subscriptionId: "sub_1",
      status: "active",
      action: "scheduled",
    });
  });

  it("А4: абонамент с вече включен cancel_at_period_end → без update, action already-ending", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1")] });
    const stripe = makeStripe([makeSub("sub_1", { cancel_at_period_end: true })]);

    const result = await runSunset(prisma, stripe);

    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
    expect(result.results[0].action).toBe("already-ending");
  });

  it("А4: абонамент със статус canceled → без update, action ended", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1")] });
    const stripe = makeStripe([makeSub("sub_1", { status: "canceled" })]);

    const result = await runSunset(prisma, stripe);

    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
    expect(result.results[0]).toMatchObject({ subscriptionId: "sub_1", status: "canceled", action: "ended" });
  });

  it("А4: абонамент със статус incomplete_expired → без update, action ended", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1")] });
    const stripe = makeStripe([makeSub("sub_1", { status: "incomplete_expired" })]);

    const result = await runSunset(prisma, stripe);

    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
    expect(result.results[0]).toMatchObject({ status: "incomplete_expired", action: "ended" });
  });
});

describe("А5: платено-до и запис на accessUntil", () => {
  it("А5: платено-до е най-късният current_period_end между елементите на абонамента", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1")] });
    const stripe = makeStripe([
      makeSub("sub_1", {
        items: {
          data: [
            { current_period_end: sec("2027-01-05T00:00:00.000Z") },
            { current_period_end: sec("2027-02-20T00:00:00.000Z") },
            { current_period_end: sec("2027-01-25T00:00:00.000Z") },
          ],
        },
      }),
    ]);

    const result = await runSunset(prisma, stripe);

    expect(iso(result.results[0].paidThrough)).toBe("2027-02-20T00:00:00.000Z");
  });

  it("А5: когато cancel_at е по-рано от края на периода, печели cancel_at", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1")] });
    const stripe = makeStripe([makeSub("sub_1", { cancel_at: sec("2027-01-03T00:00:00.000Z") })]);

    const result = await runSunset(prisma, stripe);

    expect(iso(result.results[0].paidThrough)).toBe("2027-01-03T00:00:00.000Z");
  });

  it("А5: при past_due, unpaid и incomplete периодът не е платен → платено-до е сега", async () => {
    const prisma = makePrisma({
      agencies: [agencyRow("ag_1", "sub_1"), agencyRow("ag_2", "sub_2"), agencyRow("ag_3", "sub_3")],
    });
    const stripe = makeStripe([
      makeSub("sub_1", { status: "past_due" }),
      makeSub("sub_2", { status: "unpaid" }),
      makeSub("sub_3", { status: "incomplete" }),
    ]);

    const result = await runSunset(prisma, stripe);

    expect(result.results).toHaveLength(3);
    for (const r of result.results) {
      expect(iso(r.paidThrough), `${r.subscriptionId} (${r.status})`).toBe(NOW.toISOString());
    }
  });

  it("А5: accessUntil се пише с GREATEST и с платено-до като параметър за съответната агенция", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1", new Date("2027-03-01T00:00:00.000Z"))] });
    const stripe = makeStripe([makeSub("sub_1")]);

    await runSunset(prisma, stripe);

    const writes = accessUntilWrites(prisma);
    expect(writes).toHaveLength(1);
    expect(writes[0].sql).toMatch(/GREATEST\s*\(/i);
    const params = writes[0].values.map((v) => (v instanceof Date ? v.toISOString() : v));
    expect(params).toContain(PERIOD_END);
    expect(params).toContain("ag_1");
  });

  it("А5: при past_due в accessUntil отива сега, а не платеният по номинал период", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1")] });
    const stripe = makeStripe([makeSub("sub_1", { status: "past_due" })]);

    await runSunset(prisma, stripe);

    const params = accessUntilWrites(prisma)[0].values.map((v) => (v instanceof Date ? v.toISOString() : v));
    expect(params).toContain(NOW.toISOString());
    expect(params).not.toContain(PERIOD_END);
  });
});

describe("А6: одит ред за всеки абонамент", () => {
  it("А6: насрочен абонамент → ред AGENCY_SUNSET_SCHEDULED със SYSTEM_AGENCY_SUNSET и targetId = агенцията", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1")] });
    const stripe = makeStripe([makeSub("sub_1")]);

    await runSunset(prisma, stripe);

    const audits = auditWrites(prisma);
    expect(audits).toHaveLength(1);
    const text = writtenText(audits[0]);
    expect(text).toContain("AGENCY_SUNSET_SCHEDULED");
    expect(text).toContain("SYSTEM_AGENCY_SUNSET");
    expect(audits[0].values).toContain("ag_1");
  });

  it("А6: метаданните са точно { agencyId, subscriptionId, status, paidThrough, alreadyEnding }", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1")] });
    const stripe = makeStripe([makeSub("sub_1")]);

    await runSunset(prisma, stripe);

    const meta = auditMetadata(auditWrites(prisma)[0]);
    expect(meta, "няма метаданни в одит реда").not.toBeNull();
    expect(Object.keys(meta).sort()).toEqual(["agencyId", "alreadyEnding", "paidThrough", "status", "subscriptionId"]);
    expect(meta).toMatchObject({
      agencyId: "ag_1",
      subscriptionId: "sub_1",
      status: "active",
      alreadyEnding: false,
    });
    expect(iso(meta.paidThrough)).toBe(PERIOD_END);
  });

  it("А6: три абонамента (насрочен, вече спиращ, приключил) → три одит реда, по един на абонамент", async () => {
    const prisma = makePrisma({
      agencies: [agencyRow("ag_1", "sub_1"), agencyRow("ag_2", "sub_2"), agencyRow("ag_3", "sub_3")],
    });
    const stripe = makeStripe([
      makeSub("sub_1"),
      makeSub("sub_2", { cancel_at_period_end: true }),
      makeSub("sub_3", { status: "canceled" }),
    ]);

    await runSunset(prisma, stripe);

    const audits = auditWrites(prisma);
    expect(audits).toHaveLength(3);
    const subscriptionIds = audits.map((w) => auditMetadata(w)?.subscriptionId).sort();
    expect(subscriptionIds).toEqual(["sub_1", "sub_2", "sub_3"]);
    for (const w of audits) expect(writtenText(w)).toContain("AGENCY_SUNSET_SCHEDULED");
  });
});

describe("А7: грешка за един абонамент не спира останалите", () => {
  it("А7: retrieve гърми за втория → първият и третият са насрочени, ok:false, errors сочи втория", async () => {
    const prisma = makePrisma({
      agencies: [agencyRow("ag_1", "sub_1"), agencyRow("ag_2", "sub_2"), agencyRow("ag_3", "sub_3")],
    });
    const stripe = makeStripe([makeSub("sub_1"), makeSub("sub_2"), makeSub("sub_3")], {
      retrieveFails: { sub_2: "stripe retrieve boom" },
    });

    const result = await runSunset(prisma, stripe);

    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      expect.objectContaining({
        agencyId: "ag_2",
        subscriptionId: "sub_2",
        message: expect.stringContaining("stripe retrieve boom"),
      }),
    ]);
    const updatedIds = stripe.subscriptions.update.mock.calls.map((c) => c[0]);
    expect(updatedIds).toEqual(["sub_1", "sub_3"]);
    expect(result.results.map((r) => r.subscriptionId).sort()).toEqual(["sub_1", "sub_3"]);
  });

  it("А7: update гърми за първия → вторият пак е насрочен, ok:false, errors сочи първия", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1"), agencyRow("ag_2", "sub_2")] });
    const stripe = makeStripe([makeSub("sub_1"), makeSub("sub_2")], {
      updateFails: { sub_1: "stripe update boom" },
    });

    const result = await runSunset(prisma, stripe);

    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      expect.objectContaining({
        agencyId: "ag_1",
        subscriptionId: "sub_1",
        message: expect.stringContaining("stripe update boom"),
      }),
    ]);
    expect(result.results).toEqual([expect.objectContaining({ subscriptionId: "sub_2", action: "scheduled" })]);
  });

  it("А7: когато всички абонаменти минат, ok е true и errors е празен", async () => {
    const prisma = makePrisma({ agencies: [agencyRow("ag_1", "sub_1"), agencyRow("ag_2", "sub_2")] });
    const stripe = makeStripe([makeSub("sub_1"), makeSub("sub_2")]);

    const result = await runSunset(prisma, stripe);

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });
});

describe("А8: повторно пускане е безопасно", () => {
  it("А8: втори пуск върху вече насрочени абонаменти не вика subscriptions.update пак", async () => {
    const stripe = makeStripe([makeSub("sub_1"), makeSub("sub_2")]);
    const agencies = [agencyRow("ag_1", "sub_1"), agencyRow("ag_2", "sub_2")];

    await runSunset(makePrisma({ agencies }), stripe);
    expect(stripe.subscriptions.update).toHaveBeenCalledTimes(2);

    const second = await runSunset(makePrisma({ agencies }), stripe);

    expect(stripe.subscriptions.update).toHaveBeenCalledTimes(2);
    expect(second.ok).toBe(true);
    expect(second.results.map((r) => r.action)).toEqual(["already-ending", "already-ending"]);
  });

  it("А8: одит редът от втория пуск казва alreadyEnding: true", async () => {
    const stripe = makeStripe([makeSub("sub_1")]);
    const agencies = [agencyRow("ag_1", "sub_1")];
    await runSunset(makePrisma({ agencies }), stripe);
    const secondPrisma = makePrisma({ agencies });

    await runSunset(secondPrisma, stripe);

    const audits = auditWrites(secondPrisma);
    expect(audits).toHaveLength(1);
    expect(auditMetadata(audits[0])).toMatchObject({ subscriptionId: "sub_1", alreadyEnding: true });
  });
});

describe("А9: кодът никога не връща пари, не таксува и не отменя веднага", () => {
  it("А9: при смесен набор абонаменти няма refund, charge, payment intent, фактура или subscriptions.cancel", async () => {
    const prisma = makePrisma({
      agencies: [
        agencyRow("ag_1", "sub_1"),
        agencyRow("ag_2", "sub_2"),
        agencyRow("ag_3", "sub_3"),
        agencyRow("ag_4", "sub_4"),
      ],
    });
    const stripe = makeStripe([
      makeSub("sub_1"),
      makeSub("sub_2", { cancel_at_period_end: true }),
      makeSub("sub_3", { status: "canceled" }),
      makeSub("sub_4", { status: "past_due" }),
    ]);

    const result = await runSunset(prisma, stripe);

    expect(result.results).toHaveLength(4);
    expect(stripe.refunds.create).not.toHaveBeenCalled();
    expect(stripe.charges.create).not.toHaveBeenCalled();
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(stripe.invoices.pay).not.toHaveBeenCalled();
    expect(stripe.invoices.create).not.toHaveBeenCalled();
    expect(stripe.creditNotes.create).not.toHaveBeenCalled();
    expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
    expect(stripe.subscriptions.del).not.toHaveBeenCalled();
  });

  it("А9: всеки subscriptions.update носи само { cancel_at_period_end: true } — без cancel_at, без proration", async () => {
    const prisma = makePrisma({
      agencies: [agencyRow("ag_1", "sub_1"), agencyRow("ag_2", "sub_2")],
    });
    const stripe = makeStripe([makeSub("sub_1"), makeSub("sub_2", { status: "past_due" })]);

    await runSunset(prisma, stripe);

    expect(stripe.subscriptions.update).toHaveBeenCalledTimes(2);
    for (const call of stripe.subscriptions.update.mock.calls) {
      expect(call[1]).toEqual({ cancel_at_period_end: true });
    }
  });
});

describe("А: docker-entrypoint.sh пуска скрипта ПРЕДИ миграцията", () => {
  const entrypointPath = fileURLToPath(new URL("../../docker-entrypoint.sh", import.meta.url));
  // Само изпълнимите редове: коментарите в скрипта обясняват и цитират команди.
  const lines = readFileSync(entrypointPath, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  const sunsetAt = lines.findIndex((l) => l.includes("node scripts/agency-sunset.mjs"));
  const migrateAt = lines.findIndex((l) => l.includes("npx prisma migrate deploy"));

  it("А: entrypoint-ът пуска „node scripts/agency-sunset.mjs“", () => {
    expect(sunsetAt, "липсва ред node scripts/agency-sunset.mjs").toBeGreaterThanOrEqual(0);
  });

  it("А: „node scripts/agency-sunset.mjs“ стои преди „npx prisma migrate deploy“", () => {
    expect(migrateAt, "липсва ред npx prisma migrate deploy").toBeGreaterThanOrEqual(0);
    expect(sunsetAt, "липсва ред node scripts/agency-sunset.mjs").toBeGreaterThanOrEqual(0);
    expect(sunsetAt).toBeLessThan(migrateAt);
  });

  it("А7: провалът на скрипта спира контейнера — set -e е включен и редът не е заглушен с || true", () => {
    expect(sunsetAt, "липсва ред node scripts/agency-sunset.mjs").toBeGreaterThanOrEqual(0);
    expect(lines.indexOf("set -e")).toBeGreaterThanOrEqual(0);
    expect(lines.indexOf("set -e")).toBeLessThan(sunsetAt);
    expect(lines[sunsetAt]).not.toMatch(/\|\||;\s*true|\bif\b|!/);
  });
});
