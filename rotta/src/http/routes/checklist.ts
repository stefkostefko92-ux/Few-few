import { Router } from 'express';
import { activeTemplate, ChecklistBody, replaceTemplate } from '../../services/checklist.js';
import { notFound, parse, uuidParam } from '../errors.js';
import { companyOf, deviceOf, deviceSession, officeOf, requireRole } from '../guards.js';
import type { AppDeps } from '../deps.js';

/** Чеклист преди тръгване (SPEC инв. 58): шаблонът (офис) и попълването на един курс. */
export function checklistRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/checklist', requireRole('VIEWER'), async (_req, res) => {
    res.json({ template: await activeTemplate(deps.db, companyOf(res)) });
  });

  r.put('/checklist', requireRole('MANAGER'), async (req, res) => {
    const body = parse(ChecklistBody, req.body);
    const template = await deps.db.$transaction((tx) =>
      replaceTemplate(tx, companyOf(res), officeOf(res).userId, body),
    );
    res.json({ template });
  });

  r.get('/trips/:id/checklist', requireRole('VIEWER'), async (req, res) => {
    const companyId = companyOf(res);
    const trip = await deps.db.trip.findFirst({
      where: { id: uuidParam(req), companyId },
      select: {
        checklistRun: {
          select: {
            submittedAt: true,
            issues: true,
            answers: {
              orderBy: { item: { seq: 'asc' } },
              select: { ok: true, note: true, item: { select: { text: true, critical: true } } },
            },
          },
        },
      },
    });
    if (!trip) throw notFound();
    const run = trip.checklistRun;
    res.json({
      run: run
        ? {
            submittedAt: run.submittedAt,
            issues: run.issues,
            answers: run.answers.map((a) => ({
              text: a.item.text,
              critical: a.item.critical,
              ok: a.ok,
              note: a.note,
            })),
          }
        : null,
    });
  });

  return r;
}

/** Телефонът взима активния шаблон; попълването е CHECKLIST_SUBMIT в /sync. */
export function driverChecklistRoutes(deps: AppDeps): Router {
  const r = Router();
  r.get('/checklist', deviceSession(deps), async (_req, res) => {
    res.json({ template: await activeTemplate(deps.db, deviceOf(res).companyId) });
  });
  return r;
}
