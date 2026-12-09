import { Router } from 'express';
import { z } from 'zod';
import { romeDate } from '../../domain/deadlines.js';
import { amountDueCents, paymentStage, termsWarnings } from '../../domain/payments.js';
import { isoDate } from '../../domain/worktime/time.js';
import { addInvoicePayment, deleteInvoicePayment } from '../../invoicing/payments.js';
import { invoiceView } from '../../invoicing/view.js';
import { loadInvoice } from '../../invoicing/store.js';
import { audit } from '../../services/audit.js';
import { notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Плащанията по фактурите, условията на клиента, вземанията и задълженията (SPEC инв. 95): MANAGER+. Етапите са по
 * чл. 83-bis DL 112/2008 — сведение, не правен съвет.
 */

/** Сумите са в INTEGER; фактура над 21 474 836,47 € няма (CHECK на сумите). */
const INT_MAX = 2_147_483_647;
const PaymentBody = z.strictObject({
  paidOn: z.iso.date(),
  amountCents: z.number().int().min(1).max(INT_MAX),
  note: z.string().trim().max(200).nullable().optional(),
});
const TermsBody = z.strictObject({
  paymentDays: z.number().int().min(0).max(365).nullable(),
  paymentEndOfMonth: z.boolean(),
});
const MAX_ITEMS = 500;

interface OpenItem {
  id: string;
  number: string;
  party: string;
  issueDate: string;
  dueDate: string | null;
  outstandingCents: number;
  stage: ReturnType<typeof paymentStage>['stage'];
  daysFromIssue: number;
  daysOverdue: number;
}

/** Неплатеното с етапа му към днес в Рим. */
function openItem(
  base: Omit<OpenItem, 'stage' | 'daysFromIssue' | 'daysOverdue'>,
  today: string,
): OpenItem {
  return {
    ...base,
    ...paymentStage({ issueDate: base.issueDate, dueDate: base.dueDate, today }),
  };
}

export function receivableRoutes(deps: AppDeps): Router {
  const r = Router();
  const MIN = requireRole('MANAGER');

  const reply = async (companyId: string, id: string) => ({
    invoice: invoiceView(await loadInvoice(deps.db, companyId, id), null),
  });

  r.post('/invoices/:id/payments', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const invoiceId = uuidParam(req);
    const body = parse(PaymentBody, req.body);
    await addInvoicePayment(deps.db, {
      companyId,
      invoiceId,
      userId: officeOf(res).userId,
      paidOn: body.paidOn,
      amountCents: body.amountCents,
      note: body.note || null,
      today: romeDate(nowOf(deps)),
    });
    res.status(201).json(await reply(companyId, invoiceId));
  });

  r.delete('/invoices/:id/payments/:paymentId', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const invoiceId = uuidParam(req);
    await deleteInvoicePayment(deps.db, {
      companyId,
      invoiceId,
      paymentId: uuidParam(req, 'paymentId'),
      userId: officeOf(res).userId,
    });
    res.json(await reply(companyId, invoiceId));
  });

  r.put('/customers/:id/payment-terms', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(TermsBody, req.body);
    await deps.db.$transaction(async (tx) => {
      const { count } = await tx.customer.updateMany({ where: { id, companyId }, data: body });
      if (count === 0) throw notFound();
      await audit(tx, {
        companyId,
        action: 'customer.payment_terms',
        entity: 'Customer',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: body,
      });
    });
    res.json({ warnings: termsWarnings(body) });
  });

  r.get('/receivables', MIN, async (_req, res) => {
    const rows = await deps.db.invoice.findMany({
      where: { companyId: companyOf(res), status: 'ISSUED', paidAt: null },
      orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
      take: MAX_ITEMS + 1,
      select: {
        id: true,
        year: true,
        number: true,
        issueDate: true,
        dueDate: true,
        totalCents: true,
        taxableCents: true,
        splitPayment: true,
        snapshot: true,
        customer: { select: { name: true } },
        payments: { select: { amountCents: true } },
      },
    });
    const today = romeDate(nowOf(deps));
    const items = rows.slice(0, MAX_ITEMS).flatMap((i) => {
      const outstanding = amountDueCents(i) - i.payments.reduce((s, p) => s + p.amountCents, 0);
      if (outstanding <= 0) return [];
      // Страната към момента на издаването (snapshot), както в изгледа на фактурата.
      const snap = i.snapshot as { cessionario?: { name?: string } } | null;
      return [
        openItem(
          {
            id: i.id,
            number: `${i.number}/${i.year}`,
            party: snap?.cessionario?.name ?? i.customer?.name ?? '—',
            issueDate: isoDate(i.issueDate),
            dueDate: i.dueDate ? isoDate(i.dueDate) : null,
            outstandingCents: outstanding,
          },
          today,
        ),
      ];
    });
    // Над тавана списъкът казва, че е отрязан — най-новите не изчезват мълчаливо.
    res.json({ items, truncated: rows.length > MAX_ITEMS });
  });

  r.get('/payables', MIN, async (_req, res) => {
    const rows = await deps.db.carrierInvoice.findMany({
      where: { companyId: companyOf(res), paidOn: null },
      orderBy: [{ issueDate: 'asc' }, { createdAt: 'asc' }],
      take: MAX_ITEMS + 1,
      include: { carrier: { select: { name: true } } },
    });
    const today = romeDate(nowOf(deps));
    res.json({
      truncated: rows.length > MAX_ITEMS,
      items: rows.slice(0, MAX_ITEMS).map((i) =>
        openItem(
          {
            id: i.id,
            number: i.number,
            party: i.carrier.name,
            issueDate: isoDate(i.issueDate),
            dueDate: isoDate(i.dueDate),
            outstandingCents: i.amountCents,
          },
          today,
        ),
      ),
    });
  });

  return r;
}
