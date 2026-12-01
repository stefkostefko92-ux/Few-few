import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { enqueue } from '../../jobs/queue.js';
import { audit } from '../../services/audit.js';
import { badRequest, conflict, notFound, parse } from '../errors.js';
import { companyOf, officeOf, requireExactly } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Край на договора (SPEC инв. 31): OWNER го иска с повторен вход и името на фирмата. Данните се изтриват след
 * 30 дни — време за износ и за преход към друг доставчик (Data Act, чл. 25). До тогава се отменя.
 */
export const CLOSURE_DAYS = 30;

const CloseBody = z.strictObject({
  password: z.string().max(256).optional(),
  totpCode: z.string().max(10).optional(),
  confirmName: z.string().trim().max(200),
});

export function closureRoutes(deps: AppDeps): Router {
  const r = Router();
  const owner = requireExactly('OWNER');

  r.get('/company/closure', owner, async (_req, res) => {
    const c = await deps.db.company.findUniqueOrThrow({ where: { id: companyOf(res) } });
    res.json({ requestedAt: c.closureRequestedAt, scheduledFor: c.closureScheduledFor });
  });

  r.post('/company/closure', owner, async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(CloseBody, req.body);
    const company = await deps.db.company.findUniqueOrThrow({ where: { id: companyId } });
    if (body.confirmName !== company.name) throw badRequest('CONFIRMATION_MISMATCH');
    if (company.closureScheduledFor) throw conflict('ALREADY_SCHEDULED');
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, body.password, body.totpCode, now);
    const scheduledFor = new Date(now.getTime() + CLOSURE_DAYS * 86_400_000);
    await deps.db.$transaction(async (tx) => {
      await tx.company.update({
        where: { id: companyId },
        data: {
          closureRequestedAt: now,
          closureScheduledFor: scheduledFor,
          closureRequestedById: o.userId,
        },
      });
      await enqueue(tx, 'ERASE_COMPANY', { companyId }, scheduledFor);
      await audit(tx, {
        companyId,
        action: 'company.closure_request',
        entity: 'Company',
        entityId: companyId,
        actorUserId: o.userId,
        meta: { scheduledFor: scheduledFor.toISOString() },
      });
    });
    res.status(202).json({ scheduledFor });
  });

  r.delete('/company/closure', owner, async (_req, res) => {
    const companyId = companyOf(res);
    const company = await deps.db.company.findUniqueOrThrow({ where: { id: companyId } });
    if (!company.closureScheduledFor) throw notFound();
    await deps.db.$transaction(async (tx) => {
      await tx.company.update({
        where: { id: companyId },
        data: { closureRequestedAt: null, closureScheduledFor: null, closureRequestedById: null },
      });
      await tx.job.deleteMany({
        where: {
          kind: 'ERASE_COMPANY',
          doneAt: null,
          payload: { path: ['companyId'], equals: companyId },
        },
      });
      await audit(tx, {
        companyId,
        action: 'company.closure_cancel',
        entity: 'Company',
        entityId: companyId,
        actorUserId: officeOf(res).userId,
      });
    });
    res.json({ ok: true });
  });

  return r;
}
