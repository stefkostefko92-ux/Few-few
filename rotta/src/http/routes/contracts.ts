import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { CONTRACT_ELEMENTS } from '../../invoicing/fuel-quota.js';
import { audit } from '../../services/audit.js';
import { notFound, parse, uuidParam, conflictOnUnique } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import type { AppDeps } from '../deps.js';

/**
 * Договорът за превоз с клиента (SPEC инв. 90; чл. 6 D.Lgs. 286/2005): писмен ли е и кои букви от ал. 3 съдържа.
 * От него зависи делът на горивото във фактурата — затова пише и чете MANAGER+, както фактурите.
 */

const ContractBody = z.strictObject({
  validFrom: z.iso.date(),
  written: z.boolean(),
  elements: z
    .array(z.enum(CONTRACT_ELEMENTS))
    .max(CONTRACT_ELEMENTS.length)
    .refine((a) => new Set(a).size === a.length, { message: 'DUPLICATE_ELEMENT' }),
  note: z.string().trim().max(500).nullable().optional(),
  // Съгласието на възложителя за subvezione (чл. 6-ter D.Lgs. 286/2005; SPEC инв. 95).
  subcontractConsent: z.boolean().optional(),
});

type ContractRow = Prisma.TransportContractGetPayload<object>;
const view = (c: ContractRow) => ({
  id: c.id,
  validFrom: c.validFrom.toISOString().slice(0, 10),
  written: c.written,
  elements: c.elements,
  subcontractConsent: c.subcontractConsent,
  note: c.note,
  createdAt: c.createdAt.toISOString(),
});

export function contractRoutes(deps: AppDeps): Router {
  const r = Router();
  const MIN = requireRole('MANAGER');

  const customerOf = async (companyId: string, id: string): Promise<void> => {
    const c = await deps.db.customer.findFirst({ where: { id, companyId }, select: { id: true } });
    if (!c) throw notFound();
  };

  r.get('/customers/:id/contracts', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const customerId = uuidParam(req);
    await customerOf(companyId, customerId);
    const rows = await deps.db.transportContract.findMany({
      where: { companyId, customerId },
      orderBy: { validFrom: 'desc' },
    });
    res.json({ contracts: rows.map(view) });
  });

  r.post('/customers/:id/contracts', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const customerId = uuidParam(req);
    const body = parse(ContractBody, req.body);
    await customerOf(companyId, customerId);
    const userId = officeOf(res).userId;
    // Буквите в реда на закона — еднакво в базата, износа и уеба.
    const elements = CONTRACT_ELEMENTS.filter((e) => body.elements.includes(e));
    const row = await deps.db
      .$transaction(async (tx) => {
        const c = await tx.transportContract.create({
          data: {
            companyId,
            customerId,
            validFrom: new Date(`${body.validFrom}T00:00:00Z`),
            written: body.written,
            elements,
            subcontractConsent: body.subcontractConsent ?? false,
            note: body.note || null,
            createdById: userId,
          },
        });
        await audit(tx, {
          companyId,
          action: 'contract.create',
          entity: 'TransportContract',
          entityId: c.id,
          actorUserId: userId,
          meta: {
            customerId,
            validFrom: body.validFrom,
            written: body.written,
            elements,
            subcontractConsent: body.subcontractConsent ?? false,
          },
        });
        return c;
      })
      .catch(conflictOnUnique('CONTRACT_EXISTS'));
    res.status(201).json({ contract: view(row) });
  });

  r.delete('/customers/:id/contracts/:contractId', MIN, async (req, res) => {
    const companyId = companyOf(res);
    const customerId = uuidParam(req);
    const id = uuidParam(req, 'contractId');
    await deps.db.$transaction(async (tx) => {
      const found = await tx.transportContract.findFirst({ where: { id, companyId, customerId } });
      if (!found) throw notFound();
      await tx.transportContract.delete({ where: { id } });
      await audit(tx, {
        companyId,
        action: 'contract.delete',
        entity: 'TransportContract',
        entityId: id,
        actorUserId: officeOf(res).userId,
        meta: {
          customerId,
          validFrom: found.validFrom.toISOString().slice(0, 10),
          written: found.written,
        },
      });
    });
    res.json({ ok: true });
  });

  return r;
}
