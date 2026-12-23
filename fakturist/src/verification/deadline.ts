import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { audit } from '../audit.js';
import { errorMessage, logger } from '../logger.js';
import { managerEmails } from '../accounts/handover-core.js';
import { purgeTerminated } from '../accounts/termination-purge.js';
import { DAY } from '../time.js';
import { NEVER_ISSUED, neverIssued, terminateUnverified } from './lifecycle.js';

/**
 * Срокът за документите (SPEC 107): непроверени без подадена заявка — напомняне на 23-тия ден, изтриване на
 * 30-тия (само ако не са издавали; иначе остават за мастъра и напомнянето не говори за изтриване). Срокът
 * тече от `verificationRequiredSince`. Грешка при една фирма не спира останалите (одит 3, №22).
 */
export const VERIFICATION_DEADLINE_MS = 30 * DAY;
export const VERIFICATION_REMINDER_MS = 23 * DAY;
const PAGE = 200;

type Recipients = {
  emails: string[];
  /** Кантората, до която е писмото; null — собствениците. */ firmId: string | null;
};

/** Собствениците; клиент на кантора без собственик — управителите на кантората, която го е добавила. */
async function recipients(
  tx: Prisma.TransactionClient,
  organizationId: string,
): Promise<Recipients> {
  const owners = await tx.membership.findMany({
    where: { organizationId, role: 'OWNER', user: { disabledAt: null } },
    select: { user: { select: { email: true } } },
  });
  if (owners.length > 0) return { emails: owners.map((owner) => owner.user.email), firmId: null };
  const { createdByFirmId } = await tx.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { createdByFirmId: true },
  });
  if (!createdByFirmId) return { emails: [], firmId: null };
  // Кантора с оттеглено пълномощно или прекратена вече няма общо с фирмата.
  const mandate = await tx.clientMandate.count({
    where: {
      firmId: createdByFirmId,
      clientId: organizationId,
      status: { in: ['PENDING', 'ACTIVE'] },
      firm: { terminatedAt: null, deletedAt: null },
    },
  });
  if (mandate === 0) return { emails: [], firmId: null };
  return { emails: await managerEmails(tx, createdByFirmId), firmId: createdByFirmId };
}

/** Всяка фирма по условието — на страници по id, всяка поотделно; паднала се записва и се опитва пак утре. */
async function forEachOrganization(
  where: Prisma.OrganizationWhereInput,
  run: (organizationId: string) => Promise<void>,
): Promise<void> {
  let after = '';
  for (;;) {
    const page = await prisma.organization.findMany({
      where: { AND: [where, { id: { gt: after } }] },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: PAGE,
    });
    for (const { id } of page) {
      try {
        await run(id);
      } catch (error) {
        logger.error(
          { err: errorMessage(error), organizationId: id },
          'срокът за проверка не мина',
        );
      }
    }
    if (page.length < PAGE) return;
    after = page[page.length - 1]!.id;
  }
}

async function remind(organizationId: string, now: Date): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.organization.updateMany({
      where: { id: organizationId, verificationRemindedAt: null, verificationStatus: 'REQUIRED' },
      data: { verificationRemindedAt: now },
    });
    if (claimed.count !== 1) return false;
    const org = await tx.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { legalName: true, verificationRequiredSince: true },
    });
    const deadline = new Date(
      (org.verificationRequiredSince ?? now).getTime() + VERIFICATION_DEADLINE_MS,
    );
    const deletes = await neverIssued(tx, organizationId);
    const { emails, firmId } = await recipients(tx, organizationId);
    for (const toEmail of emails) {
      await tx.notification.create({
        data: {
          kind: 'verification.reminder',
          toEmail,
          organizationId,
          payload: {
            legalName: org.legalName,
            organizationId,
            deadline: deadline.toISOString(),
            deletes,
            firmId,
          },
        },
      });
    }
    return true;
  });
}

async function expire(organizationId: string, now: Date): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR NO KEY UPDATE`;
    const org = await tx.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { legalName: true, verificationStatus: true, terminatedAt: true },
    });
    if (org.verificationStatus !== 'REQUIRED' || org.terminatedAt) return false;
    if (!(await neverIssued(tx, organizationId))) return false;
    const { emails, firmId } = await recipients(tx, organizationId);
    const { refundCents } = await terminateUnverified(tx, organizationId, now, true);
    for (const toEmail of emails) {
      await tx.notification.create({
        data: {
          kind: 'verification.expired',
          toEmail,
          // Без връзка към фирмата: изтриването веднага след това би взело и писмото.
          organizationId: null,
          payload: { legalName: org.legalName, organizationId, firmId },
        },
      });
    }
    await audit(tx, {
      actorId: null,
      organizationId,
      action: 'verification.expired',
      targetType: 'Organization',
      targetId: organizationId,
      details: { refundCents },
    });
    return true;
  });
}

export async function expireUnverified(
  now: Date = new Date(),
): Promise<{ reminded: number; expired: number }> {
  let reminded = 0;
  let expired = 0;
  const waiting = {
    verificationStatus: 'REQUIRED',
    deletedAt: null,
    terminatedAt: null,
    ownershipLockedAt: null,
  } as const;
  const before = (ms: number) => new Date(now.getTime() - ms);
  await forEachOrganization(
    {
      ...waiting,
      verificationRemindedAt: null,
      verificationRequiredSince: {
        lte: before(VERIFICATION_REMINDER_MS),
        gt: before(VERIFICATION_DEADLINE_MS),
      },
    },
    async (id) => {
      if (await remind(id, now)) reminded += 1;
    },
  );
  await forEachOrganization(
    {
      ...waiting,
      ...NEVER_ISSUED,
      verificationRequiredSince: { lte: before(VERIFICATION_DEADLINE_MS) },
    },
    async (id) => {
      if (await expire(id, now)) expired += 1;
    },
  );
  if (expired > 0) await purgeTerminated(now);
  return { reminded, expired };
}
