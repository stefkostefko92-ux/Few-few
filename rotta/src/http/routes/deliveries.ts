import { Router } from 'express';
import { z } from 'zod';
import { MonthParam, romeMonth } from '../../domain/month.js';
import { checkDeliveries, deliveryCsv, deliveryMonth } from '../../services/deliveries.js';
import { signalDrivers } from '../../services/driver-events.js';
import { notFound, parse, uuidParam } from '../errors.js';
import { companyOf, deviceOf, deviceSession, officeOf, requireRole } from '../guards.js';
import { driverEventsOf, eventsOf, nowOf, type AppDeps } from '../deps.js';

/**
 * Доставките на шофьора за месеца (SPEC инв. 78): шофьорът вижда своите, офисът — MANAGER+ на същата фирма.
 * Броят доставки на служител е данни за работата му (чл. 4 L. 300/1970) — DISPATCHER и VIEWER не го виждат.
 */

const MonthQuery = z.object({ month: MonthParam.optional() });
const OfficeQuery = z.object({
  month: MonthParam.optional(),
  format: z.enum(['json', 'csv']).optional(),
});
const CheckBody = z.strictObject({ expected: z.number().int().min(0).max(1_000_000) });

export function driverDeliveryRoutes(deps: AppDeps): Router {
  const r = Router();
  r.get('/deliveries', deviceSession(deps), async (req, res) => {
    const dev = deviceOf(res);
    const q = parse(MonthQuery, req.query);
    const month = q.month ?? romeMonth(nowOf(deps));
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(
      await deliveryMonth(deps.db, {
        companyId: dev.companyId,
        driverId: dev.driverId,
        month,
        office: false,
      }),
    );
  });
  return r;
}

export function deliveryRoutes(deps: AppDeps): Router {
  const r = Router();

  const driverOf = async (companyId: string, id: string): Promise<{ id: string }> => {
    const driver = await deps.db.driver.findFirst({
      where: { id, companyId },
      select: { id: true },
    });
    if (!driver) throw notFound();
    return driver;
  };

  r.get('/drivers/:id/deliveries', requireRole('MANAGER'), async (req, res) => {
    const companyId = companyOf(res);
    const driver = await driverOf(companyId, uuidParam(req));
    const q = parse(OfficeQuery, req.query);
    const month = q.month ?? romeMonth(nowOf(deps));
    const data = await deliveryMonth(deps.db, {
      companyId,
      driverId: driver.id,
      month,
      office: true,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    if (q.format === 'csv') {
      const csv = deliveryCsv(data);
      res.setHeader('Content-Disposition', `attachment; filename="consegne-${month}.csv"`);
      // BOM — Excel чете UTF-8 правилно (имената на клиентите с акценти).
      res.type('text/csv; charset=utf-8').send(`﻿${csv}\r\n`);
      return;
    }
    res.json(data);
  });

  r.post('/drivers/:id/delivery-checks', requireRole('MANAGER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(CheckBody, req.body);
    const drivers = new Set<string>();
    const check = await deps.db.$transaction(async (tx) => {
      const driver = await tx.driver.findFirst({ where: { id, companyId }, select: { id: true } });
      if (!driver) throw notFound();
      return checkDeliveries(
        tx,
        { companyId, driverId: driver.id, expected: body.expected, userId: officeOf(res).userId },
        drivers,
      );
    });
    eventsOf(deps).emit(companyId, { type: 'deliveries', driverId: id });
    signalDrivers(driverEventsOf(deps), companyId, drivers);
    res.status(201).json({ check });
  });

  return r;
}
