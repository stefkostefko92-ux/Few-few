// fiscalUncertain.test.ts — неизвестен изход от ФУ (вторият преглед на Касаджията, #553, F2).
// Таймаут или прекъсната връзка СЛЕД изпратена команда за затваряне ≠ отказ: бонът може да е
// издаден. Драйверът го казва (uncertain), а маршрутът оставя продажбата за сверка, без да
// връща картата. Отказ, при който командата не е стигнала до ФУ, остава окончателен.

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { ErpNetFiscalDriver } from "../fiscal/erpnet";
import { TremolFiscalDriver } from "../fiscal/tremol";
import { sentNothing } from "../fiscal/outcome";
import { sameFiscalDevice } from "../fiscal/readiness";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const receipt = {
  unp: null, operatorCode: 1, operatorName: "Мария", dualDisplay: false, totalCents: 199, changeCents: 0,
  items: [{ name: "Хляб", qtyMilli: 1000, unitLabel: "бр.", unitPriceCents: 199, vatGroup: "B" as const, discountPermille: 0, totalCents: 199 }],
  payments: [{ type: "CASH" as const, amountCents: 199 }],
};
const timeout = () => Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
const refused = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });

test("sentNothing: отказана връзка — нищо не е изпратено; таймаут — неизвестно", () => {
  assert.equal(sentNothing(refused()), true);
  assert.equal(sentNothing(Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } })), true);
  assert.equal(sentNothing(timeout()), false);
  assert.equal(sentNothing(new Error("socket hang up")), false);
});

test("ErpNet: таймаут при бона → uncertain", async () => {
  globalThis.fetch = (async () => { throw timeout(); }) as typeof fetch;
  const r = await new ErpNetFiscalDriver({ host: "127.0.0.1", port: 8001, printerId: "fp" }).printReceipt(receipt);
  assert.equal(r.ok, false);
  assert.equal(r.uncertain, true);
});

test("ErpNet: мостът не е пуснат (ECONNREFUSED) → окончателен отказ", async () => {
  globalThis.fetch = (async () => { throw refused(); }) as typeof fetch;
  const r = await new ErpNetFiscalDriver({ host: "127.0.0.1", port: 8001, printerId: "fp" }).printReceipt(receipt);
  assert.equal(r.ok, false);
  assert.ok(!r.uncertain);
});

test("ErpNet: ФУ отказа с грешка (отговор има) → окончателен отказ", async () => {
  globalThis.fetch = (async () => new Response(JSON.stringify({ ok: false, messages: [{ type: "error", text: "Няма хартия" }] }), { status: 200 })) as typeof fetch;
  const r = await new ErpNetFiscalDriver({ host: "127.0.0.1", port: 8001, printerId: "fp" }).printReceipt(receipt);
  assert.equal(r.ok, false);
  assert.ok(!r.uncertain);
});

/** ZFPLab по име на командата: функция → отговор или хвърля. */
function zfp(handlers: Record<string, () => Response>, calls: string[]) {
  globalThis.fetch = (async (url: string | URL) => {
    const name = new URL(String(url)).pathname.slice(1);
    calls.push(name);
    const h = handlers[name];
    return h ? h() : new Response('{"ok":true}', { status: 200 });
  }) as typeof fetch;
}

test("Tremol: таймаут при CloseReceipt → uncertain и без CancelReceipt", async () => {
  const calls: string[] = [];
  zfp({ CloseReceipt: () => { throw timeout(); } }, calls);
  const r = await new TremolFiscalDriver({ host: "127.0.0.1", port: 4444 }).printReceipt(receipt);
  assert.equal(r.ok, false);
  assert.equal(r.uncertain, true);
  assert.ok(!calls.includes("CancelReceipt"), "отворен-или-издаден бон не се анулира наслуки");
});

test("Tremol: ФУ отказа CloseReceipt с грешка → CancelReceipt и окончателен отказ", async () => {
  const calls: string[] = [];
  zfp({ CloseReceipt: () => new Response('{"error":"Payment not complete"}', { status: 200 }) }, calls);
  const r = await new TremolFiscalDriver({ host: "127.0.0.1", port: 4444 }).printReceipt(receipt);
  assert.equal(r.ok, false);
  assert.ok(!r.uncertain);
  assert.ok(calls.includes("CancelReceipt"));
});

test("Tremol: таймаут при продажба на ред (бонът не е затварян) → окончателен отказ", async () => {
  const calls: string[] = [];
  zfp({ SellPLUwithSpecifiedVAT: () => { throw timeout(); } }, calls);
  const r = await new TremolFiscalDriver({ host: "127.0.0.1", port: 4444 }).printReceipt(receipt);
  assert.equal(r.ok, false);
  assert.ok(!r.uncertain);
  assert.ok(!calls.includes("CloseReceipt"));
});

test("F4: УНП носи ИН на ФУ, което е на живо (т. 9)", () => {
  assert.equal(sameFiscalDevice("DT000009", "DT000009"), true);
  assert.equal(sameFiscalDevice("DT000009", "DT000010"), false);
  assert.equal(sameFiscalDevice("DT000009", ""), false);
});

test("ErpNet: отговор 200 без поле ok не е успех — при бона е неизвестен изход", async () => {
  globalThis.fetch = (async () => new Response(JSON.stringify({ receiptNumber: "1" }), { status: 200 })) as typeof fetch;
  const r = await new ErpNetFiscalDriver({ host: "127.0.0.1", port: 8001, printerId: "fp" }).printReceipt(receipt);
  assert.equal(r.ok, false, "без потвърждение от моста продажба не се записва");
  assert.equal(r.uncertain, true);
});

test("ErpNet: ok като низ (PROTOCOL.md: \"true\"/\"false\") — успех и окончателен отказ", async () => {
  const drv = new ErpNetFiscalDriver({ host: "127.0.0.1", port: 8001, printerId: "fp" });
  globalThis.fetch = (async () => new Response(JSON.stringify({ ok: "true", receiptNumber: "0000042", deviceSerialNumber: "DT000009" }), { status: 200 })) as typeof fetch;
  const good = await drv.printReceipt(receipt);
  assert.equal(good.ok, true);
  assert.equal(good.receiptNumber, "0000042");
  globalThis.fetch = (async () => new Response(JSON.stringify({ ok: "false", messages: [{ type: "error", text: "Няма хартия" }] }), { status: 200 })) as typeof fetch;
  const bad = await drv.printReceipt(receipt);
  assert.equal(bad.ok, false);
  assert.ok(!bad.uncertain, "изричен отказ не е неизвестен изход");
});
