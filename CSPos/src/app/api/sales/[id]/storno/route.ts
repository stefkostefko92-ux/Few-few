// Сторно по чл. 31 от Наредба Н-18: три допустими причини, сторно бон от ФУ с УНП на
// сторнираната продажба (Прил. № 29, т. 10), препратка към оригиналния бон.
// Стоката се връща в склада при операторска грешка и връщане/рекламация.
// Правата: управител или администратор.
//
// Ред (т. 2): резервация → сторно бон → запис → връщане по картата.
// • Резервацията е уникален ред, създаден ПРЕДИ печата: повторна/паралелна заявка получава
//   409, без втори сторно бон и без второ връщане на пари.
// • Връщането по картата е СЛЕД записа: провален запис не оставя върнати пари без следа.

import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { guard, jsonError, requireRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { getFiscalDriver } from "@/lib/fiscal";
import { fiscalNow, requireFiscalForStorno } from "@/lib/fiscal/link";
import { getTerminalDriver } from "@/lib/terminal";
import { recordStorno, stornoLockKey, stornoMoney, type StornoLock } from "@/lib/storno-record";
import type { FiscalResult } from "@/lib/fiscal/types";
import { toFiscalItem } from "@/lib/pricing";
import { getSetting, isDualDisplayActive } from "@/lib/settings";
import { UNITS, type StornoReasonKey } from "@/lib/constants";

const schema = z.object({
  reason: z.enum(["OPERATOR_ERROR", "RETURN", "TAX_BASE_CUT"]),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const s = await requireRole("MANAGER");
    const { id } = await ctx.params;
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) throw jsonError(400, "Невалидна причина за сторно.");
    const reason = parsed.data.reason as StornoReasonKey;

    const original = await prisma.sale.findUnique({
      where: { id },
      include: { items: { include: { product: true } }, stornoBy: true },
    });
    if (!original) throw jsonError(404, "Продажбата не е намерена.");
    if (original.status === "STORNO") throw jsonError(409, "Това вече е сторно документ.");
    if (original.stornoBy) throw jsonError(409, "Продажбата вече е сторнирана.");

    // срокът за операторска грешка: до 7-о число на следващия месец (чл. 31 Н-18)
    if (reason === "OPERATOR_ERROR") {
      const saleDate = new Date(original.createdAt);
      const deadline = new Date(saleDate.getFullYear(), saleDate.getMonth() + 1, 7, 23, 59, 59);
      if (new Date() > deadline) {
        throw jsonError(409, "Срокът за сторно при операторска грешка е изтекъл (до 7-о число на следващия месец).");
      }
    }

    const shift = await prisma.shift.findFirst({ where: { userId: s.userId, closedAt: null } });
    if (!shift) throw jsonError(409, "Няма отворена смяна.");
    // т. 8 и режим СУПТО (т. 4, т. 5): ФУ на живо, подписана компилация и сверен час — преди печата
    await requireFiscalForStorno();

    // резервация преди печата — Setting.key е първичен ключ, второто създаване пада с P2002
    const lockKey = stornoLockKey(original.id);
    const lockValue = (v: Omit<StornoLock, "by" | "reason">) => JSON.stringify({ by: s.userId, reason, ...v } satisfies StornoLock);
    try {
      await prisma.setting.create({
        data: { key: lockKey, value: lockValue({ at: new Date().toISOString(), state: "PRINTING" }) },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        throw jsonError(409, "Сторното на тази продажба вече е в ход или е направено.");
      }
      throw e;
    }

    const fiscalCfg = await getSetting("fiscal");
    const { cashCents: stornoCashCents, cardCents: stornoCardCents } = stornoMoney(original, reason);

    const fiscal = await getFiscalDriver();
    const releaseLock = () => prisma.setting.delete({ where: { key: lockKey } }).catch(() => undefined);
    // драйвер, който ХВЪРЛЯ вместо да върне ok:false: изходът е неизвестен (бонът може да е издаден)
    const receipt = await fiscal.printStorno({
      // УНП е номер на ПРОДАЖБАТА: сторно бонът носи УНП на сторнираната (т. 10)
      unp: fiscalCfg.suptoMode ? original.unp : null,
      operatorCode: s.operatorCode,
      operatorName: s.name,
      // същото представяне като при продажбата: заключена цена 1 × сума, MxN — отстъпка в сума
      items: original.items.map((it) =>
        toFiscalItem(
          {
            product: { ...it.product, name: it.nameSnapshot, vatGroup: it.vatGroup },
            qtyMilli: it.qtyMilli,
            lockedCents: it.priceLockedCents,
            unitCents: it.unitPriceCents,
            catalogCents: it.totalCents,
            discountPermille: it.discountPermille,
            discountCents: it.discountCents,
            totalCents: it.totalCents,
            vatRatePermille: it.vatRatePermille,
            vatCents: it.vatCents,
            promotionId: null,
          },
          UNITS[it.product.unit as keyof typeof UNITS]?.label ?? "бр."
        )
      ),
      payments: [
        ...(stornoCashCents > 0 ? [{ type: "CASH" as const, amountCents: stornoCashCents }] : []),
        ...(stornoCardCents > 0 ? [{ type: "CARD" as const, amountCents: stornoCardCents }] : []),
      ],
      totalCents: original.totalCents,
      changeCents: 0,
      dualDisplay: await isDualDisplayActive(),
      reason,
      originalReceiptNo: original.fiscalReceiptNo ?? String(original.number),
      originalReceiptDate: original.createdAt.toISOString(),
    }).catch((e: unknown): FiscalResult => ({ ok: false, uncertain: true, error: e instanceof Error ? e.message : String(e) }));
    if (!receipt.ok) {
      if (receipt.uncertain) {
        // F2 (#553): бонът може да е издаден — резервацията ОСТАВА (второ сторно е невъзможно),
        // картата не се връща; управителят решава по контролната лента (Сверка → висящи сторна)
        await audit(s.userId, "STORNO_FISCAL_UNCERTAIN", "Sale", id, { error: receipt.error }, { unp: original.unp });
        throw jsonError(504, `ФУ не потвърди сторно бона. Сторното на ${original.unp} чака сверка — проверете контролната лента.`);
      }
      // окончателен отказ: нищо не е отпечатано — резервацията се освобождава, може да се опита отново
      await releaseLock();
      await audit(s.userId, "STORNO_FISCAL_FAILED", "Sale", id, { error: receipt.error }, { unp: original.unp });
      throw jsonError(502, receipt.error ?? "Фискалното устройство отказа сторно бона.");
    }

    const at = await fiscalNow();
    let storno: Awaited<ReturnType<typeof recordStorno>>;
    try {
      storno = await recordStorno({
        original,
        shiftId: shift.id,
        userId: s.userId,
        reason,
        receipt: {
          receiptNumber: receipt.receiptNumber ?? null,
          deviceSerial: receipt.deviceSerial ?? original.fiscalDeviceSn ?? fiscalCfg.deviceSerial,
        },
        at,
        fromLockStates: ["PRINTING"],
      });
    } catch (e) {
      // сторно бонът е издаден (парите са изплатени), записът не успя: резервацията остава
      // (второ сторно е невъзможно) със състояние RECONCILE и номера на бона — за сверката
      await prisma.setting
        .update({
          where: { key: lockKey },
          data: { value: lockValue({ at: at.toISOString(), state: "RECONCILE", receiptNo: receipt.receiptNumber ?? null }) },
        })
        .catch(() => undefined);
      await audit(s.userId, "STORNO_RECORD_FAILED", "Sale", original.id, {
        reason,
        totalCents: original.totalCents,
        fiscalReceiptNo: receipt.receiptNumber ?? null,
        error: e instanceof Error ? e.message : String(e),
      }, { unp: original.unp }).catch(() => undefined);
      throw jsonError(500, `Сторно бонът е издаден, но записът не успя. Продажба ${original.unp} е маркирана за сверка — уведомете управителя.`);
    }

    await audit(
      s.userId,
      "STORNO",
      "Sale",
      storno.id,
      { originalId: original.id, reason, totalCents: original.totalCents, fiscalReceiptNo: receipt.receiptNumber },
      { unp: original.unp }
    );

    // връщане по картата — СЛЕД записа (не при намаление на основата)
    let cardRefunded = false;
    if (stornoCardCents > 0 && original.terminalRef) {
      const terminal = await getTerminalDriver();
      const refund = await terminal?.refund(stornoCardCents, original.terminalRef).catch(() => null);
      cardRefunded = !!refund?.ok;
      if (!cardRefunded) {
        await audit(
          s.userId,
          "STORNO_CARD_REFUND_FAILED",
          "Sale",
          storno.id,
          { cardCents: stornoCardCents, terminalRef: original.terminalRef },
          { unp: original.unp }
        );
      }
    }

    return Response.json(
      {
        storno,
        receiptText: receipt.receiptText ?? null,
        cardRefundManual: stornoCardCents > 0 && !cardRefunded,
      },
      { status: 201 }
    );
  });
}
