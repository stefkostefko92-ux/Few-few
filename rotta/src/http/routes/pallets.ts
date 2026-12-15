import { Router } from 'express';
import { z } from 'zod';
import { daysBetween, romeDate } from '../../domain/deadlines.js';
import {
  DUE_SOON_DAYS,
  MAX_PALLETS,
  VALUED_TYPES,
  indicativeCents,
  palletsToSettle,
} from '../../domain/pallets.js';
import { audit } from '../../services/audit.js';
import { valueRows, voucherView } from '../../services/pallets.js';
import { holdModule, isModuleOn, moduleOn } from '../../services/modules.js';
import { lockTrip } from '../../services/trip-lock.js';
import { badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { eventsOf, nowOf, type AppDeps } from '../deps.js';

/**
 * Палетите (SPEC инв. 100): върнатите на място, пазарните стойности, „Pallet da regolare“ и сроковете на
 * ваучерите за „Scadenze“. Ваучерите — в `pallet-vouchers.ts`.
 */

const ReturnedBody = z.strictObject({
  palletsReturned: z.number().int().min(0).max(MAX_PALLETS).nullable(),
});
const ValueBody = z.strictObject({
  palletType: z.enum(VALUED_TYPES),
  valueCents: z.number().int().min(1).max(100_000),
  publishedOn: z.iso.date(),
  source: z.string().trim().min(1).max(200),
});

const day = (d: Date): string => d.toISOString().slice(0, 10);

export function palletRoutes(deps: AppDeps): Router {
  const r = Router();
  const read = requireRole('DISPATCHER');
  // Стойностите, „Pallet da regolare“ и сроковете са част от модула „Buoni pallet“ (инв. 102); палетите по
  // спирки — не.
  const on = moduleOn(deps, 'PALLET_VOUCHERS');
  const manage = requireRole('MANAGER');
  const today = () => romeDate(nowOf(deps));
  const values = async (companyId: string) =>
    valueRows(await deps.db.palletValue.findMany({ where: { companyId } }));

  r.put('/stops/:id/pallets', read, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(ReturnedBody, req.body);
    const stop = await deps.db.$transaction(async (tx) => {
      const before = await tx.stop.findFirst({ where: { id, companyId } });
      if (!before) throw notFound();
      await lockTrip(tx, before.tripId, companyId);
      const now = await tx.stop.findUniqueOrThrow({ where: { id } });
      if (now.palletCount === null) throw conflict('NO_PALLETS');
      if (now.status === 'PENDING') throw conflict('STOP_OPEN');
      if (body.palletsReturned !== null && body.palletsReturned > now.palletCount) {
        throw badRequest('TOO_MANY');
      }
      const s = await tx.stop.update({
        where: { id },
        data: { palletsReturned: body.palletsReturned },
      });
      await audit(tx, {
        companyId,
        action: 'stop.pallets.returned',
        entity: 'Stop',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { palletCount: now.palletCount, palletsReturned: body.palletsReturned },
      });
      return s;
    });
    eventsOf(deps).emit(companyId, { type: 'trip', tripId: stop.tripId });
    res.json({ stop });
  });

  r.get('/pallets/values', read, on, async (_req, res) => {
    const rows = await deps.db.palletValue.findMany({
      where: { companyId: companyOf(res) },
      orderBy: [{ palletType: 'asc' }, { publishedOn: 'desc' }],
    });
    res.json({ values: rows.map((v) => ({ ...v, publishedOn: day(v.publishedOn) })) });
  });

  r.post('/pallets/values', manage, on, async (req, res) => {
    const companyId = companyOf(res);
    const body = parse(ValueBody, req.body);
    if (body.publishedOn > today()) throw badRequest('FUTURE_DATE');
    const value = await deps.db.$transaction(async (tx) => {
      await holdModule(tx, companyId, 'PALLET_VOUCHERS');
      const v = await tx.palletValue.create({
        data: { ...body, companyId, publishedOn: new Date(`${body.publishedOn}T00:00:00Z`) },
      });
      await audit(tx, {
        companyId,
        action: 'pallet.value.set',
        entity: 'PalletValue',
        entityId: v.id,
        actorUserId: officeOf(res).userId,
        meta: { palletType: v.palletType, valueCents: v.valueCents, publishedOn: body.publishedOn },
      });
      return v;
    });
    res.status(201).json({ value: { ...value, publishedOn: body.publishedOn } });
  });

  r.delete('/pallets/values/:id', manage, on, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await deps.db.$transaction(async (tx) => {
      const v = await tx.palletValue.findFirst({ where: { id, companyId } });
      if (!v) throw notFound();
      await tx.palletValue.delete({ where: { id } });
      await audit(tx, {
        companyId,
        action: 'pallet.value.delete',
        entity: 'PalletValue',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { palletType: v.palletType, valueCents: v.valueCents },
      });
    });
    res.status(204).end();
  });

  /** Приключени спирки с размяна, невърнати палети и без ваучер (ал. 6) — с ориентировъчната сума. */
  r.get('/pallets/to-settle', read, on, async (_req, res) => {
    const companyId = companyOf(res);
    const rows = await deps.db.stop.findMany({
      where: {
        companyId,
        status: { not: 'PENDING' },
        palletCount: { not: null },
        // Филтърът е в базата, преди тавана: иначе по-старите неуредени отпадат тихо (ревюто от 06.12.2026).
        palletsReturned: { not: null, lt: deps.db.stop.fields.palletCount },
        OR: [{ palletTerms: 'EXCHANGE' }, { palletTerms: null }],
        vouchers: { none: { status: { not: 'CANCELLED' } } },
      },
      orderBy: { completedAt: 'desc' },
      take: 500,
      select: {
        id: true,
        tripId: true,
        kind: true,
        name: true,
        status: true,
        completedAt: true,
        palletType: true,
        palletTypeName: true,
        palletCount: true,
        palletsReturned: true,
        palletTerms: true,
        customer: { select: { id: true, name: true } },
        trip: { select: { date: true, reference: true } },
        _count: { select: { vouchers: { where: { status: { not: 'CANCELLED' } } } } },
      },
    });
    const v = await values(companyId);
    const stops = rows
      .filter((s) => palletsToSettle({ ...s, vouchers: s._count.vouchers }))
      .map(({ _count: _c, trip, ...s }) => {
        const missing = (s.palletCount ?? 0) - (s.palletsReturned ?? 0);
        return {
          ...s,
          tripDate: day(trip.date),
          tripReference: trip.reference,
          missing,
          // Ал. 6: стойността е към момента на доставката, не към днес (ревюто от 06.12.2026).
          indicative: s.palletType
            ? indicativeCents(
                v,
                s.palletType,
                missing,
                s.completedAt ? romeDate(s.completedAt) : day(trip.date),
              )
            : null,
        };
      });
    res.json({ stops });
  });

  /** Отворените ваучери с етап и до 30 дни до срока (или след него) — за „Scadenze“. */
  r.get('/pallets/due', read, async (_req, res) => {
    const companyId = companyOf(res);
    // „Scadenze“ го чете винаги: изключеният модул няма срокове, а не грешка.
    if (!(await isModuleOn(deps.db, companyId, 'PALLET_VOUCHERS'))) {
      res.json({ vouchers: [] });
      return;
    }
    const t = today();
    const limit = new Date(`${t}T00:00:00Z`);
    limit.setUTCDate(limit.getUTCDate() + DUE_SOON_DAYS);
    const rows = await deps.db.palletVoucher.findMany({
      where: { companyId, status: 'OPEN', dueOn: { lte: limit } },
      orderBy: { dueOn: 'asc' },
      take: 500,
    });
    const v = await values(companyId);
    const vouchers = rows
      .map((row) => voucherView(row, v, t))
      .filter((x) => x.stage !== null && daysBetween(t, x.dueOn) <= DUE_SOON_DAYS);
    res.json({ vouchers });
  });

  return r;
}
