import { Router } from 'express';
import { z } from 'zod';
import { romeDate } from '../../domain/deadlines.js';
import {
  MAX_PALLETS,
  MAX_VOUCHER_PAID_CENTS,
  PALLET_TYPES,
  voucherDueOn,
} from '../../domain/pallets.js';
import { optText } from '../../domain/registry-schemas.js';
import {
  auditVoucher,
  lockVoucher,
  nextVoucherSeq,
  obligorOf,
  valueRows,
  voucherView,
} from '../../services/pallets.js';
import { palletVoucherPdf } from '../../documents/pallet-pdf.js';
import { HttpError, badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps, type Tx } from '../deps.js';
import { holdModule, moduleOn } from '../../services/modules.js';

/**
 * Ваучерите за палети (SPEC инв. 100, чл. 17-ter DL 21/2022): издаване (ISSUED) и получени (RECEIVED), връщане,
 * искане, плащане и анулиране. Ваучер не се трие и данните му не се редактират.
 */

const day = z.iso.date();
const text = (max: number) => z.string().trim().min(1).max(max);
const Common = {
  issuedOn: day,
  palletType: z.enum(PALLET_TYPES),
  palletTypeName: optText(40),
  quantity: z.number().int().min(1).max(MAX_PALLETS),
  quality: optText(40),
  customerId: z.uuid().nullable().optional(),
  stopId: z.uuid().nullable().optional(),
};
const CreateBody = z.discriminatedUnion('direction', [
  z.strictObject({
    direction: z.literal('ISSUED'),
    ...Common,
    beneficiaryName: text(200),
    beneficiaryTaxId: text(32),
  }),
  z.strictObject({
    direction: z.literal('RECEIVED'),
    ...Common,
    number: optText(40),
    obligorName: optText(200),
    obligorTaxId: optText(32),
    obligorEmail: optText(200),
    beneficiaryName: optText(200),
    beneficiaryTaxId: optText(32),
  }),
]);
const ReturnBody = z.strictObject({ quantity: z.number().int().min(1).max(MAX_PALLETS) });
const RequestBody = z.strictObject({ requestedOn: day });
const PayBody = z.strictObject({
  cents: z.number().int().min(0).max(MAX_VOUCHER_PAID_CENTS),
  paidOn: day,
});
const CancelBody = z.strictObject({ reason: text(300) });
const ListQuery = z.object({ status: z.enum(['OPEN', 'CLOSED']).optional() });

