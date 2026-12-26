// reconcile.db.test.ts — сверката на прекъснати плащания с истинска SQLite база (временна).
//
// Прегледът на Касаджията (#553): ръчното „release“ на плащане, което още тече, даваше втори бон и
// двойно таксуване; „record“ пресмяташе цените наново и заседваше смяната; „release“ се допускаше
// и при RECONCILE. Инвариант: продажба без успешен бон не се записва, а бон не се печата два пъти.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "cspos-reconcile-"));
process.env.DATABASE_URL = `file:${join(dir, "test.db")}`;

let db: typeof import("../db");
let draft: typeof import("../sale-draft");
let rec: typeof import("../reconcile");
let userId = "";
let shiftId = "";
let productId = "";

before(async () => {
  execFileSync("npx", ["prisma", "db", "push", "--skip-generate", "--accept-data-loss"], {
    env: { ...process.env },
    stdio: "ignore",
  });
  db = await import("../db");
  draft = await import("../sale-draft");
  rec = await import("../reconcile");
  await (await import("../integrity")).ensureDbGuards();
  const u = await db.prisma.user.create({ data: { name: "Мария", operatorCode: 9, pinHash: "x", role: "CASHIER" } });
  userId = u.id;
  shiftId = (await db.prisma.shift.create({ data: { userId, openingCashCents: 0 } })).id;
  const cat = await db.prisma.category.create({ data: { name: "Хляб" } });
  productId = (await db.prisma.product.create({
    data: { plu: 201, name: "Хляб бял", categoryId: cat.id, vatGroup: "B", priceCents: 199 },
  })).id;
});

