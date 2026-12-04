import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import {
  CustomerBody,
  CustomerIds,
  TruckBody,
  VehicleBody,
} from '../../domain/registry-schemas.js';
import { audit, diff } from '../../services/audit.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import type { AppDeps } from '../deps.js';

const isUnique = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export function registryRoutes(deps: AppDeps): Router {
  const r = Router();

  // ── Превозни средства, ремаркета, клиенти ──
  for (const kind of ['vehicles', 'trailers'] as const) {
    const model = kind === 'vehicles' ? deps.db.vehicle : deps.db.trailer;
    const entity = kind === 'vehicles' ? 'Vehicle' : 'Trailer';
    const Body = kind === 'vehicles' ? TruckBody : VehicleBody;

    r.get(`/${kind}`, requireRole('VIEWER'), async (_req, res) => {
      const items = await (model as typeof deps.db.vehicle).findMany({
        where: { companyId: companyOf(res) },
        orderBy: { plate: 'asc' },
      });
      res.json({ items });
    });

    r.post(`/${kind}`, requireRole('DISPATCHER'), async (req, res) => {
      const companyId = companyOf(res);
      const body = parse(Body, req.body);
      try {
        const item = await (model as typeof deps.db.vehicle).create({
          data: { ...body, companyId },
        });
        await audit(deps.db, {
          companyId,
          action: `${entity.toLowerCase()}.create`,
          entity,
          entityId: item.id,
          actorUserId: officeOf(res).userId,
        });
        res.status(201).json({ item });
      } catch (e) {
        if (isUnique(e)) throw conflict('PLATE_EXISTS');
        throw e;
      }
    });

    r.patch(`/${kind}/:id`, requireRole('DISPATCHER'), async (req, res) => {
      const companyId = companyOf(res);
      const id = uuidParam(req);
      const body = parse(Body.partial().extend({ active: z.boolean().optional() }), req.body);
      const found = await (model as typeof deps.db.vehicle).findFirst({ where: { id, companyId } });
      if (!found) throw notFound();
      try {
        const item = await (model as typeof deps.db.vehicle).update({ where: { id }, data: body });
        await audit(deps.db, {
          companyId,
          action: `${entity.toLowerCase()}.update`,
          entity,
          entityId: id,
          actorUserId: officeOf(res).userId,
          meta: diff(found, body) ?? {},
        });
        res.json({ item });
      } catch (e) {
        if (isUnique(e)) throw conflict('PLATE_EXISTS');
        throw e;
      }
    });
  }

  r.get('/customers', requireRole('VIEWER'), async (_req, res) => {
    const customers = await deps.db.customer.findMany({
      where: { companyId: companyOf(res) },
      orderBy: { name: 'asc' },
    });
    res.json({ customers });
  });

  r.post('/customers', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const body = parse(CustomerBody, req.body);
    parse(CustomerIds, { ...body, country: body.country ?? 'IT' });
    const customer = await deps.db.customer.create({ data: { ...body, companyId } });
    await audit(deps.db, {
      companyId,
      action: 'customer.create',
      entity: 'Customer',
      entityId: customer.id,
      actorUserId: officeOf(res).userId,
    });
    res.status(201).json({ customer });
  });

  r.patch('/customers/:id', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(CustomerBody.partial(), req.body);
    const found = await deps.db.customer.findFirst({ where: { id, companyId } });
    if (!found) throw notFound();
    // Only what this change touches is checked: an older record with a typo does not block a new phone number.
    // The web form sends every field, so "touched" means a value different from the stored one; a new country
    // rechecks both numbers.
    const country = body.country ?? found.country;
    const recheck = country !== found.country;
    const touched = (sent: string | null | undefined, stored: string | null) => {
      const next = sent === undefined ? stored : sent;
      return recheck || next !== stored ? next : null;
    };
    parse(CustomerIds, {
      country,
      vatNumber: touched(body.vatNumber, found.vatNumber),
      taxCode: touched(body.taxCode, found.taxCode),
    });
    const customer = await deps.db.customer.update({ where: { id }, data: body });
    await audit(deps.db, {
      companyId,
      action: 'customer.update',
      entity: 'Customer',
      entityId: id,
      actorUserId: officeOf(res).userId,
      meta: { fields: Object.keys(diff(found, body)?.after ?? {}) },
    });
    res.json({ customer });
  });

  return r;
}