export function palletVoucherRoutes(deps: AppDeps): Router {
  const r = Router();
  // Ваучерите са модулът „Buoni pallet“ (инв. 102): ролята първо, после дали е включен.
  const on = moduleOn(deps, 'PALLET_VOUCHERS');
  const read = requireRole('DISPATCHER');
  const manage = requireRole('MANAGER');
  const today = () => romeDate(nowOf(deps));
  const notFuture = (d: string) => {
    if (d > today()) throw badRequest('FUTURE_DATE');
  };
  const values = async (companyId: string) =>
    valueRows(await deps.db.palletValue.findMany({ where: { companyId } }));

  r.get('/pallets/vouchers', read, on, async (req, res) => {
    const companyId = companyOf(res);
    const q = parse(ListQuery, req.query);
    const rows = await deps.db.palletVoucher.findMany({
      where: {
        companyId,
        ...(q.status === 'OPEN' ? { status: 'OPEN' } : {}),
        ...(q.status === 'CLOSED' ? { status: { not: 'OPEN' } } : {}),
      },
      orderBy: [{ issuedOn: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    const v = await values(companyId);
    const t = today();
    res.json({ vouchers: rows.map((row) => voucherView(row, v, t)) });
  });

  r.post('/pallets/vouchers', read, on, async (req, res) => {
    const companyId = companyOf(res);
    const { userId } = officeOf(res);
    const body = parse(CreateBody, req.body);
    notFuture(body.issuedOn);
    if ((body.palletType === 'OTHER') !== Boolean(body.palletTypeName)) {
      throw badRequest('PALLET_TYPE_NAME');
    }
    const voucher = await deps.db.$transaction(async (tx) => {
      await holdModule(tx, companyId, 'PALLET_VOUCHERS');
      // Чуждият клиент или спирка → 404, преди всичко друго (инв. 1).
      if (
        body.customerId &&
        !(await tx.customer.findFirst({ where: { id: body.customerId, companyId } }))
      ) {
        throw notFound();
      }
      if (body.stopId && !(await tx.stop.findFirst({ where: { id: body.stopId, companyId } }))) {
        throw notFound();
      }
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { name: true },
      });
      const base = {
        companyId,
        direction: body.direction,
        issuedOn: new Date(`${body.issuedOn}T00:00:00Z`),
        dueOn: new Date(`${voucherDueOn(body.issuedOn)}T00:00:00Z`),
        palletType: body.palletType,
        palletTypeName: body.palletType === 'OTHER' ? (body.palletTypeName ?? null) : null,
        quantity: body.quantity,
        quality: body.quality ?? null,
        customerId: body.customerId ?? null,
        stopId: body.stopId ?? null,
        beneficiaryName: body.beneficiaryName ?? null,
        beneficiaryTaxId: body.beneficiaryTaxId ?? null,
        createdById: userId,
        createdByName: user.name,
      };
      let row;
      if (body.direction === 'ISSUED') {
        const company = await tx.company.findUniqueOrThrow({ where: { id: companyId } });
        const obligor = obligorOf(company);
        if ('missing' in obligor) {
          throw new HttpError(409, 'PROFILE_INCOMPLETE', { fields: obligor.missing });
        }
        const year = Number(body.issuedOn.slice(0, 4));
        const seq = await nextVoucherSeq(tx, companyId, year);
        row = await tx.palletVoucher.create({
          data: {
            ...base,
            year,
            seq,
            number: `${seq}/${year}`,
            obligorName: obligor.name,
            obligorTaxId: obligor.taxId,
            obligorEmail: obligor.email,
          },
        });
      } else {
        row = await tx.palletVoucher.create({
          data: {
            ...base,
            number: body.number ?? null,
            obligorName: body.obligorName ?? null,
            obligorTaxId: body.obligorTaxId ?? null,
            obligorEmail: body.obligorEmail ?? null,
          },
        });
      }
      await auditVoucher(tx, row, body.direction === 'ISSUED' ? 'issue' : 'receive', userId);
      return row;
    });
    res.status(201).json({ voucher: voucherView(voucher, await values(companyId), today()) });
  });

  /** Промяна на отворен ваучер под заключване: затворен → 409 VOUCHER_CLOSED. */
  async function change(
    companyId: string,
    id: string,
    userId: string,
    action: string,
    apply: (tx: Tx, v: NonNullable<Awaited<ReturnType<typeof lockVoucher>>>) => Promise<object>,
  ) {
    const row = await deps.db.$transaction(async (tx) => {
      await holdModule(tx, companyId, 'PALLET_VOUCHERS');
      const v = await lockVoucher(tx, companyId, id);
      if (!v) throw notFound();
      if (v.status !== 'OPEN') throw conflict('VOUCHER_CLOSED');
      const data = await apply(tx, v);
      const next = await tx.palletVoucher.update({ where: { id }, data });
      await auditVoucher(tx, next, action, userId);
      return next;
    });
    return voucherView(row, await values(companyId), today());
  }

  r.post('/pallets/vouchers/:id/return', read, on, async (req, res) => {
    const body = parse(ReturnBody, req.body);
    const voucher = await change(
      companyOf(res),
      uuidParam(req),
      officeOf(res).userId,
      'return',
      async (_tx, v) => {
        const returnedQty = v.returnedQty + body.quantity;
        if (returnedQty > v.quantity) throw conflict('TOO_MANY');
        return returnedQty === v.quantity
          ? { returnedQty, status: 'RETURNED' as const, closedAt: new Date() }
          : { returnedQty };
      },
    );
    res.json({ voucher });
  });

  r.post('/pallets/vouchers/:id/request', read, on, async (req, res) => {
    const body = parse(RequestBody, req.body);
    notFuture(body.requestedOn);
    const voucher = await change(
      companyOf(res),
      uuidParam(req),
      officeOf(res).userId,
      'request',
      // RECEIVED — нашето искане; ISSUED — полученото (ал. 5: от него тече срокът след падежа).
      async () => ({ recoveryRequestedOn: new Date(`${body.requestedOn}T00:00:00Z`) }),
    );
    res.json({ voucher });
  });

  r.post('/pallets/vouchers/:id/pay', manage, on, async (req, res) => {
    const body = parse(PayBody, req.body);
    notFuture(body.paidOn);
    const voucher = await change(
      companyOf(res),
      uuidParam(req),
      officeOf(res).userId,
      'pay',
      async () => ({
        status: 'PAID' as const,
        paidCents: body.cents,
        paidOn: new Date(`${body.paidOn}T00:00:00Z`),
        closedAt: new Date(),
      }),
    );
    res.json({ voucher });
  });

  r.post('/pallets/vouchers/:id/cancel', manage, on, async (req, res) => {
    const body = parse(CancelBody, req.body);
    const voucher = await change(
      companyOf(res),
      uuidParam(req),
      officeOf(res).userId,
      'cancel',
      async () => ({
        status: 'CANCELLED' as const,
        cancelReason: body.reason,
        closedAt: new Date(),
      }),
    );
    res.json({ voucher });
  });

  r.get('/pallets/vouchers/:id/pdf', read, on, async (req, res) => {
    const companyId = companyOf(res);
    const v = await deps.db.palletVoucher.findFirst({ where: { id: uuidParam(req), companyId } });
    if (!v) throw notFound();
    if (v.direction !== 'ISSUED') throw conflict('WRONG_DIRECTION');
    if (v.anonymizedAt) throw conflict('ANONYMIZED');
    const company = await deps.db.company.findUniqueOrThrow({ where: { id: companyId } });
    const pdf = await palletVoucherPdf(v, company.legalName ?? company.name);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="buono-pallet-${(v.number ?? v.id).replace(/[^\w.-]+/g, '_')}.pdf"`,
    );
    res.type('application/pdf').send(pdf);
  });

  return r;
}
