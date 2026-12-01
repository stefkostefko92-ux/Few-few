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
//
// Вторият преглед (#553):
// F1) „record“ приемаше продажба, за която печат никога не е започвал (PAYING без маркер) —
//     продажба без бон в базата и склада. Сега 409: без маркер бон няма.
// F3) висящото сторно (`stornoLock:<id>` в PRINTING/RECONCILE) нямаше път за сверка — продажбата
//     не можеше да се сторнира никога. Сега е в същия списък с „записано по бона“ / „няма бон“.

import { prisma } from "./db";
import { jsonError } from "./auth";
import { audit } from "./audit";
import { fiscalNow } from "./fiscal/link";
import { recordSale } from "./sale-record";
import { parseStornoLock, recordStorno, stornoLockKey, stornoMoney, type StornoLock } from "./storno-record";
import type { StornoReasonKey } from "./constants";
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

type StoredPayment = PaymentIntent & { lines?: LineSnapshot[]; v?: number };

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
  if (!draft.paymentJson) throw jsonError(409, "Липсва записано плащане — продажбата не може да се приключи автоматично.");
  const payment = JSON.parse(draft.paymentJson) as StoredPayment;
  // F1: по новия поток (v2) PAYING без маркер значи, че печатът не е започвал — бон няма. Гледа се
  // версията, не снимката: процес, спрял между заключването и снимката, също няма бон (R3, #553)
  const v2 = payment.v === 2 || Boolean(payment.lines?.length);
  if (draft.state === "PAYING" && draft.fiscalReceiptNo === null && v2) {
    throw jsonError(409, "Печатът на бона не е започвал — бон за тази продажба няма. Върнете я за ново плащане.");
  }
  if (v2 && !payment.lines?.length) {
    throw jsonError(409, "Липсва снимката на отпечатаните редове — продажбата се записва след ръчна проверка.");
  }
  const stored = draft.fiscalReceiptNo;
  const receiptNumber = stored && stored !== NO_NUMBER_MARK && stored !== PRINTING_MARK ? stored : opts.receiptNumber;
  if (!receiptNumber) throw jsonError(400, "Въведете номера на издадения бон от контролната лента на ФУ.");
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
  const { lines: _snapshot, v: _v, ...intent } = payment;
  void _snapshot;
  void _v;
  // R3-F1 (#553): в отворената смяна на касиера — смяната от откриването може да е затворена
  // (празна продажба, преживяла смяната); затворена смяна не приема продажби
  const shift = await prisma.shift.findFirst({ where: { userId: draft.userId, closedAt: null }, select: { id: true } });
  if (!shift) {
    const who = await prisma.user.findUnique({ where: { id: draft.userId }, select: { name: true } });
    throw jsonError(409, `${who?.name ?? "Касиерът"} няма отворена смяна — нека отвори смяна, после запишете продажбата.`);
  }
  const sale = await recordSale({
    draft,
    lines,
    customerId: customer?.id ?? null,
    payment: intent,
    receipt: { receiptNumber, deviceSerial: draft.fiscalDeviceSn ?? draft.fiscalSerial },
    terminalRef: draft.terminalRef,
    closedAt: await fiscalNow(),
    fromStates: ["PAYING", "RECONCILE"],
    shiftId: shift.id,
  }).catch((e: unknown) => {
    throw jsonError(409, e instanceof Error ? e.message : "Продажбата не можа да се запише.");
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

// ── Висящо сторно (F3) ────────────────────────────────────────────────────────

export interface PendingStorno {
  saleId: string;
  unp: string;
  state: "PRINTING" | "RECONCILE";
  stale: boolean;
  at: string;
  reason: StornoReasonKey | null;
  receiptNo: string | null;
  totalCents: number;
  cardCents: number;
}

function stornoStale(lock: StornoLock, now = Date.now()): boolean {
  if (lock.state === "RECONCILE") return true;
  const t = Date.parse(lock.at);
  return Number.isNaN(t) || now - t > STALE_MS;
}

/** Резервациите на сторно, които не са стигнали до DONE (сторно бонът се печата или чака запис). */
export async function listStornoLocks(): Promise<PendingStorno[]> {
  const rows = await prisma.setting.findMany({ where: { key: { startsWith: "stornoLock:" } } });
  const out: PendingStorno[] = [];
  for (const r of rows) {
    const lock = parseStornoLock(r.value);
    if (!lock || lock.state === "DONE") continue;
    const saleId = r.key.slice("stornoLock:".length);
    const sale = await prisma.sale.findUnique({ where: { id: saleId }, select: { unp: true, totalCents: true, cashCents: true, cardCents: true } });
    if (!sale) continue;
    const reason = lock.reason ?? null;
    out.push({
      saleId,
      unp: sale.unp,
      state: lock.state,
      stale: stornoStale(lock),
      at: lock.at,
      reason,
      receiptNo: lock.receiptNo ?? null,
      totalCents: sale.totalCents,
      cardCents: reason ? stornoMoney(sale, reason).cardCents : sale.cardCents,
    });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

async function readStornoLock(saleId: string): Promise<{ lock: StornoLock; raw: string }> {
  const row = await prisma.setting.findUnique({ where: { key: stornoLockKey(saleId) } });
  const lock = row ? parseStornoLock(row.value) : null;
  if (!row || !lock) throw jsonError(404, "Няма висящо сторно за тази продажба.");
  if (lock.state === "DONE") throw jsonError(409, "Сторното на тази продажба вече е записано.");
  return { lock, raw: row.value };
}

/** „Няма сторно бон“ — само при PRINTING, след прага и с потвърждение по контролната лента. */
export async function releaseStornoLock(saleId: string, actorUserId: string, opts: { confirmNotPrinted?: boolean }) {
  const { lock, raw } = await readStornoLock(saleId);
  if (lock.state === "RECONCILE") throw jsonError(409, "Сторно бонът е издаден — сторното се записва, не се освобождава.");
  if (!stornoStale(lock)) throw jsonError(409, "Сторното още тече — изчакайте пет минути.");
  if (!opts.confirmNotPrinted) {
    throw jsonError(409, "Проверете контролната лента на ФУ: има ли сторно бон — запишете го с номера му; няма ли — потвърдете, че бон няма.");
  }
  // условно по стойността: паралелна сверка или запис не се губят
  const r = await prisma.setting.deleteMany({ where: { key: stornoLockKey(saleId), value: raw } });
  if (r.count !== 1) throw jsonError(409, "Състоянието на сторното се промени — опреснете.");
  const sale = await prisma.sale.findUnique({ where: { id: saleId }, select: { unp: true } });
  await audit(actorUserId, "SALE_RECONCILED", "Sale", saleId, { resolution: "storno-release", confirmedNotPrinted: true }, { unp: sale?.unp ?? null });
  return { ok: true as const };
}

/** „Сторно бонът е издаден“ — записът по номера от ФУ (резервацията) или от контролната лента. */
export async function recordStornoLock(
  saleId: string,
  actorUserId: string,
  opts: { receiptNumber?: string; reason?: StornoReasonKey }
) {
  const { lock } = await readStornoLock(saleId);
  if (!stornoStale(lock)) throw jsonError(409, "Сторното още тече — изчакайте пет минути.");
  const receiptNumber = lock.receiptNo ?? opts.receiptNumber;
  if (!receiptNumber) throw jsonError(400, "Въведете номера на сторно бона от контролната лента на ФУ.");
  const reason = lock.reason ?? opts.reason;
  if (!reason) throw jsonError(400, "Изберете причината за сторно (както е на бона).");
  const original = await prisma.sale.findUnique({
    where: { id: saleId },
    include: { items: { include: { product: true } }, stornoBy: true },
  });
  if (!original) throw jsonError(404, "Продажбата не е намерена.");
  if (original.stornoBy) throw jsonError(409, "Продажбата вече е сторнирана.");
  const shift = await prisma.shift.findFirst({ where: { userId: actorUserId, closedAt: null } });
  if (!shift) throw jsonError(409, "Няма отворена смяна — отворете смяна, за да запишете сторното.");
  const { stornoBy: _done, ...sale } = original;
  void _done;
  let storno: Awaited<ReturnType<typeof recordStorno>>;
  try {
    storno = await recordStorno({
      original: sale,
      shiftId: shift.id,
      userId: actorUserId,
      reason,
      receipt: { receiptNumber, deviceSerial: original.fiscalDeviceSn },
      at: await fiscalNow(),
      fromLockStates: ["PRINTING", "RECONCILE"],
    });
  } catch (e) {
    throw jsonError(409, e instanceof Error ? e.message : "Сторното не можа да се запише.");
  }
  const { cardCents } = stornoMoney(original, reason);
  await audit(
    actorUserId,
    "SALE_RECONCILED",
    "Sale",
    storno.id,
    { resolution: "storno-record", originalId: saleId, reason, fiscalReceiptNo: receiptNumber, totalCents: original.totalCents },
    { unp: original.unp }
  );
  // при сверка картата не се връща автоматично — управителят я връща от терминала
  return { storno, manualCardRefund: cardCents > 0 && Boolean(original.terminalRef) };
}
