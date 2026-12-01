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
