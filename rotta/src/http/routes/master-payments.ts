import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { creditNoteDueOn, invoiceDueOn, moneyIn } from '../../billing/documents-due.js';
import { refundVatCents } from '../../billing/refund.js';
import { audit } from '../../services/audit.js';
import { Reauth } from '../../settings/schema.js';
import { badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { officeOf, requirePlatformAdmin } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Плащанията в мастър панела (SPEC инв. 66): „Da fatturare“, връщането (цялото или част) и кредитното известие
 * по чл. 115 ЗДДС, и споровете. Фактурата и известието се издават извън Rotta; тук се отбелязват.
 */

const InvoiceBody = z.strictObject({
  invoiceNumber: z.string().trim().min(1).max(40),
  invoiceDate: z.iso.date(),
});
const CreditNoteBody = z.strictObject({
  creditNoteNumber: z.string().trim().min(1).max(40),
  creditNoteDate: z.iso.date(),
});
const RefundBody = z
  .strictObject({
    reason: z.string().trim().min(3).max(200),
    /** Без сума — цялото плащане; частта по т. 7.1, б. b и т. 8.2 е от платеното с ДДС. */
    amountCents: z.number().int().min(1).max(100_000_000).optional(),
  })
  .extend(Reauth.shape);

export function masterPaymentRoutes(deps: AppDeps): Router {
  const r = Router();
  r.use('/master/billing', requirePlatformAdmin);

  r.get('/master/billing/payments', async (_req, res) => {
    const rows = await deps.db.payment.findMany({
      orderBy: { createdAt: 'desc' },
      take: 500,
      omit: { createdById: true },
    });
    res.json({
      payments: rows.map((p) => ({
        ...p,
        // Календарни дни в Рим (`YYYY-MM-DD`): фактурата и за върнато преди нея, известието — след фактурата.
        invoiceDue: invoiceDueOn(p),
        creditNoteDue: creditNoteDueOn(p),
      })),
    });
  });

  r.post('/master/billing/payments/:id/invoice', async (req, res) => {
    const id = uuidParam(req);
    const body = parse(InvoiceBody, req.body);
    const o = officeOf(res);
    const now = nowOf(deps);
    await deps.db.$transaction(async (tx) => {
      const p = await tx.payment.findUnique({
        where: { id },
        select: { status: true, reviewReason: true, companyId: true },
      });
      if (!p) throw notFound();
      if (!moneyIn(p) && p.status !== 'REFUNDED') throw conflict('NOT_PAID');
      await tx.payment.update({
        where: { id },
        data: {
          invoiceNumber: body.invoiceNumber,
          invoiceDate: new Date(`${body.invoiceDate}T00:00:00Z`),
          invoicedAt: now,
        },
      });
      await audit(tx, {
        companyId: p.companyId,
        action: 'master.billing.invoice',
        entity: 'Payment',
        entityId: id,
        actorUserId: o.userId,
        meta: { invoiceNumber: body.invoiceNumber, invoiceDate: body.invoiceDate },
      });
    });
    res.json({ ok: true });
  });

  /**
   * Връщането на парите е в Revolut; тук се отбелязва веднъж, със сумата и ДДС частта ѝ (за известието).
   * Периодът се решава с удължаването (инв. 65).
   */
  r.post('/master/billing/payments/:id/refunded', async (req, res) => {
    const id = uuidParam(req);
    const { reason, amountCents, password, totpCode } = parse(RefundBody, req.body);
    const o = officeOf(res);
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, password, totpCode, now);
    await deps.db.$transaction(async (tx) => {
      const p = await tx.payment.findUnique({
        where: { id },
        select: { companyId: true, vatCents: true, totalCents: true },
      });
      if (!p) throw notFound();
      const refundedCents = amountCents ?? p.totalCents;
      if (refundedCents > p.totalCents) throw badRequest('REFUND_TOO_HIGH');
      const refundedVatCents = refundVatCents(refundedCents, p.vatCents, p.totalCents);
      const done = await tx.payment.updateMany({
        // Само ако парите са дошли; вече върнато не се пренаписва.
        where: {
          id,
          OR: [{ status: 'COMPLETED' }, { status: 'TO_REVIEW', reviewReason: { not: 'UNREAD' } }],
        },
        data: { status: 'REFUNDED', refundedAt: now, refundedCents, refundedVatCents },
      });
      if (done.count !== 1) throw conflict('NOT_PAID');
      await audit(tx, {
        companyId: p.companyId,
        action: 'master.billing.refunded',
        entity: 'Payment',
        entityId: id,
        actorUserId: o.userId,
        meta: { reason, refundedCents, refundedVatCents },
      });
    });
    res.json({ ok: true });
  });

  /** Кредитното известие по връщането (чл. 115 ЗДДС) — само по плащане с фактура и само веднъж. */
  r.post('/master/billing/payments/:id/credit-note', async (req, res) => {
    const id = uuidParam(req);
    const body = parse(CreditNoteBody, req.body);
    const o = officeOf(res);
    const now = nowOf(deps);
    await deps.db.$transaction(async (tx) => {
      // Пише се веднъж: условният запис спира и втория клик, и две паралелни заявки.
      const done = await tx.payment.updateMany({
        where: { id, refundedAt: { not: null }, invoicedAt: { not: null }, creditNotedAt: null },
        data: {
          creditNoteNumber: body.creditNoteNumber,
          creditNoteDate: new Date(`${body.creditNoteDate}T00:00:00Z`),
          creditNotedAt: now,
        },
      });
      const p = await tx.payment.findUnique({
        where: { id },
        select: { companyId: true, refundedAt: true, invoicedAt: true },
      });
      if (!p) throw notFound();
      if (done.count !== 1) {
        if (!p.refundedAt) throw conflict('NOT_REFUNDED');
        if (!p.invoicedAt) throw conflict('NO_INVOICE');
        throw conflict('CREDIT_NOTE_EXISTS');
      }
      await audit(tx, {
        companyId: p.companyId,
        action: 'master.billing.credit_note',
        entity: 'Payment',
        entityId: id,
        actorUserId: o.userId,
        meta: { creditNoteNumber: body.creditNoteNumber, creditNoteDate: body.creditNoteDate },
      });
    });
    res.json({ ok: true });
  });

  r.get('/master/billing/disputes', async (_req, res) => {
    const rows = await deps.db.dispute.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        payment: {
          select: { id: true, companyName: true, totalCents: true, revolutOrderId: true },
        },
      },
    });
    res.json({ disputes: rows });
  });

  return r;
}
