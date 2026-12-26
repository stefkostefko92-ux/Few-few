import { Router } from 'express';
import { prisma } from '../db.js';
import { audit } from '../audit.js';
import { HttpError, requireOrg } from '../auth/guards.js';
import { roleCan } from '../auth/roles.js';
import { orgHasFeature } from '../billing/entitlements.js';
import {
  createRecurring,
  RecurringError,
  RecurringFormSchema,
  updateRecurring,
} from '../recurring/recurring.js';
import { changeRecurring, isRecurringAction } from '../recurring/transitions.js';
import { periodKeyLabel } from '../recurring/schedule.js';
import { renderEditRecurring, renderNewRecurring } from './app-recurring-form.js';
import { param } from './app-shared.js';

/**
 * „Повтарящи се“ (SPEC 51) и напомнянията (SPEC 52): списък, нова от издадена фактура („Повтаряй“),
 * редакция, пауза/продължи/край; включване на напомнянията (`org.settings`, пряк член). Създава и
 * управлява който може да издава; по пълномощно кантората вижда само своите шаблони.
 */
function code(value: unknown): string {
  return typeof value === 'string' && /^[a-zA-Z]{2,30}$/.test(value) ? value : '';
}

/** Прескочените при „Продължи“ периоди от адреса — само валидни ключове, като имена на периоди. */
function skipped(value: unknown, lang: 'bg' | 'en'): string {
  if (typeof value !== 'string') return '';
  return value
    .split(',')
    .slice(0, MAX_SKIPPED)
    .flatMap((key) => periodKeyLabel(key, lang) ?? [])
    .join(', ');
}
const MAX_SKIPPED = 36;

export function appRecurringRouter(): Router {
  const router = Router();

  router.get('/app/o/:orgId/povtaryashti', async (req, res) => {
    const access = await requireOrg(req, 'documents.read');
    const [org, templates, recurring, reminders] = await Promise.all([
      prisma.organization.findUniqueOrThrow({
        where: { id: access.organizationId },
        select: { id: true, legalName: true, remindersEnabled: true },
      }),
      prisma.recurringInvoice.findMany({
        where: {
          organizationId: access.organizationId,
          ...(access.viaFirmId ? { viaFirmId: access.viaFirmId } : {}),
        },
        orderBy: [{ status: 'asc' }, { nextRunOn: 'asc' }],
        include: { _count: { select: { documents: true } } },
      }),
      orgHasFeature(access.organizationId, 'recurring', { viaFirmId: access.viaFirmId }),
      orgHasFeature(access.organizationId, 'reminders'),
    ]);
    res.render('app/recurring', {
      org,
      templates,
      features: { recurring, reminders },
      canIssue: roleCan(access.role, 'documents.issue'),
      skipped: skipped(req.query['propusnati'], res.locals['lang'] === 'en' ? 'en' : 'bg'),
      canSettings: roleCan(access.role, 'org.settings') && access.viaFirmId === null,
      ok: code(req.query['ok']),
      err: code(req.query['err']),
    });
  });

  router.post('/app/o/:orgId/napomnyaniya', async (req, res) => {
    const access = await requireOrg(req, 'org.settings');
    if (access.viaFirmId !== null) throw new HttpError(404);
    const enabled = (req.body as Record<string, unknown>)['enabled'] === 'on';
    const base = `/app/o/${access.organizationId}/povtaryashti`;
    if (enabled && !(await orgHasFeature(access.organizationId, 'reminders'))) {
      return res.redirect(303, `${base}?err=feature`);
    }
    await prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: access.organizationId },
        data: { remindersEnabled: enabled },
      });
      await audit(tx, {
        actorId: req.principal!.user.id,
        organizationId: access.organizationId,
        action: 'organization.reminders',
        targetType: 'Organization',
        targetId: access.organizationId,
        details: { enabled },
      });
    });
    res.redirect(303, `${base}?ok=${enabled ? 'remindersOn' : 'remindersOff'}`);
  });

  router.get('/app/o/:orgId/d/:docId/povtaryay', async (req, res) => {
    const access = await requireOrg(req, 'documents.issue');
    await renderNewRecurring(res, access, param(req, 'docId'));
  });

  router.post('/app/o/:orgId/d/:docId/povtaryay', async (req, res) => {
    const access = await requireOrg(req, 'documents.issue');
    const docId = param(req, 'docId');
    const parsed = RecurringFormSchema.safeParse(req.body);
    if (!parsed.success) {
      return renderNewRecurring(res, access, docId, { body: req.body, err: 'invalid' });
    }
    try {
      await createRecurring(access, req.principal!.user.id, docId, parsed.data);
    } catch (error) {
      if (!(error instanceof RecurringError)) throw error;
      return renderNewRecurring(res, access, docId, { body: req.body, err: error.code });
    }
    res.redirect(303, `/app/o/${access.organizationId}/povtaryashti?ok=created`);
  });

  router.get('/app/o/:orgId/povtaryashti/:id', async (req, res) => {
    const access = await requireOrg(req, 'documents.issue');
    await renderEditRecurring(req, res, access);
  });

  router.post('/app/o/:orgId/povtaryashti/:id', async (req, res) => {
    const access = await requireOrg(req, 'documents.issue');
    const parsed = RecurringFormSchema.safeParse(req.body);
    if (!parsed.success) {
      return renderEditRecurring(req, res, access, { body: req.body, err: 'invalid' });
    }
    try {
      await updateRecurring(access, req.principal!.user.id, param(req, 'id'), parsed.data);
    } catch (error) {
      if (!(error instanceof RecurringError)) throw error;
      if (error.code === 'notFound') throw new HttpError(404);
      return renderEditRecurring(req, res, access, { body: req.body, err: error.code });
    }
    res.redirect(303, `/app/o/${access.organizationId}/povtaryashti?ok=updated`);
  });

  router.post('/app/o/:orgId/povtaryashti/:id/:action', async (req, res) => {
    const access = await requireOrg(req, 'documents.issue');
    const action = req.params['action'];
    if (!isRecurringAction(action)) throw new HttpError(404);
    const id = param(req, 'id');
    let missed: string[];
    try {
      missed = await changeRecurring(access, req.principal!.user.id, id, action);
    } catch (error) {
      if (error instanceof RecurringError) {
        if (error.code === 'notFound') throw new HttpError(404);
        return res.redirect(303, `/app/o/${access.organizationId}/povtaryashti?err=${error.code}`);
      }
      throw error;
    }
    const note = missed.length > 0 ? `&propusnati=${missed.slice(-MAX_SKIPPED).join(',')}` : '';
    res.redirect(303, `/app/o/${access.organizationId}/povtaryashti?ok=${action}${note}`);
  });

  return router;
}
