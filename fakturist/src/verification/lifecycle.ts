import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { audit } from '../audit.js';
import { purgeTerminated } from '../accounts/termination-purge.js';
import { DAY } from '../time.js';
import { LEGAL_RETENTION_MS } from '../legal/retention.js';
import { purgeableDeletedOrg } from '../legal/hold.js';

/**
 * Краят на непроверена регистрация (SPEC 105, 107; собственикът, 28.11.2026: „изтриване след 30 дни +
 * ръчно“): прекратяване на фирма, която не е издала нищо, — веднага за изтриване (ЕИК се освобождава) или
 * след 30 дни (отказ). Заявките и файловете остават 5 години след изтриването (KEPT_AFTER_PURGE).
 */
export const VERIFICATION_DEADLINE_MS = 30 * DAY;
export const VERIFICATION_REMINDER_MS = 23 * DAY;
const REJECT_GRACE_MS = 30 * DAY;

/** Може ли да се изтрие веднага: не е издавала (документи, проформи) и не е кантора с клиенти. */
export async function neverIssued(
  tx: Prisma.TransactionClient,
  organizationId: string,
): Promise<boolean> {
  const [documents, proformas, mandates] = await Promise.all([
    tx.document.count({ where: { organizationId } }),
    tx.proforma.count({ where: { organizationId } }),
    tx.clientMandate.count({ where: { firmId: organizationId } }),
  ]);
  return documents === 0 && proformas === 0 && mandates === 0;
}

/** Прекратяване на непроверена фирма (под заключването ѝ, в транзакцията на решението). */
export async function terminateUnverified(
  tx: Prisma.TransactionClient,
  organizationId: string,
  now: Date,
  purgeNow: boolean,
): Promise<void> {
  await tx.organization.update({
    where: { id: organizationId },
    data: {
      terminatedAt: now,
      purgeAfter: purgeNow ? now : new Date(now.getTime() + REJECT_GRACE_MS),
    },
  });
  // Чакащите пълномощия на кантори към нея — отказани; поканите, ключовете — оттеглени.
  await tx.clientMandate.updateMany({
    where: { clientId: organizationId, status: 'PENDING' },
    data: { status: 'REVOKED', revokedAt: now },
  });
  await tx.transferInvite.updateMany({
    where: { organizationId, acceptedAt: null, revokedAt: null },
    data: { revokedAt: now },
  });
  await tx.memberInvite.updateMany({
    where: { organizationId, acceptedAt: null, revokedAt: null },
    data: { revokedAt: now },
  });
  await tx.apiKey.updateMany({
    where: { organizationId, revokedAt: null },
    data: { revokedAt: now },
  });
}

async function ownerEmails(
  tx: Prisma.TransactionClient,
  organizationId: string,
): Promise<string[]> {
  const owners = await tx.membership.findMany({
    where: { organizationId, role: 'OWNER', user: { disabledAt: null } },
    select: { user: { select: { email: true } } },
  });
  return owners.map((owner) => owner.user.email);
}

/**
 * Работникът по сроковете: непроверени без подадена заявка — напомняне на 23-тия ден, изтриване на 30-тия
 * (само ако не са издавали; иначе остават за мастъра). Срокът тече от `verificationRequiredSince`.
 */
export async function expireUnverified(
  now: Date = new Date(),
): Promise<{ reminded: number; expired: number }> {
  let reminded = 0;
  let expired = 0;
  const remind = await prisma.organization.findMany({
    where: {
      verificationStatus: 'REQUIRED',
      deletedAt: null,
      terminatedAt: null,
      ownershipLockedAt: null,
      verificationRemindedAt: null,
      verificationRequiredSince: {
        lte: new Date(now.getTime() - VERIFICATION_REMINDER_MS),
        gt: new Date(now.getTime() - VERIFICATION_DEADLINE_MS),
      },
    },
    select: { id: true, legalName: true, verificationRequiredSince: true },
    take: 200,
  });
  for (const org of remind) {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.organization.updateMany({
        where: { id: org.id, verificationRemindedAt: null, verificationStatus: 'REQUIRED' },
        data: { verificationRemindedAt: now },
      });
      if (claimed.count !== 1) return;
      const deadline = new Date(
        org.verificationRequiredSince!.getTime() + VERIFICATION_DEADLINE_MS,
      );
      for (const email of await ownerEmails(tx, org.id)) {
        await tx.notification.create({
          data: {
            kind: 'verification.reminder',
            toEmail: email,
            organizationId: org.id,
            payload: {
              legalName: org.legalName,
              organizationId: org.id,
              deadline: deadline.toISOString(),
            },
          },
        });
      }
      reminded += 1;
    });
  }
  const due = await prisma.organization.findMany({
    where: {
      verificationStatus: 'REQUIRED',
      deletedAt: null,
      terminatedAt: null,
      ownershipLockedAt: null,
      verificationRequiredSince: { lte: new Date(now.getTime() - VERIFICATION_DEADLINE_MS) },
    },
    select: { id: true, legalName: true },
    take: 200,
  });
  for (const org of due) {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${org.id} FOR NO KEY UPDATE`;
      const current = await tx.organization.findUniqueOrThrow({
        where: { id: org.id },
        select: { verificationStatus: true, terminatedAt: true },
      });
      if (current.verificationStatus !== 'REQUIRED' || current.terminatedAt) return;
      if (!(await neverIssued(tx, org.id))) return;
      const emails = await ownerEmails(tx, org.id);
      await terminateUnverified(tx, org.id, now, true);
      for (const email of emails) {
        await tx.notification.create({
          data: {
            kind: 'verification.expired',
            toEmail: email,
            // Без връзка към фирмата: изтриването веднага след това би взело и писмото.
            organizationId: null,
            payload: { legalName: org.legalName, organizationId: org.id },
          },
        });
      }
      await audit(tx, {
        actorId: null,
        organizationId: org.id,
        action: 'verification.expired',
        targetType: 'Organization',
        targetId: org.id,
      });
      expired += 1;
    });
  }
  if (expired > 0) await purgeTerminated(now);
  return { reminded, expired };
}

/** Срокът от политиката (SPEC 103, 105): заявките и файловете на изтрита фирма и историята на отказите. */
export async function purgeVerificationRecords(
  now: Date = new Date(),
): Promise<{ requests: number; rejections: number }> {
  const before = new Date(now.getTime() - LEGAL_RETENTION_MS);
  const requests = await prisma.verificationRequest.deleteMany({
    where: { organization: purgeableDeletedOrg(before) },
  });
  const rejections = await prisma.verificationRejection.deleteMany({
    where: { rejectedAt: { lt: before } },
  });
  return { requests: requests.count, rejections: rejections.count };
}
