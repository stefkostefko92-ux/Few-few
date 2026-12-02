import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { audit, diff } from '../../services/audit.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import type { AppDeps } from '../deps.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) => z.string().trim().max(max).nullable().optional();
const plate = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9 -]{2,15}$/);

const VehicleBody = z.strictObject({ plate, description: optText(200) });
const CustomerBody = z.strictObject({
  name: text(200),
  vatNumber: optText(32),
  email: z.email().max(254).nullable().optional(),
  phone: optText(32),
  address: optText(300),
  podEmail: z.boolean().optional(),
  // За фактурите (SPEC инв. 71).
  taxCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{11,16}$/)
    .nullable()
    .optional(),
  sdiCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{6,7}$/)
    .nullable()
    .optional(),
  pec: z.email().max(254).nullable().optional(),
  postalCode: optText(16),
  city: optText(120),
  province: z.string().trim().toUpperCase().max(8).nullable().optional(),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
});

const isUnique = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export function registryRoutes(deps: AppDeps): Router {
  const r = Router();

  // ── Превозни средства, ремаркета, клиенти ──
  for (const kind of ['vehicles', 'trailers'] as const) {
    const model = kind === 'vehicles' ? deps.db.vehicle : deps.db.trailer;
    const entity = kind === 'vehicles' ? 'Vehicle' : 'Trailer';

    r.get(`/${kind}`, requireRole('VIEWER'), async (_req, res) => {
      const items = await (model as typeof deps.db.vehicle).findMany({
        where: { companyId: companyOf(res) },
        orderBy: { plate: 'asc' },
      });
      res.json({ items });
    });

    r.post(`/${kind}`, requireRole('DISPATCHER'), async (req, res) => {
      const companyId = companyOf(res);
      const body = parse(VehicleBody, req.body);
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
      const body = parse(
        VehicleBody.partial().extend({ active: z.boolean().optional() }),
        req.body,
      );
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
