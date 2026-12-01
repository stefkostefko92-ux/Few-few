// Сверка на прекъснати плащания (Прил. № 29, т. 2) — правилата и записът са в @/lib/reconcile
// (тествани с истинска база: reconcile.db.test.ts). Тук е само достъпът и формата на заявката.

import { z } from "zod";
import { prisma } from "@/lib/db";
import { guard, jsonError, requireRead, requireRole } from "@/lib/auth";
import { isStale, recordInterrupted, releaseInterrupted } from "@/lib/reconcile";
import { PRINTING_MARK, type PaymentIntent } from "@/lib/sale-draft";

export async function GET() {
  return guard(async () => {
    await requireRead("MANAGER");
    const drafts = await prisma.saleDraft.findMany({
      where: { state: { in: ["PAYING", "RECONCILE"] } },
      include: { user: { select: { name: true, operatorCode: true } }, lines: true },
      orderBy: { openedAt: "asc" },
    });
    return Response.json({
      drafts: drafts.map((d) => {
        const payment = d.paymentJson ? (JSON.parse(d.paymentJson) as PaymentIntent & { lines?: unknown }) : null;
        if (payment) delete payment.lines; // снимката остава на сървъра
        return {
          id: d.id,
          unp: d.unp,
          state: d.state,
          stale: isStale(d),
          printing: d.fiscalReceiptNo === PRINTING_MARK,
          openedAt: d.openedAt,
          payingAt: d.payingAt,
          operator: d.user,
          lines: d.lines.length,
          payment,
          fiscalReceiptNo: d.fiscalReceiptNo,
          terminalRef: d.terminalRef,
        };
      }),
    });
  });
}

const schema = z.discriminatedUnion("resolution", [
  z.object({ draftId: z.string().min(1), resolution: z.literal("record"), receiptNumber: z.string().trim().min(1).max(40).optional() }),
  z.object({ draftId: z.string().min(1), resolution: z.literal("release"), confirmNotPrinted: z.boolean().optional() }),
]);

export async function POST(req: Request) {
  return guard(async () => {
    const s = await requireRole("MANAGER");
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) throw jsonError(400, "Невалидно решение за сверка.");
    const body = parsed.data;
    if (body.resolution === "release") {
      return Response.json(await releaseInterrupted(body.draftId, s.userId, { confirmNotPrinted: body.confirmNotPrinted }));
    }
    const sale = await recordInterrupted(body.draftId, s.userId, { receiptNumber: body.receiptNumber });
    return Response.json({ sale }, { status: 201 });
  });
}
