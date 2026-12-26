import { Router } from 'express';
import { z } from 'zod';
import { centsSchema } from '../../domain/money.js';
import { SDI_MANAGED, locksManualMark } from '../../domain/sdi.js';
import type { Cedente, Cessionario } from '../../invoicing/fatturapa.js';
import { fuelQuotaOf } from '../../invoicing/fuel-quota.js';
import { courtesyPdf } from '../../invoicing/pdf.js';
import { FUEL_CLASSES } from '../../domain/fuel-class.js';
import { fuelPreview } from '../../invoicing/fuel-store.js';
import { createFromTrips } from '../../invoicing/create.js';
import { issueInvoice, loadInvoice, saveDraft } from '../../invoicing/store.js';
import { invoiceInclude, invoiceView } from '../../invoicing/view.js';
import { VAT_REGIME_KEYS } from '../../invoicing/vat.js';
import { audit } from '../../services/audit.js';
import { conflict, notFound, parse, uuidParam, conflictOnUnique } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import type { AppDeps } from '../deps.js';

/**
 * Фактурите FatturaPA (SPEC инв. 71): MANAGER+ чете и пише. Изпращането към SdI е отделно — през посредника на
 * фирмата, с нейния ключ (`routes/sdi.ts`, инв. 106).
 */

const day = z.iso.date();
const CreateBody = z.strictObject({
  customerId: z.uuid(),
  tripIds: z
    .array(z.uuid())
    .min(1)
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length),
  issueDate: day.optional(),
});
const LineBody = z.strictObject({
  tripId: z.uuid().nullable().optional(),
  description: z.string().trim().min(1).max(1000),
  quantity: z.number().int().min(1).max(100_000),
  unitPriceCents: centsSchema,
  regime: z
    .enum(VAT_REGIME_KEYS as [string, ...string[]])
    .transform((v) => v as (typeof VAT_REGIME_KEYS)[number]),
  // Класът тегло за дела на горивото (SPEC инв. 90) — има смисъл само за ред с курс.
  fuelClass: z.enum(FUEL_CLASSES).nullable().optional(),
});
/** Сумите се пазят в INTEGER — редът и общото под 50 000 € × 100 000 не бива да препълнят (ревюто от 02.12.2026). */
const INT_MAX = 2_147_483_647;
const DraftBody = z.strictObject({
  issueDate: day,
  dueDate: day.nullable().optional(),
  paymentMethod: z
    .string()
    .regex(/^MP([01][0-9]|2[0-3])$/)
    .nullable()
    .optional(),
  bollo: z.boolean().optional(),
  splitPayment: z.boolean().optional(),
  causale: z.string().trim().max(200).nullable().optional(),
  lines: z
    .array(LineBody)
    .max(200)
    .refine(
      (ls) =>
        new Set(ls.flatMap((l) => (l.tripId ? [l.tripId] : []))).size ===
        ls.filter((l) => l.tripId).length,
      { message: 'DUPLICATE_TRIP' },
    )
    .refine((ls) => ls.reduce((n, l) => n + l.quantity * l.unitPriceCents, 0) * 1.22 < INT_MAX, {
      message: 'TOO_LARGE',
    }),
});
/** „Платена“ идва само от плащанията (SPEC инв. 95) — `paid` вече е непознато поле → 400. */
const StatusBody = z.strictObject({ sent: z.boolean() });
const YearQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100) });

/** Два паралелни записа за един курс: уникалният tripId е „вече фактуриран“, не 500. */
const tripTaken = conflictOnUnique('TRIP_INVOICED');

