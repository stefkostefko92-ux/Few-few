import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { moduleOn } from '../../services/modules.js';
import { conflict, notFound, uuidParam } from '../errors.js';
import { companyOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Доставките на един адрес (SPEC инв. 105): последните 50, „Invia prova“ и повторен опит на неуспяла. Тялото на
 * събитието не се връща — офисът вижда само вида, състоянието и грешката като вид.
 */

const LAST = 50;

const deliverySelect = {
  id: true,
  eventId: true,
  eventType: true,
  status: true,
  attempts: true,
  nextAttemptAt: true,
  lastStatus: true,
  lastError: true,
  deliveredAt: true,
  createdAt: true,
} as const;

export function webhookDeliveryRoutes(deps: AppDeps): Router {
  const r = Router();
  const admin = requireRole('ADMIN');
  const on = moduleOn(deps, 'API');

  /** Само адрес на фирмата; спрян адрес не получава нова доставка. */
  async function endpointOf(companyId: string, id: string, needActive: boolean): Promise<void> {
    const e = await deps.db.webhookEndpoint.findFirst({
      where: { id, companyId },
      select: { active: true },
    });
    if (!e) throw notFound();
    if (needActive && !e.active) throw conflict('WEBHOOK_INACTIVE');
  }

  r.get('/webhooks/:id/deliveries', admin, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await endpointOf(companyId, id, false);
    const deliveries = await deps.db.webhookDelivery.findMany({
      where: { endpointId: id, companyId },
      select: deliverySelect,
      orderBy: { createdAt: 'desc' },
      take: LAST,
    });
    res.json({ deliveries });
  });

  r.post('/webhooks/:id/test', admin, on, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await endpointOf(companyId, id, true);
    const d = await deps.db.webhookDelivery.create({
      data: {
        companyId,
        endpointId: id,
        eventId: randomUUID(),
        eventType: 'ping',
        data: {},
        nextAttemptAt: nowOf(deps),
      },
      select: { id: true },
    });
    res.status(202).json({ deliveryId: d.id });
  });

  r.post('/webhooks/:id/deliveries/:deliveryId/retry', admin, on, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const deliveryId = uuidParam(req, 'deliveryId');
    await endpointOf(companyId, id, true);
    const done = await deps.db.webhookDelivery.updateMany({
      where: { id: deliveryId, endpointId: id, companyId, status: { not: 'PENDING' } },
      data: {
        status: 'PENDING',
        attempts: 0,
        nextAttemptAt: nowOf(deps),
        lastError: null,
        lastStatus: null,
        deliveredAt: null,
      },
    });
    if (!done.count) {
      const there = await deps.db.webhookDelivery.count({
        where: { id: deliveryId, endpointId: id, companyId },
      });
      if (!there) throw notFound();
      throw conflict('ALREADY_PENDING');
    }
    const delivery = await deps.db.webhookDelivery.findUniqueOrThrow({
      where: { id: deliveryId },
      select: deliverySelect,
    });
    res.json({ delivery });
  });

  return r;
}