after(async () => {
  await db?.prisma.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

const op = () => ({ userId, operatorCode: 9, role: "CASHIER" as const, shiftId });
const intent = (total: number) => ({ type: "CARD" as const, paidCashDue: 0, paidCard: total, change: 0, totalCents: total });
const status = (code: number) => (e: unknown) => e instanceof Response && e.status === code;

/** Открита продажба с 2 × хляб, заключена за плащане; връща маркера на опита (payingAt). */
async function paying() {
  const d = await draft.openDraft(op(), "DT000009");
  await draft.syncDraft(d.id, op(), [{ uid: "l", productId, qtyMilli: 2000, discountPermille: 0 }]);
  assert.equal(await draft.lockDraftForPayment(d.id, userId, intent(398)), true);
  const row = await db.prisma.saleDraft.findUniqueOrThrow({ where: { id: d.id } });
  return { id: d.id, token: row.payingAt! };
}
/** Плащането „виси“ от 10 минути — сверката го вижда като прекъснато. */
const age = (id: string) =>
  db.prisma.saleDraft.update({ where: { id }, data: { payingAt: new Date(Date.now() - 10 * 60_000) } });

test("прагът за прекъснато плащане е над сбора на таймаутите (терминал 120 s + печат 45 s)", () => {
  assert.ok(rec.STALE_MS > 120_000 + 45_000, `STALE_MS = ${rec.STALE_MS}`);
});

test("печатът не тръгва, ако плащането е освободено междувременно (няма втори бон)", async () => {
  const p = await paying();
  await age(p.id);
  await rec.releaseInterrupted(p.id, userId, {});
  assert.equal((await db.prisma.saleDraft.findUniqueOrThrow({ where: { id: p.id } })).state, "OPEN");
  assert.equal(await draft.beginPrinting(p.id, p.token), false, "старата заявка не бива да печата");
});

test("стара заявка не освобождава НОВО плащане на същата продажба", async () => {
  const p = await paying();
  await age(p.id);
  await rec.releaseInterrupted(p.id, userId, {});
  assert.equal(await draft.lockDraftForPayment(p.id, userId, intent(398)), true, "ново плащане");
  await draft.releaseDraft(p.id, p.token); // catch-ът на старата заявка
  assert.equal((await db.prisma.saleDraft.findUniqueOrThrow({ where: { id: p.id } })).state, "PAYING");
});

test("release се отказва по време на печат — освен с потвърждение по контролната лента", async () => {
  const p = await paying();
  assert.equal(await draft.beginPrinting(p.id, p.token), true);
  await age(p.id);
  await assert.rejects(rec.releaseInterrupted(p.id, userId, {}), status(409));
  const r = await rec.releaseInterrupted(p.id, userId, { confirmNotPrinted: true });
  assert.equal(r.ok, true);
  assert.equal((await db.prisma.saleDraft.findUniqueOrThrow({ where: { id: p.id } })).state, "OPEN");
});

test("release се отказва при RECONCILE (бонът е издаден, записът не е успял)", async () => {
  const p = await paying();
  await draft.markReconcile(p.id, p.token);
  await age(p.id);
  await assert.rejects(rec.releaseInterrupted(p.id, userId, { confirmNotPrinted: true }), status(409));
});

test("release на плащане, което още тече (под прага), се отказва", async () => {
  const p = await paying();
  await assert.rejects(rec.releaseInterrupted(p.id, userId, {}), status(409));
});

test("record записва снимката на редовете от плащането, не днешните цени", async () => {
  const p = await paying();
  const locked = await db.prisma.saleDraft.findUniqueOrThrow({ where: { id: p.id }, include: { lines: true } });
  const { ctx } = await draft.pricingContext(null);
  const lines = await draft.priceLines(locked.lines, ctx);
  assert.equal(await draft.snapshotLines(p.id, p.token, lines), true);
  await draft.markPrinted(p.id, "0000077", "DT000009", p.token);
  await draft.markReconcile(p.id, p.token);
  await db.prisma.product.update({ where: { id: productId }, data: { priceCents: 299 } }); // цената се смени
  await age(p.id);
  const sale = await rec.recordInterrupted(p.id, userId, {});
  assert.equal(sale.totalCents, 398, "сумата е от бона");
  const items = await db.prisma.saleItem.findMany({ where: { saleId: sale.id } });
  assert.equal(items[0]!.unitPriceCents, 199, "единичната цена е от момента на плащането");
  assert.equal(sale.fiscalReceiptNo, "0000077");
  await db.prisma.product.update({ where: { id: productId }, data: { priceCents: 199 } });
});

// ── Вторият преглед на Касаджията (#553) ──────────────────────────────────────

test("F1: record се отказва, ако печат никога не е започвал (PAYING без маркер, със снимка)", async () => {
  const p = await paying();
  const locked = await db.prisma.saleDraft.findUniqueOrThrow({ where: { id: p.id }, include: { lines: true } });
  const { ctx } = await draft.pricingContext(null);
  assert.equal(await draft.snapshotLines(p.id, p.token, await draft.priceLines(locked.lines, ctx)), true);
  await age(p.id);
  await assert.rejects(rec.recordInterrupted(p.id, userId, { receiptNumber: "0000099" }), status(409));
  assert.equal(await db.prisma.sale.count({ where: { draftId: p.id } }), 0, "продажба без бон не се записва");
});

test("F2: неизвестен изход от ФУ оставя маркера „печата се“ — без автоматично освобождаване", async () => {
  const p = await paying();
  assert.equal(await draft.beginPrinting(p.id, p.token), true);
  assert.equal(await draft.settlePrintFailure(p.id, p.token, { uncertain: true }), "uncertain");
  await draft.releaseDraft(p.id, p.token); // catch-ът не бива да го отвори
  const row = await db.prisma.saleDraft.findUniqueOrThrow({ where: { id: p.id } });
  assert.equal(row.state, "PAYING");
  assert.equal(row.fiscalReceiptNo, draft.PRINTING_MARK);
});

test("F2: окончателен отказ от ФУ маха маркера и продажбата се връща за ново плащане", async () => {
  const p = await paying();
  assert.equal(await draft.beginPrinting(p.id, p.token), true);
  assert.equal(await draft.settlePrintFailure(p.id, p.token, { uncertain: false }), "refused");
  await draft.releaseDraft(p.id, p.token);
  assert.equal((await db.prisma.saleDraft.findUniqueOrThrow({ where: { id: p.id } })).state, "OPEN");
});

/** Приключена продажба (през сверката по снимка) — основа за сторно. */
async function completedSale(receiptNo: string) {
  const p = await paying();
  const locked = await db.prisma.saleDraft.findUniqueOrThrow({ where: { id: p.id }, include: { lines: true } });
  const { ctx } = await draft.pricingContext(null);
  await draft.snapshotLines(p.id, p.token, await draft.priceLines(locked.lines, ctx));
  await draft.markPrinted(p.id, receiptNo, "DT000009", p.token);
  await draft.markReconcile(p.id, p.token);
  await age(p.id);
  return rec.recordInterrupted(p.id, userId, {});
}
const lock = (saleId: string, state: string, minutesAgo: number, receiptNo: string | null = null) =>
  db.prisma.setting.upsert({
    where: { key: `stornoLock:${saleId}` },
    create: { key: `stornoLock:${saleId}`, value: JSON.stringify({ by: userId, at: new Date(Date.now() - minutesAgo * 60_000).toISOString(), state, receiptNo }) },
    update: { value: JSON.stringify({ by: userId, at: new Date(Date.now() - minutesAgo * 60_000).toISOString(), state, receiptNo }) },
  });

test("F3: висящото сторно се вижда в сверката", async () => {
  const sale = await completedSale("0000101");
  await lock(sale.id, "PRINTING", 10);
  const list = await rec.listStornoLocks();
  const item = list.find((l) => l.saleId === sale.id);
  assert.ok(item, "сторното липсва в списъка");
  assert.equal(item.state, "PRINTING");
  assert.equal(item.stale, true);
});

test("F3: „няма сторно бон“ освобождава само след потвърждение по лентата и само при PRINTING", async () => {
  const sale = await completedSale("0000102");
  await lock(sale.id, "PRINTING", 10);
  await assert.rejects(rec.releaseStornoLock(sale.id, userId, {}), status(409));
  await rec.releaseStornoLock(sale.id, userId, { confirmNotPrinted: true });
  assert.equal(await db.prisma.setting.findUnique({ where: { key: `stornoLock:${sale.id}` } }), null);

  await lock(sale.id, "RECONCILE", 10, "0000555");
  await assert.rejects(rec.releaseStornoLock(sale.id, userId, { confirmNotPrinted: true }), status(409));
});

test("F3: „сторно бонът е издаден“ записва сторното веднъж; прясна резервация чака", async () => {
  const sale = await completedSale("0000103");
  await lock(sale.id, "PRINTING", 1);
  await assert.rejects(rec.recordStornoLock(sale.id, userId, { receiptNumber: "0000556", reason: "OPERATOR_ERROR" }), status(409));
  await lock(sale.id, "RECONCILE", 10, "0000557");
  const r = await rec.recordStornoLock(sale.id, userId, { reason: "OPERATOR_ERROR" });
  const storno = await db.prisma.sale.findUniqueOrThrow({ where: { id: r.storno.id } });
  assert.equal(storno.status, "STORNO");
  assert.equal(storno.stornoOfId, sale.id);
  assert.equal(storno.fiscalReceiptNo, "0000557");
  assert.equal(JSON.parse((await db.prisma.setting.findUniqueOrThrow({ where: { key: `stornoLock:${sale.id}` } })).value).state, "DONE");
  await assert.rejects(rec.recordStornoLock(sale.id, userId, { reason: "OPERATOR_ERROR" }), status(409));
});

test("продажба не се записва в затворена смяна (празна задържана продажба от стара смяна)", async () => {
  const p = await paying();
  const old = await db.prisma.shift.create({ data: { userId, openingCashCents: 0, closedAt: new Date() } });
  await db.prisma.saleDraft.update({ where: { id: p.id }, data: { shiftId: old.id } });
  const locked = await db.prisma.saleDraft.findUniqueOrThrow({ where: { id: p.id }, include: { lines: true } });
  const { ctx } = await draft.pricingContext(null);
  const lines = await draft.priceLines(locked.lines, ctx);
  const { recordSale } = await import("../sale-record");
  const base = {
    draft: locked, lines, customerId: null, payment: intent(398),
    receipt: { receiptNumber: "0000200", deviceSerial: "DT000009" }, terminalRef: null,
    closedAt: new Date(), fromStates: ["PAYING"],
  };
  await assert.rejects(recordSale(base));
  const sale = await recordSale({ ...base, shiftId });
  assert.equal(sale.shiftId, shiftId, "записва се в отворената смяна на касиера");
});

// ── Третият преглед (#553) ───────────────────────────────────────────────────

test("R3-F1: сверката записва в отворената смяна на касиера, не в затворената смяна на откриването", async () => {
  const p = await paying();
  const old = await db.prisma.shift.create({ data: { userId, openingCashCents: 0, closedAt: new Date() } });
  await db.prisma.saleDraft.update({ where: { id: p.id }, data: { shiftId: old.id } });
  const locked = await db.prisma.saleDraft.findUniqueOrThrow({ where: { id: p.id }, include: { lines: true } });
  const { ctx } = await draft.pricingContext(null);
  await draft.snapshotLines(p.id, p.token, await draft.priceLines(locked.lines, ctx));
  await draft.markPrinted(p.id, "0000301", "DT000009", p.token);
  await draft.markReconcile(p.id, p.token);
  await age(p.id);
  const sale = await rec.recordInterrupted(p.id, userId, {});
  assert.equal(sale.shiftId, shiftId);
});

test("R3-F1: касиер без отворена смяна → 409 с ясен текст, не 500", async () => {
  const u2 = await db.prisma.user.create({ data: { name: "Петя", operatorCode: 19, pinHash: "x", role: "CASHIER" } });
  const sh = await db.prisma.shift.create({ data: { userId: u2.id, openingCashCents: 0 } });
  const op2 = { userId: u2.id, operatorCode: 19, role: "CASHIER" as const, shiftId: sh.id };
  const d = await draft.openDraft(op2, "DT000009");
  await draft.syncDraft(d.id, op2, [{ uid: "x", productId, qtyMilli: 1000, discountPermille: 0 }]);
  assert.equal(await draft.lockDraftForPayment(d.id, u2.id, intent(199)), true);
  const row = await db.prisma.saleDraft.findUniqueOrThrow({ where: { id: d.id }, include: { lines: true } });
  const { ctx } = await draft.pricingContext(null);
  await draft.snapshotLines(d.id, row.payingAt, await draft.priceLines(row.lines, ctx));
  await draft.markPrinted(d.id, "0000302", "DT000009", row.payingAt);
  await draft.markReconcile(d.id, row.payingAt);
  await db.prisma.shift.update({ where: { id: sh.id }, data: { closedAt: new Date() } });
  await age(d.id);
  await assert.rejects(rec.recordInterrupted(d.id, userId, {}), status(409));
});

test("R3: процес, спрял между заключването и снимката, не се записва с произволен номер", async () => {
  const p = await paying(); // заключено (v2), без снимка, без маркер
  await age(p.id);
  await assert.rejects(rec.recordInterrupted(p.id, userId, { receiptNumber: "0000303" }), status(409));
  assert.equal(await db.prisma.sale.count({ where: { draftId: p.id } }), 0);
});

test("R3-F3: markPrinted казва, ако плащането вече е освободено", async () => {
  const p = await paying();
  assert.equal(await draft.beginPrinting(p.id, p.token), true);
  assert.equal(await draft.markPrinted(p.id, "0000304", "DT000009", p.token), true);
  const q = await paying();
  await age(q.id);
  await rec.releaseInterrupted(q.id, userId, {});
  assert.equal(await draft.markPrinted(q.id, "0000305", "DT000009", q.token), false);
});
