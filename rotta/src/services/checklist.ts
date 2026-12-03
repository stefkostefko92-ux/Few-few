import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { DeviceContext } from '../http/guards.js';
import type { Tx } from '../http/deps.js';
import { audit } from './audit.js';
import { recordReport } from './driver-reports.js';
import { lockTrip } from './trip-lock.js';

/** Чеклист преди тръгване (SPEC инв. 58): шаблонът на фирмата и попълването от шофьора. */

export const ChecklistBody = z.strictObject({
  required: z.boolean(),
  items: z
    .array(z.strictObject({ text: z.string().trim().min(1).max(200), critical: z.boolean() }))
    .max(40),
});

export const ChecklistSubmitOp = z.strictObject({
  opId: z.uuid(),
  type: z.literal('CHECKLIST_SUBMIT'),
  tripId: z.uuid(),
  templateId: z.uuid(),
  answers: z
    .array(
      z.strictObject({
        itemId: z.uuid(),
        ok: z.boolean(),
        note: z.string().trim().max(500).optional(),
      }),
    )
    .min(1)
    .max(40),
  submittedAt: z.iso.datetime({ offset: true }).transform((d) => new Date(d)),
});
export type ChecklistSubmitOp = z.infer<typeof ChecklistSubmitOp>;

export const templateSelect = {
  id: true,
  required: true,
  items: { orderBy: { seq: 'asc' }, select: { id: true, seq: true, text: true, critical: true } },
} as const;

export function activeTemplate(db: PrismaClient | Tx, companyId: string) {
  return db.checklistTemplate.findFirst({
    where: { companyId, active: true },
    orderBy: { createdAt: 'desc' },
    select: templateSelect,
  });
}

/** Нов шаблон вместо стария; празен списък — без чеклист. Старите попълвания сочат своята версия. */
export async function replaceTemplate(
  tx: Tx,
  companyId: string,
  userId: string,
  body: z.infer<typeof ChecklistBody>,
) {
  await tx.checklistTemplate.updateMany({
    where: { companyId, active: true },
    data: { active: false },
  });
  const created = body.items.length
    ? await tx.checklistTemplate.create({
        data: {
          companyId,
          required: body.required,
          createdById: userId,
          items: {
            create: body.items.map((i, n) => ({ seq: n + 1, text: i.text, critical: i.critical })),
          },
        },
        select: templateSelect,
      })
    : null;
  await audit(tx, {
    companyId,
    action: 'checklist.update',
    entity: 'ChecklistTemplate',
    entityId: created?.id ?? null,
    actorUserId: userId,
    meta: { items: body.items.length, required: body.required },
  });
  return created;
}

export type SubmitResult = 'APPLIED' | 'CONFLICT' | 'NOT_FOUND';

export async function applyChecklist(
  tx: Tx,
  dev: DeviceContext,
  op: ChecklistSubmitOp,
  now: Date,
  /** Новите сигнали към офиса (SPEC инв. 81). */
  reports: string[] = [],
): Promise<SubmitResult> {
  await lockTrip(tx, op.tripId, dev.companyId);
  const trip = await tx.trip.findFirst({
    where: { id: op.tripId, companyId: dev.companyId, driverId: dev.driverId },
    select: { id: true, checklistRun: { select: { id: true } } },
  });
  const template = await tx.checklistTemplate.findFirst({
    where: { id: op.templateId, companyId: dev.companyId },
    select: { id: true, items: { select: { id: true, critical: true } } },
  });
  if (!trip || !template) return 'NOT_FOUND';
  if (trip.checklistRun) return 'CONFLICT';
  // Всеки въпрос от версията точно веднъж.
  const asked = new Set(template.items.map((i) => i.id));
  const answered = new Set(op.answers.map((a) => a.itemId));
  if (
    answered.size !== op.answers.length ||
    answered.size !== asked.size ||
    [...answered].some((id) => !asked.has(id))
  ) {
    return 'CONFLICT';
  }
  const issues = op.answers.filter((a) => !a.ok).length;
  const critical = new Set(template.items.filter((i) => i.critical).map((i) => i.id));
  const submittedAt = op.submittedAt > now ? now : op.submittedAt;
  const run = await tx.checklistRun.create({
    data: {
      companyId: dev.companyId,
      tripId: trip.id,
      driverId: dev.driverId,
      deviceId: dev.deviceId,
      templateId: template.id,
      submittedAt,
      issues,
      answers: {
        create: op.answers.map((a) => ({ itemId: a.itemId, ok: a.ok, note: a.note || null })),
      },
    },
    select: { id: true },
  });
  await audit(tx, {
    companyId: dev.companyId,
    action: 'checklist.submit',
    entity: 'ChecklistRun',
    entityId: run.id,
    actorDeviceId: dev.deviceId,
    subjectDriverId: dev.driverId,
    meta: { tripId: trip.id, issues },
  });
  if (issues > 0) {
    const reportId = await recordReport(tx, {
      companyId: dev.companyId,
      driverId: dev.driverId,
      tripId: trip.id,
      stopId: null,
      kind: 'CHECKLIST',
      sourceKey: `CHECKLIST:${run.id}`,
      meta: {
        issues,
        critical: op.answers.filter((a) => !a.ok && critical.has(a.itemId)).length,
      },
      note: null,
      reportedAt: submittedAt,
    });
    if (reportId) reports.push(reportId);
  }
  return 'APPLIED';
}
