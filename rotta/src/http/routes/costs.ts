import { Router } from 'express';
import { z } from 'zod';
import {
  COST_KINDS,
  marginCsv,
  marginReport,
  type ImportedCost,
  type MaintenanceCost,
  type MarginTrip,
} from '../../domain/margin.js';
import { centsSchema } from '../../domain/money.js';
import { subcontractWarnings } from '../../domain/payments.js';
import { isoDate } from '../../domain/worktime/time.js';
import { contractAt } from '../../invoicing/fuel-quota.js';
import { historyRow, historySelect } from '../../services/odometer.js';
import { audit } from '../../services/audit.js';
import { isModuleOn } from '../../services/modules.js';
import { badRequest, HttpError, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import type { AppDeps } from '../deps.js';

/**
 * Разходите по курс и маржът (SPEC инв. 72) с изгледа по камион и сервиза (инв. 94): MANAGER+; суми без ДДС в
 * цели центове. Разходът SUBCONTRACT сочи подизпълнителя и носи предупрежденията по чл. 83-bis и 6-ter (инв. 95).
 */

const CostBody = z.strictObject({
  kind: z.enum(COST_KINDS),
  amountCents: centsSchema,
  note: z.string().trim().max(200).nullable().optional(),
  carrierId: z.uuid().nullable().optional(),
});
const day = z.iso.date();
const RangeQuery = z.object({ from: day, to: day, format: z.enum(['json', 'csv']).optional() });
const MAX_RANGE_DAYS = 366;
const MAX_ROWS = 5000;

export function costRoutes(deps: AppDeps): Router {
  const r = Router();
  const MIN = requireRole('MANAGER');

  r.get('/trips/:id/costs', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const trip = await deps.db.trip.findFirst({
      where: { id: uuidParam(req), companyId },
      select: {
        date: true,
        customerId: true,
        priceCents: true,
        costs: {
          orderBy: { createdAt: 'asc' },
          include: {
            carrier: {
              select: { id: true, name: true, alboNumber: true, regularityCheckedOn: true },
            },
          },
        },
      },
    });
    if (!trip) throw notFound();
    const total = trip.costs.reduce((n, c) => n + c.amountCents, 0);
    const tripDate = isoDate(trip.date);
    // Съгласието за subvezione е в договора, действащ към датата на курса; курс без клиент — не се пита.
    const consent = trip.customerId
      ? (contractAt(
          (
            await deps.db.transportContract.findMany({
              where: { companyId, customerId: trip.customerId },
              select: { validFrom: true, written: true, subcontractConsent: true },
            })
          ).map((c) => ({ ...c, validFrom: isoDate(c.validFrom) })),
          tripDate,
        )?.subcontractConsent ?? false)
      : null;
    res.json({
      costs: trip.costs.map((c) => ({
        id: c.id,
        kind: c.kind,
        amountCents: c.amountCents,
        note: c.note,
        carrier: c.carrier ? { id: c.carrier.id, name: c.carrier.name } : null,
        warnings:
          c.kind === 'SUBCONTRACT'
            ? subcontractWarnings({
                tripDate,
                carrier: c.carrier && {
                  alboNumber: c.carrier.alboNumber,
                  regularityCheckedOn: c.carrier.regularityCheckedOn
                    ? isoDate(c.carrier.regularityCheckedOn)
                    : null,
                },
                consent,
              })
            : [],
        createdAt: c.createdAt.toISOString(),
      })),
      priceCents: trip.priceCents,
      totalCostCents: total,
      marginCents: trip.priceCents === null ? null : trip.priceCents - total,
    });
  });

  r.post('/trips/:id/costs', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const tripId = uuidParam(req);
    const body = parse(CostBody, req.body);
    if (body.carrierId && body.kind !== 'SUBCONTRACT') {
      throw new HttpError(400, 'CARRIER_SUBCONTRACT_ONLY');
    }
    const cost = await deps.db.$transaction(async (tx) => {
      if (!(await tx.trip.findFirst({ where: { id: tripId, companyId }, select: { id: true } }))) {
        throw notFound();
      }
      const carrier = body.carrierId
        ? await tx.carrier.findFirst({
            where: { id: body.carrierId, companyId },
            select: { id: true, active: true },
          })
        : null;
      if (body.carrierId && !carrier) throw notFound();
      // Спрян подизпълнител не се взима за нова поръчка (ревюто на М32).
      if (carrier && !carrier.active) throw new HttpError(409, 'CARRIER_INACTIVE');
      const c = await tx.tripCost.create({
        data: {
          ...body,
          carrierId: carrier?.id ?? null,
          note: body.note || null,
          tripId,
          companyId,
          createdById: officeOf(res).userId,
        },
      });
      await audit(tx, {
        companyId,
        action: 'trip.cost.add',
        entity: 'TripCost',
        entityId: c.id,
        actorUserId: officeOf(res).userId,
        meta: { tripId, kind: c.kind, amountCents: c.amountCents },
      });
      return c;
    });
    res.status(201).json({ cost: { id: cost.id } });
  });

  r.delete('/trip-costs/:id', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await deps.db.$transaction(async (tx) => {
      const c = await tx.tripCost.findFirst({ where: { id, companyId } });
      if (!c) throw notFound();
      await tx.tripCost.delete({ where: { id } });
      await audit(tx, {
        companyId,
        action: 'trip.cost.delete',
        entity: 'TripCost',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { tripId: c.tripId, kind: c.kind, amountCents: c.amountCents },
      });
    });
    res.json({ ok: true });
  });

  r.get('/reports/margin', MIN, async (req, res) => {
    const q = parse(RangeQuery, req.query);
    const from = new Date(`${q.from}T00:00:00.000Z`);
    const to = new Date(`${q.to}T00:00:00.000Z`);
    const days = (to.getTime() - from.getTime()) / 86_400_000;
    if (days < 0 || days + 1 > MAX_RANGE_DAYS) throw badRequest('RANGE');
    const companyId = companyOf(res);
    const trips = await deps.db.trip.findMany({
      where: { companyId, date: { gte: from, lte: to } },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      take: MAX_ROWS + 1,
      select: {
        ...historySelect,
        priceCents: true,
        customer: { select: { id: true, name: true } },
        costs: { select: { kind: true, amountCents: true } },
        vehicleId: true,
      },
    });
    const input: MarginTrip[] = trips.slice(0, MAX_ROWS).map((t) => {
      const h = historyRow(t);
      return {
        id: t.id,
        date: h.date,
        reference: t.reference,
        status: t.status,
        customer: t.customer,
        priceCents: t.priceCents,
        km: h.drivenKm ?? h.routeKm,
        costs: t.costs,
        vehicle: t.vehicleId && t.vehicle ? { id: t.vehicleId, plate: t.vehicle.plate } : null,
      };
    });
    const records = await deps.db.maintenanceRecord.findMany({
      where: { companyId, performedOn: { gte: from, lte: to }, costCents: { gt: 0 } },
      select: {
        costCents: true,
        vehicle: { select: { id: true, plate: true } },
        trailer: { select: { id: true, plate: true } },
      },
    });
    const maintenance: MaintenanceCost[] = records.map((m) =>
      m.vehicle
        ? { subject: 'VEHICLE', ...m.vehicle, costCents: m.costCents ?? 0 }
        : { subject: 'TRAILER', ...m.trailer!, costCents: m.costCents ?? 0 },
    );
    // Картите за гориво и пътните такси (SPEC инв. 103) — само при включен модул.
    const txOn = await isModuleOn(deps.db, companyId, 'FUEL_TOLL');
    const txRows = txOn
      ? await deps.db.vehicleTx.groupBy({
          by: ['vehicleId', 'kind', 'product'],
          where: { companyId, day: { gte: from, lte: to } },
          _sum: { netCents: true, ml: true },
        })
      : [];
    const plates = new Map(
      (
        await deps.db.vehicle.findMany({
          where: { companyId, id: { in: [...new Set(txRows.map((x) => x.vehicleId))] } },
          select: { id: true, plate: true },
        })
      ).map((v) => [v.id, v.plate]),
    );
    const imported: ImportedCost[] = txRows.map((x) => ({
      vehicleId: x.vehicleId,
      plate: plates.get(x.vehicleId) ?? '',
      kind: x.kind,
      netCents: x._sum.netCents ?? 0,
      dieselMl: x.product === 'DIESEL' ? (x._sum.ml ?? 0) : 0,
    }));
    const report = marginReport(input, maintenance, imported);
    if (q.format === 'csv') {
      // CSV-то не може да каже „отрязано“ — по-голям период е грешка, не тихо непълен сбор (ревюто от 02.12.2026).
      if (trips.length > MAX_ROWS) throw badRequest('RANGE');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Disposition', `attachment; filename="margini-${q.from}-${q.to}.csv"`);
      // BOM — Excel чете UTF-8 правилно (имената на клиентите с акценти).
      res.type('text/csv; charset=utf-8').send(`﻿${marginCsv(report)}\r\n`);
      return;
    }
    res.json({ ...report, truncated: trips.length > MAX_ROWS });
  });

  return r;
}