export function invoiceRoutes(deps: AppDeps): Router {
  const r = Router();
  const MIN = requireRole('MANAGER');

  r.get('/invoices', MIN, async (req, res) => {
    const { year } = parse(YearQuery, req.query);
    const companyId = companyOf(res);
    const from = new Date(`${year}-01-01T00:00:00Z`);
    const to = new Date(`${year + 1}-01-01T00:00:00Z`);
    const rows = await deps.db.invoice.findMany({
      where: { companyId, issueDate: { gte: from, lt: to } },
      include: invoiceInclude,
      orderBy: [{ issueDate: 'desc' }, { number: 'desc' }],
    });
    res.json({ invoices: rows.map((i) => invoiceView(i, null)) });
  });

  /** Курсовете на възложителя, които още чакат фактура (с цена). */
  r.get('/invoices/billable', MIN, async (req, res) => {
    const { customerId } = parse(z.object({ customerId: z.uuid() }), req.query);
    const trips = await deps.db.trip.findMany({
      where: {
        companyId: companyOf(res),
        customerId,
        priceCents: { not: null },
        invoiceLine: null,
      },
      orderBy: { date: 'asc' },
      select: { id: true, date: true, reference: true, priceCents: true, status: true },
      take: 500,
    });
    res.json({
      trips: trips.map((t) => ({ ...t, date: t.date.toISOString().slice(0, 10) })),
    });
  });

  /** Една фактура; за черновата — и делът на горивото на всеки ред, сметнат сега (SPEC инв. 90). */
  const reply = async (companyId: string, id: string) => {
    const inv = await loadInvoice(deps.db, companyId, id);
    const company = await deps.db.company.findUniqueOrThrow({ where: { id: companyId } });
    const preview = inv.status === 'DRAFT' ? await fuelPreview(deps.db, inv) : undefined;
    return { invoice: invoiceView(inv, company, preview) };
  };

  r.get('/invoices/:id', MIN, async (req, res) => {
    res.json(await reply(companyOf(res), uuidParam(req)));
  });

  r.post('/invoices', MIN, async (req, res) => {
    const body = parse(CreateBody, req.body);
    const companyId = companyOf(res);
    const id = await deps.db
      .$transaction((tx) =>
        createFromTrips(tx, { ...body, companyId, userId: officeOf(res).userId }),
      )
      .catch(tripTaken);
    res.status(201).json(await reply(companyId, id));
  });

  r.put('/invoices/:id', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(DraftBody, req.body);
    await deps.db
      .$transaction((tx) => saveDraft(tx, { ...body, id, companyId, userId: officeOf(res).userId }))
      .catch(tripTaken);
    res.json(await reply(companyId, id));
  });

  r.delete('/invoices/:id', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await deps.db.$transaction(async (tx) => {
      const inv = await loadInvoice(tx, companyId, id);
      if (inv.status !== 'DRAFT') throw conflict('NOT_DRAFT');
      await tx.invoice.delete({ where: { id } });
      await audit(tx, {
        companyId,
        action: 'invoice.delete',
        entity: 'Invoice',
        entityId: id,
        actorUserId: officeOf(res).userId,
      });
    });
    res.json({ ok: true });
  });

  r.post('/invoices/:id/issue', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await deps.db.$transaction(
      (tx) => issueInvoice(tx, { companyId, id, userId: officeOf(res).userId, now: new Date() }),
      { isolationLevel: 'ReadCommitted' },
    );
    res.json(await reply(companyId, id));
  });

  r.post('/invoices/:id/status', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(StatusBody, req.body);
    await deps.db.$transaction(async (tx) => {
      // Заключено като при изпращането към SdI: отметката и новият опит не се разминават (SPEC инв. 106).
      await tx.$queryRaw`SELECT 1 FROM "Invoice" WHERE "id" = ${id}::uuid AND "companyId" = ${companyId}::uuid FOR UPDATE`;
      const inv = await loadInvoice(tx, companyId, id);
      if (inv.status !== 'ISSUED') throw conflict('NOT_ISSUED');
      // Опит през SdI в ход или със стигнал резултат: датата идва от SdI, ръчната отметка не я пипа.
      // `SENT` със спряна проверка не заключва: човекът записва видяното в Invoicetronic.
      const subs = await tx.sdiSubmission.findMany({
        where: { invoiceId: id, status: { in: [...SDI_MANAGED] } },
        select: { status: true, nextAttemptAt: true },
      });
      if (subs.some(locksManualMark)) throw conflict('SDI_MANAGED');
      const now = new Date();
      await tx.invoice.update({
        where: { id },
        data: { sentAt: body.sent ? (inv.sentAt ?? now) : null },
      });
      await audit(tx, {
        companyId,
        action: 'invoice.status',
        entity: 'Invoice',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: body,
      });
    });
    res.json(await reply(companyId, id));
  });

  r.get('/invoices/:id/fatturapa.xml', MIN, async (req, res) => {
    const inv = await loadInvoice(deps.db, companyOf(res), uuidParam(req));
    if (inv.status !== 'ISSUED' || !inv.xml || !inv.fileName) throw notFound();
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename="${inv.fileName}"`);
    res.type('application/xml').send(inv.xml);
  });

  r.get('/invoices/:id/pdf', MIN, async (req, res) => {
    const inv = await loadInvoice(deps.db, companyOf(res), uuidParam(req));
    const snap = inv.snapshot as { cedente: Cedente; cessionario: Cessionario } | null;
    if (inv.status !== 'ISSUED' || !snap || !inv.number || !inv.year) throw notFound();
    const pdf = await courtesyPdf({
      number: `${inv.number}/${inv.year}`,
      date: inv.issueDate.toISOString().slice(0, 10),
      dueDate: inv.dueDate?.toISOString().slice(0, 10) ?? null,
      bollo: inv.bollo,
      causale: inv.causale,
      cedente: snap.cedente,
      cessionario: snap.cessionario,
      lines: inv.lines.map((l) => ({ ...l, fuel: fuelQuotaOf(l) })),
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="fattura-${inv.number}-${inv.year}.pdf"`,
    );
    res.type('application/pdf').send(pdf);
  });

  return r;
}
