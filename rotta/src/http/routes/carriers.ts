import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { addDays, romeDate } from '../../domain/deadlines.js';
import {
  MAX_PAYMENT_DAYS,
  REGULARITY_MONTHS,
  addMonths,
  dueWarnings,
} from '../../domain/payments.js';
import { dbDate, isoDate } from '../../domain/worktime/time.js';
import { audit } from '../../services/audit.js';
import { badRequest, conflict, conflictOnUnique, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Подизпълнителите и фактурите им (SPEC инв. 95): MANAGER+. Подизпълнител без разходи и фактури се трие (чл. 17
 * GDPR); с тях остава и се спира с `active`. Одитът е без сумите и бележките.
 */

const day = z.iso.date();
const text = (max: number) => z.string().trim().max(max);
const CarrierBody = z.strictObject({
  name: text(200).min(1),
  vatNumber: text(30).nullable().optional(),
  alboNumber: text(30).nullable().optional(),
  regularityCheckedOn: day.nullable().optional(),
  active: z.boolean().optional(),
});
const CarrierPatch = CarrierBody.partial();
/** Сумата е в INTEGER (CHECK): до 21 474 836,47 € с ДДС. */
const INT_MAX = 2_147_483_647;
const InvoiceBody = z.strictObject({
  number: text(40).min(1),
  issueDate: day,
  amountCents: z.number().int().min(1).max(INT_MAX),
  dueDate: day.optional(),
  paidOn: day.nullable().optional(),
  note: text(200).nullable().optional(),
});
const InvoicePatch = InvoiceBody.partial();

type CarrierRow = Prisma.CarrierGetPayload<object>;
const carrierView = (c: CarrierRow) => ({
  id: c.id,
  name: c.name,
  vatNumber: c.vatNumber,
  alboNumber: c.alboNumber,
  regularityCheckedOn: c.regularityCheckedOn ? isoDate(c.regularityCheckedOn) : null,
  /** До кой ден удостоверението покрива поръчка (ал. 4-bis): датата му + 3 месеца. */
  regularityValidUntil: c.regularityCheckedOn
    ? addMonths(isoDate(c.regularityCheckedOn), REGULARITY_MONTHS)
    : null,
  active: c.active,
});

type InvoiceRow = Prisma.CarrierInvoiceGetPayload<object>;
const invoiceView = (i: InvoiceRow) => {
  const issueDate = isoDate(i.issueDate);
  const dueDate = isoDate(i.dueDate);
  return {
    id: i.id,
    carrierId: i.carrierId,
    number: i.number,
    issueDate,
    amountCents: i.amountCents,
    dueDate,
    paidOn: i.paidOn ? isoDate(i.paidOn) : null,
    note: i.note,
    warnings: dueWarnings(issueDate, dueDate),
  };
};

/** Датите на фактурата: не в бъдещето, падежът и плащането не преди датата ѝ (CHECK в базата за падежа). */
function checkDates(
  today: string,
  d: { issueDate: string; dueDate: string; paidOn: string | null },
): void {
  if (d.issueDate > today || (d.paidOn !== null && d.paidOn > today)) {
    throw badRequest('FUTURE_DATE');
  }
  if (d.dueDate < d.issueDate) throw badRequest('DUE_BEFORE_ISSUE');
  if (d.paidOn !== null && d.paidOn < d.issueDate) throw badRequest('BEFORE_ISSUE');
}

const dateOrNull = (d: string | null | undefined) => (d ? dbDate(d) : null);

export function carrierRoutes(deps: AppDeps): Router {
  const r = Router();
  const MIN = requireRole('MANAGER');
  const today = () => romeDate(nowOf(deps));
  const duplicate = conflictOnUnique('DUPLICATE');

  const ownCarrier = async (companyId: string, id: string): Promise<CarrierRow> => {
    const c = await deps.db.carrier.findFirst({ where: { id, companyId } });
    if (!c) throw notFound();
    return c;
  };

  r.get('/carriers', MIN, async (_req, res) => {
    const rows = await deps.db.carrier.findMany({
      where: { companyId: companyOf(res) },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    });
    res.json({ carriers: rows.map(carrierView) });
  });

  r.post('/carriers', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const body = parse(CarrierBody, req.body);
    if (body.regularityCheckedOn && body.regularityCheckedOn > today()) {
      throw badRequest('FUTURE_DATE');
    }
    const userId = officeOf(res).userId;
    const row = await deps.db.$transaction(async (tx) => {
      const c = await tx.carrier.create({
        data: {
          companyId,
          name: body.name,
          vatNumber: body.vatNumber || null,
          alboNumber: body.alboNumber || null,
          regularityCheckedOn: dateOrNull(body.regularityCheckedOn),
          active: body.active ?? true,
        },
      });
      await audit(tx, {
        companyId,
        action: 'carrier.create',
        entity: 'Carrier',
        entityId: c.id,
        actorUserId: userId,
      });
      return c;
    });
    res.status(201).json({ carrier: carrierView(row) });
  });

  r.patch('/carriers/:id', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(CarrierPatch, req.body);
    if (body.regularityCheckedOn && body.regularityCheckedOn > today()) {
      throw badRequest('FUTURE_DATE');
    }
    const data: Prisma.CarrierUpdateManyMutationInput = {
      ...(body.name === undefined ? {} : { name: body.name }),
      ...(body.vatNumber === undefined ? {} : { vatNumber: body.vatNumber || null }),
      ...(body.alboNumber === undefined ? {} : { alboNumber: body.alboNumber || null }),
      ...(body.regularityCheckedOn === undefined
        ? {}
        : { regularityCheckedOn: dateOrNull(body.regularityCheckedOn) }),
      ...(body.active === undefined ? {} : { active: body.active }),
    };
    await deps.db.$transaction(async (tx) => {
      const { count } = await tx.carrier.updateMany({ where: { id, companyId }, data });
      if (count === 0) throw notFound();
      await audit(tx, {
        companyId,
        action: 'carrier.update',
        entity: 'Carrier',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { fields: Object.keys(data) },
      });
    });
    res.json({ carrier: carrierView(await ownCarrier(companyId, id)) });
  });

  r.delete('/carriers/:id', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await deps.db.$transaction(async (tx) => {
      // Заключването пази от нов разход или фактура между проверката и триенето.
      const [row] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT "id" FROM "Carrier" WHERE "id" = ${id}::uuid AND "companyId" = ${companyId}::uuid FOR UPDATE`;
      if (!row) throw notFound();
      const [costs, invoices] = await Promise.all([
        tx.tripCost.count({ where: { companyId, carrierId: id } }),
        tx.carrierInvoice.count({ where: { companyId, carrierId: id } }),
      ]);
      if (costs + invoices > 0) throw conflict('CARRIER_IN_USE');
      await tx.carrier.delete({ where: { id } });
      await audit(tx, {
        companyId,
        action: 'carrier.delete',
        entity: 'Carrier',
        entityId: id,
        actorUserId: officeOf(res).userId,
      });
    });
    res.json({ ok: true });
  });

  r.get('/carriers/:id/invoices', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const carrier = await ownCarrier(companyId, uuidParam(req));
    const rows = await deps.db.carrierInvoice.findMany({
      where: { companyId, carrierId: carrier.id },
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    res.json({ invoices: rows.map(invoiceView) });
  });

  r.post('/carriers/:id/invoices', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const carrier = await ownCarrier(companyId, uuidParam(req));
    const body = parse(InvoiceBody, req.body);
    // Падежът по подразбиране е законовият таван (чл. 83-bis, ал. 12).
    const dueDate = body.dueDate ?? addDays(body.issueDate, MAX_PAYMENT_DAYS);
    checkDates(today(), { issueDate: body.issueDate, dueDate, paidOn: body.paidOn ?? null });
    const userId = officeOf(res).userId;
    const row = await deps.db
      .$transaction(async (tx) => {
        const i = await tx.carrierInvoice.create({
          data: {
            companyId,
            carrierId: carrier.id,
            number: body.number,
            year: Number(body.issueDate.slice(0, 4)),
            issueDate: dbDate(body.issueDate),
            amountCents: body.amountCents,
            dueDate: dbDate(dueDate),
            paidOn: dateOrNull(body.paidOn),
            note: body.note || null,
            createdById: userId,
          },
        });
        await audit(tx, {
          companyId,
          action: 'carrier.invoice.add',
          entity: 'CarrierInvoice',
          entityId: i.id,
          actorUserId: userId,
          meta: { carrierId: carrier.id },
        });
        return i;
      })
      .catch(duplicate);
    res.status(201).json({ invoice: invoiceView(row) });
  });

  r.patch('/carrier-invoices/:id', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(InvoicePatch, req.body);
    const row = await deps.db
      .$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "CarrierInvoice" WHERE "id" = ${id}::uuid AND "companyId" = ${companyId}::uuid FOR UPDATE`;
        const found = await tx.carrierInvoice.findFirst({ where: { id, companyId } });
        if (!found) throw notFound();
        const issueDate = body.issueDate ?? isoDate(found.issueDate);
        const dueDate = body.dueDate ?? isoDate(found.dueDate);
        const paidOn =
          body.paidOn === undefined ? (found.paidOn ? isoDate(found.paidOn) : null) : body.paidOn;
        checkDates(today(), { issueDate, dueDate, paidOn });
        const updated = await tx.carrierInvoice.update({
          where: { id: found.id },
          data: {
            ...(body.number === undefined ? {} : { number: body.number }),
            ...(body.issueDate === undefined
              ? {}
              : { issueDate: dbDate(issueDate), year: Number(issueDate.slice(0, 4)) }),
            ...(body.amountCents === undefined ? {} : { amountCents: body.amountCents }),
            ...(body.dueDate === undefined ? {} : { dueDate: dbDate(dueDate) }),
            ...(body.paidOn === undefined ? {} : { paidOn: dateOrNull(paidOn) }),
            ...(body.note === undefined ? {} : { note: body.note || null }),
          },
        });
        await audit(tx, {
          companyId,
          action: 'carrier.invoice.update',
          entity: 'CarrierInvoice',
          entityId: id,
          actorUserId: officeOf(res).userId,
          meta: { fields: Object.keys(body) },
        });
        return updated;
      })
      .catch(duplicate);
    res.json({ invoice: invoiceView(row) });
  });

  r.delete('/carrier-invoices/:id', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await deps.db.$transaction(async (tx) => {
      const { count } = await tx.carrierInvoice.deleteMany({ where: { id, companyId } });
      if (count === 0) throw notFound();
      await audit(tx, {
        companyId,
        action: 'carrier.invoice.delete',
        entity: 'CarrierInvoice',
        entityId: id,
        actorUserId: officeOf(res).userId,
      });
    });
    res.json({ ok: true });
  });

  return r;
}
