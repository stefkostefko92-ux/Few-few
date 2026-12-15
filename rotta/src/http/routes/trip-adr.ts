import { Router } from 'express';
import { z } from 'zod';
import { adrView } from '../../services/adr.js';
import { audit } from '../../services/audit.js';
import { lockTrip } from '../../services/trip-lock.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { eventsOf, type AppDeps } from '../deps.js';

/** Проверките на превозвача по ADR 1.4.2.2.1 (SPEC инв. 101): три отметки с автора и часа, никога блокиращи. */

const CheckBody = z.strictObject({
  document: z.boolean(),
  instructions: z.boolean(),
  equipment: z.boolean(),
});

export function tripAdrRoutes(deps: AppDeps): Router {
  const r = Router();

  r.put('/trips/:id/adr-check', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const body = parse(CheckBody, req.body);
    const { userId } = officeOf(res);
    const adr = await deps.db.$transaction(async (tx) => {
      // Курсът под заключване: приключването не се вмъква между проверката и записа (ревюто от 06.12.2026).
      await lockTrip(tx, id, companyId);
      const before = await tx.trip.findFirst({ where: { id, companyId } });
      if (!before) throw notFound();
      if (before.status === 'COMPLETED' || before.status === 'CANCELLED') {
        throw conflict('TRIP_CLOSED');
      }
      const trip = await tx.trip.update({
        where: { id },
        data: {
          adrDocument: body.document,
          adrInstructions: body.instructions,
          adrEquipment: body.equipment,
          adrCheckedAt: new Date(),
          adrCheckedById: userId,
        },
      });
      await audit(tx, {
        companyId,
        action: 'trip.adr.check',
        entity: 'Trip',
        entityId: id,
        actorUserId: userId,
        meta: body,
      });
      const stops = await tx.stop.findMany({
        where: { tripId: id },
        select: { kind: true, dangerousGoods: true },
      });
      return adrView(tx, trip, stops);
    });
    eventsOf(deps).emit(companyId, { type: 'trip', tripId: id });
    res.json({ adr });
  });

  return r;
}
