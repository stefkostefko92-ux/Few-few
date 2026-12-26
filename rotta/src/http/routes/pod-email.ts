import { Router } from 'express';
import { enqueue, liveJob } from '../../jobs/queue.js';
import { audit } from '../../services/audit.js';
import { conflict, notFound, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, settingsOf, type AppDeps } from '../deps.js';

/** Повторно пращане на POD по имейл от офиса (SPEC инв. 56). Самото писмо го праща worker-ът. */
export function podEmailRoutes(deps: AppDeps): Router {
  const r = Router();

  r.post('/stops/:id/pod-email', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    await deps.db.$transaction(async (tx) => {
      const stop = await tx.stop.findFirst({
        where: { id, companyId },
        select: { id: true, status: true, customer: { select: { email: true } } },
      });
      if (!stop) throw notFound();
      if (!(await settingsOf(deps).current()).smtp) throw conflict('MAIL_OFF');
      if (stop.status !== 'DONE') throw conflict('NOT_DELIVERED');
      if (!stop.customer?.email) throw conflict('NO_EMAIL');
      // Заключване по спирка: две натискания едновременно не правят две задачи.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'pod:' + id}))`;
      const pending = await tx.job.count({
        where: liveJob('POD_EMAIL', 'stopId', id, nowOf(deps)),
      });
      if (pending > 0) throw conflict('POD_PENDING');
      await enqueue(tx, 'POD_EMAIL', { stopId: id, companyId, force: true });
      await audit(tx, {
        companyId,
        action: 'pod.email.request',
        entity: 'Stop',
        entityId: id,
        actorUserId: officeOf(res).userId,
      });
    });
    res.status(202).json({ ok: true });
  });

  return r;
}
