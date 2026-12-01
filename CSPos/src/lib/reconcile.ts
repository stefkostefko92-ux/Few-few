// Сверка на прекъснати плащания (Прил. № 29, т. 2). Продажба остава „в плащане“, когато процесът
// спре по време на плащането или бонът е издаден, а записът не успее. Без сверка тя блокира
// закриването на смяната. Управителят решава според ФУ:
// • „record“ — бонът Е издаден: продажбата се записва от СНИМКАТА на редовете и плащането;
// • „release“ — бон НЯМА: продажбата се връща за ново плащане (картата — ръчно, ако е таксувана).
//
// Прегледът на Касаджията (#553):
// 1) прагът беше 2 мин, а законно плащане тече до ~165 s (терминал 120 s + печат 45 s) — release
//    в този прозорец даваше втори бон и двойно таксуване. Сега прагът е 5 мин, а печатът е условен
//    (beginPrinting): освободено плащане не печата;
// 2) „record“ пресмяташе цените наново (изтекла промоция, нова цена → 409 завинаги и смяната не се
//    затваря). Сега записва снимката от момента на плащането (snapshotLines);
// 3) „release“ се допускаше и при RECONCILE (бонът е издаден!). Сега само при PAYING.

import { prisma } from "./db";
import { jsonError } from "./auth";
import { audit } from "./audit";
import { fiscalNow } from "./fiscal/link";
import { recordSale } from "./sale-record";
import {
  NO_NUMBER_MARK,
  PRINTING_MARK,
  priceLines,
  pricingContext,
  type LineSnapshot,
  type PaymentIntent,
} from "./sale-draft";
import type { PricedLine } from "./pricing";

/** Над сбора на таймаутите след заключването (терминал 120 s + печат 45 s) плюс резерв. */
export const STALE_MS = 5 * 60 * 1000;

export function isStale(d: { state: string; payingAt: Date | null }, now = Date.now()): boolean {
  return d.state === "RECONCILE" || (d.state === "PAYING" && (!d.payingAt || now - d.payingAt.getTime() > STALE_MS));
}

type StoredPayment = PaymentIntent & { lines?: LineSnapshot[] };

/** „release“ — бон няма. С маркер „печата се“ само след потвърждение по контролната лента на ФУ. */
export async function releaseInterrupted(
  draftId: string,
  actorUserId: string,
  opts: { confirmNotPrinted?: boolean }
): Promise<{ ok: true; manualCardRefund: boolean }> {
  const draft = await prisma.saleDraft.findUnique({ where: { id: draftId } });
  if (!draft || !["PAYING", "RECONCILE"].includes(draft.state)) throw jsonError(404, "Няма прекъснато плащане с този номер.");
  if (draft.state === "RECONCILE") {
    throw jsonError(409, "За тази продажба има издаден бон — тя се записва, не се връща.");
  }
  if (!isStale(draft)) throw jsonError(409, "Плащането още тече — изчакайте пет минути.");
  if (draft.fiscalReceiptNo === PRINTING_MARK) {
    if (!opts.confirmNotPrinted) {
      throw jsonError(
        409,
        "Бонът е започнал да се печата. Проверете контролната лента на ФУ: има ли бон — запишете продажбата с номера му; няма ли — потвърдете, че бон няма."
      );
    }
  } else if (draft.fiscalReceiptNo) {
    throw jsonError(409, "За тази продажба има издаден бон — тя се записва, не се връща.");
  }
  const r = await prisma.saleDraft.updateMany({
    where: { id: draft.id, state: "PAYING", payingAt: draft.payingAt, fiscalReceiptNo: draft.fiscalReceiptNo },
    data: { state: "OPEN", payingAt: null, paymentJson: null, terminalRef: null, fiscalReceiptNo: null },
  });
  if (r.count !== 1) throw jsonError(409, "Състоянието на продажбата се промени — опреснете.");
  await audit(
    actorUserId,
    "SALE_RECONCILED",
    "SaleDraft",
    draft.id,
    { resolution: "release", cardChargedRef: draft.terminalRef, confirmedNotPrinted: draft.fiscalReceiptNo === PRINTING_MARK },
    { unp: draft.unp }
  );
  return { ok: true, manualCardRefund: Boolean(draft.terminalRef) };
}

/** Редовете от снимката — точно отпечатаните (без днешните цени, промоции и ДДС ставки). */
function fromSnapshot(lines: LineSnapshot[]): PricedLine[] {
  return lines.map((l) => ({ ...l, product: { ...l.product } }));
}

/** „record“ — бонът е издаден; номерът е от ФУ (запазен) или от управителя (контролната лента). */
export async function recordInterrupted(draftId: string, actorUserId: string, opts: { receiptNumber?: string }) {
  const draft = await prisma.saleDraft.findUnique({
    where: { id: draftId },
    include: { lines: { orderBy: { position: "asc" } } },
  });
  if (!draft || !["PAYING", "RECONCILE"].includes(draft.state)) throw jsonError(404, "Няма прекъснато плащане с този номер.");
  if (!isStale(draft)) throw jsonError(409, "Плащането още тече — изчакайте пет минути.");
  const stored = draft.fiscalReceiptNo;
  const receiptNumber = stored && stored !== NO_NUMBER_MARK && stored !== PRINTING_MARK ? stored : opts.receiptNumber;
  if (!receiptNumber) throw jsonError(400, "Въведете номера на издадения бон от контролната лента на ФУ.");
  if (!draft.paymentJson) throw jsonError(409, "Липсва записано плащане — продажбата не може да се приключи автоматично.");
  const payment = JSON.parse(draft.paymentJson) as StoredPayment;
  const { customer } = await pricingContext(draft.customerCard, new Date(), { lenient: true });

  let lines: PricedLine[];
  if (payment.lines?.length) {
    lines = fromSnapshot(payment.lines);
  } else {
    // стара продажба без снимка (отпреди #553) — пресмятане с днешните цени, сумата трябва да съвпада
    const { ctx } = await pricingContext(draft.customerCard, new Date(), { lenient: true });
    lines = await priceLines(draft.lines, ctx, { allowInactive: true });
  }
  const total = lines.reduce((a, l) => a + l.totalCents, 0);
  if (total !== payment.totalCents) {
    throw jsonError(409, "Сумата по редовете не съвпада със запазеното плащане — нужна е ръчна проверка.");
  }
  const { lines: _snapshot, ...intent } = payment;
  void _snapshot;
  const sale = await recordSale({
    draft,
    lines,
    customerId: customer?.id ?? null,
    payment: intent,
    receipt: { receiptNumber, deviceSerial: draft.fiscalDeviceSn ?? draft.fiscalSerial },
    terminalRef: draft.terminalRef,
    closedAt: await fiscalNow(),
    fromStates: ["PAYING", "RECONCILE"],
  });
  await audit(
    actorUserId,
    "SALE_RECONCILED",
    "Sale",
    sale.id,
    { resolution: "record", fiscalReceiptNo: receiptNumber, totalCents: total, operatorCode: draft.operatorCode, fromSnapshot: Boolean(payment.lines?.length) },
    { unp: draft.unp }
  );
  return sale;
}
