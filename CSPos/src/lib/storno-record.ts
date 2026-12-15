// Записът на сторно (чл. 31 Н-18) — един път за маршрута на сторното и за сверката на висящо
// сторно (вторият преглед на Касаджията, #553, F3). Сторно документът, складът, вересията и
// резервацията (`stornoLock:<id>` → DONE) са в ЕДНА транзакция; резервацията е условие в нея.

import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { eurCentsToBgnCents } from "./money";
import { nextSaleNumber } from "./counters";
import type { StornoReasonKey } from "./constants";

export const stornoLockKey = (saleId: string) => `stornoLock:${saleId}`;

/** Резервацията на сторно: създава се ПРЕДИ печата, за да няма втори сторно бон. */
export interface StornoLock {
  by: string;
  at: string;
  /** PRINTING — бонът се печата или изходът е неизвестен; RECONCILE — бонът е издаден, записът не е. */
  state: "PRINTING" | "RECONCILE" | "DONE";
  reason?: StornoReasonKey;
  receiptNo?: string | null;
  stornoId?: string;
}

export function parseStornoLock(value: string): StornoLock | null {
  try {
    const v = JSON.parse(value) as StornoLock;
    return v && typeof v.state === "string" ? v : null;
  } catch {
    return null;
  }
}

export type StornoOriginal = Prisma.SaleGetPayload<{ include: { items: { include: { product: true } } } }>;

/** При намаление на данъчната основа реално НЕ излизат пари от касата. */
export function stornoMoney(original: Pick<StornoOriginal, "cashCents" | "cardCents">, reason: StornoReasonKey) {
  const noCashMove = reason === "TAX_BASE_CUT";
  return { cashCents: noCashMove ? 0 : original.cashCents, cardCents: noCashMove ? 0 : original.cardCents };
}

export interface RecordStornoInput {
  original: StornoOriginal;
  shiftId: string;
  userId: string;
  reason: StornoReasonKey;
  receipt: { receiptNumber: string | null; deviceSerial: string | null };
  at: Date;
  /** От кое състояние на резервацията се записва (PRINTING от маршрута; PRINTING/RECONCILE при сверка). */
  fromLockStates: StornoLock["state"][];
}

export async function recordStorno(input: RecordStornoInput) {
  const { original, reason, receipt, at } = input;
  const lockKey = stornoLockKey(original.id);
  const { cashCents, cardCents } = stornoMoney(original, reason);
  const returnStock = reason !== "TAX_BASE_CUT";
  const number = await nextSaleNumber();

  return prisma.$transaction(async (tx) => {
    const row = await tx.setting.findUnique({ where: { key: lockKey } });
    const lock = row ? parseStornoLock(row.value) : null;
    if (!lock || !input.fromLockStates.includes(lock.state)) {
      throw new Error("Резервацията на сторното смени състоянието си — опреснете.");
    }
    const created = await tx.sale.create({
      data: {
        // УНП е на продажбата; редът на сторно документа пази препратка, не нов УНП (т. 9)
        unp: `СТОРНО-${original.unp}`,
        number,
        status: "STORNO",
        shiftId: input.shiftId,
        userId: input.userId,
        customerId: original.customerId,
        storeCode: original.storeCode,
        workplaceCode: original.workplaceCode,
        openedAt: at,
        subtotalCents: original.subtotalCents,
        discountCents: original.discountCents,
        totalCents: original.totalCents,
        totalBgnCents: eurCentsToBgnCents(original.totalCents),
        paymentType: original.paymentType,
        cashCents,
        cardCents,
        terminalRef: original.terminalRef,
        fiscalReceiptNo: receipt.receiptNumber,
        fiscalDeviceSn: receipt.deviceSerial,
        stornoOfId: original.id,
        stornoReason: reason,
        createdAt: at,
        items: {
          create: original.items.map((it) => ({
            productId: it.productId,
            pluSnapshot: it.pluSnapshot || it.product.plu,
            nameSnapshot: it.nameSnapshot,
            unitPriceCents: it.unitPriceCents,
            qtyMilli: it.qtyMilli,
            vatGroup: it.vatGroup,
            vatRatePermille: it.vatRatePermille,
            discountPermille: it.discountPermille,
            discountCents: it.discountCents,
            priceLockedCents: it.priceLockedCents,
            totalCents: it.totalCents,
            vatCents: it.vatCents,
          })),
        },
      },
    });
    if (original.paymentType === "CREDIT" && original.customerId) {
      await tx.customer.update({
        where: { id: original.customerId },
        data: { balanceCents: { decrement: original.totalCents } },
      });
    }
    if (returnStock) {
      for (const it of original.items) {
        await tx.product.update({ where: { id: it.productId }, data: { stockMilli: { increment: it.qtyMilli } } });
        await tx.stockMovement.create({
          data: { productId: it.productId, type: "STORNO", qtyMilliDelta: it.qtyMilli, refId: created.id },
        });
      }
    }
    const done: StornoLock = { by: input.userId, at: at.toISOString(), state: "DONE", reason, stornoId: created.id };
    await tx.setting.update({ where: { key: lockKey }, data: { value: JSON.stringify(done) } });
    return created;
  });
}
