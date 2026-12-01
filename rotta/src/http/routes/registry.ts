import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { randomToken, sha256Hex } from '../../auth/crypto.js';
import { audit, diff } from '../../services/audit.js';
import { revokeDriverDevices } from '../../services/devices.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

const ACTIVATION_MINUTES = 15;
const LOCALES = ['it', 'bg', 'en', 'ro', 'es-419'] as const;
const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) => z.string().trim().max(max).nullable().optional();
const plate = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9 -]{2,15}$/);

const DriverBody = z.strictObject({
  firstName: text(80),
  lastName: text(80),
  phone: optText(32),
  locale: z.enum(LOCALES).optional(),
});
const VehicleBody = z.strictObject({ plate, description: optText(200) });
const CustomerBody = z.strictObject({
  name: text(200),
  vatNumber: optText(32),
  email: z.email().max(254).nullable().optional(),
  phone: optText(32),
  address: optText(300),
});

const isUnique = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export function registryRoutes(deps: AppDeps): Router {
  const r = Router();

  // ── Шофьори ──
  r.get('/drivers', requireRole('VIEWER'), async (_req, res) => {
    const drivers = await deps.db.driver.findMany({
      where: { companyId: companyOf(res) },
      orderBy: [{ active: 'desc' }, { lastName: 'asc' }],
    });
    res.json({ drivers });
  });

  r.post('/drivers', requireRole('MANAGER'), async (req, res) => {
    const companyId = companyOf(res);
    const body = parse(DriverBody, req.body);
    const driver = await deps.db.$transaction(async (tx) => {
      const d = await tx.driver.create({ data: { ...body, companyId } });
      await audit(tx, {
        companyId,
        action: 'driver.create',
        entity: 'Driver',
        entityId: d.id,
        actorUserId: officeOf(res).userId,
      });
      return d;
    });
    res.status(201).json({ driver });
  });

  r.patch('/drivers/:id', requireRole('MANAGER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(DriverBody.partial(), req.body);
    const driver = await deps.db.$transaction(async (tx) => {
      const before = await tx.driver.findFirst({ where: { id, companyId } });
      if (!before) throw notFound();
      const d = await tx.driver.update({ where: { id }, data: body });
      await audit(tx, {
        companyId,
        action: 'driver.update',
        entity: 'Driver',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: { fields: Object.keys(diff(before, body)?.after ?? {}) },
      });
      return d;
    });
    res.json({ driver });
  });

  /** Деактивиране: всички устройства се отписват, сесиите се затварят (H2). */
  r.post('/drivers/:id/deactivate', requireRole('MANAGER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await deps.db.$transaction(async (tx) => {
      const d = await tx.driver.findFirst({ where: { id, companyId } });
      if (!d) throw notFound();
      const now = nowOf(deps);
      await tx.driver.update({ where: { id }, data: { active: false, deactivatedAt: now } });
      await revokeDriverDevices(tx, id, now, 'DRIVER_DEACTIVATED');
      await audit(tx, {
        companyId,
        action: 'driver.deactivate',
        entity: 'Driver',
        entityId: id,
        actorUserId: officeOf(res).userId,
      });
    });
    res.json({ ok: true });
  });

  /** Код за активиране на телефон: id.secret, 128 бита, 15 мин, пази се само хешът (инв. 8). */
  r.post('/drivers/:id/activation-code', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const driver = await deps.db.driver.findFirst({ where: { id, companyId, active: true } });
    if (!driver) throw notFound();
    const secret = randomToken(16);
    const expiresAt = new Date(nowOf(deps).getTime() + ACTIVATION_MINUTES * 60_000);
    const code = await deps.db.$transaction(async (tx) => {
      const c = await tx.activationCode.create({
        data: {
          companyId,
          driverId: id,
          secretHash: sha256Hex(secret),
          expiresAt,
          createdById: officeOf(res).userId,
        },
      });
      await audit(tx, {
        companyId,
        action: 'device.activation_code',
        entity: 'ActivationCode',
        entityId: c.id,
        actorUserId: officeOf(res).userId,
        subjectDriverId: id,
      });
      return c;
    });
    res.status(201).json({ code: `${code.id}.${secret}`, expiresAt });
  });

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
