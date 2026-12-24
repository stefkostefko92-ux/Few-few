import { prisma } from '../db.js';
import { audit } from '../audit.js';
import type { OrgAccess } from '../auth/guards.js';
import { sofiaToday } from '../time.js';
import { dueRequired } from './due.js';
import { findRecurring, RecurringError } from './recurring.js';
import { addDays, nextAfter, periodKey, runsBetween } from './schedule.js';

const TRANSITIONS = {
  pause: { from: ['ACTIVE'], to: 'PAUSED' },
  resume: { from: ['PAUSED'], to: 'ACTIVE' },
  end: { from: ['ACTIVE', 'PAUSED'], to: 'ENDED' },
} as const;
export type RecurringAction = keyof typeof TRANSITIONS;

export function isRecurringAction(value: unknown): value is RecurringAction {
  return typeof value === 'string' && Object.hasOwn(TRANSITIONS, value);
}

/**
 * Пауза, продължаване (с грешките нулирани), край — условен запис срещу работника. Връща ключовете на
 * периодите, които продължаването прескача без издаден документ (одит 2, №16) — човекът ги издава ръчно.
 */
export async function changeRecurring(
  access: OrgAccess,
  actorId: string,
  id: string,
  action: RecurringAction,
  today = sofiaToday(),
): Promise<string[]> {
  const current = await findRecurring(access, id);
  const step = TRANSITIONS[action];
  if (action === 'resume' && current.dueDays === null && dueRequired(current.template)) {
    throw new RecurringError('dueRequired');
  }
  // След пауза пропуснатите периоди не се издават със закъснение — графикът продължава от днес нататък.
  const next = current.nextRunOn.toISOString().slice(0, 10);
  const resumeOn =
    action === 'resume' && next < today
      ? nextAfter(next, current.frequency, current.anchorDay, addDays(today, -1))
      : null;
  const skipped = resumeOn ? await skippedPeriods(current, next, resumeOn) : [];
  await prisma.$transaction(async (tx) => {
    const updated = await tx.recurringInvoice.updateMany({
      where: { id: current.id, status: { in: [...step.from] } },
      data: {
        status: step.to,
        ...(action === 'resume' ? { failures: 0, lastError: null } : {}),
        ...(resumeOn ? { nextRunOn: new Date(`${resumeOn}T00:00:00Z`) } : {}),
      },
    });
    if (updated.count !== 1) throw new RecurringError('state');
    await audit(tx, {
      actorId,
      organizationId: access.organizationId,
      action: `recurring.${action}`,
      targetType: 'RecurringInvoice',
      targetId: current.id,
      ...(skipped.length > 0 ? { details: { skipped: skipped.join(', ') } } : {}),
    });
  });
  return skipped;
}

async function skippedPeriods(
  template: Awaited<ReturnType<typeof findRecurring>>,
  from: string,
  until: string,
): Promise<string[]> {
  const end = template.endOn?.toISOString().slice(0, 10);
  const keys = runsBetween(from, template.frequency, template.anchorDay, until)
    .filter((run) => !end || run <= end)
    .map((run) => periodKey(run, template.frequency));
  const issued = await prisma.document.findMany({
    where: { recurringId: template.id, recurringPeriod: { in: keys } },
    select: { recurringPeriod: true },
  });
  const done = new Set(issued.map((d) => d.recurringPeriod));
  return keys.filter((key) => !done.has(key));
}
