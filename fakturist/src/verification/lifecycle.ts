import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { queueRefundNotice, unusedPaid, type RefundNotice } from '../billing/refund-notice.js';
import { DAY } from '../time.js';
import { LEGAL_RETENTION_MS } from '../legal/retention.js';
import { purgeableDeletedOrg } from '../legal/hold.js';

/**
 * Краят на непроверена регистрация (SPEC 105, 107; собственикът, 28.11.2026: „изтриване след 30 дни +
 * ръчно“): прекратяване на фирма, която не е издала нищо, — веднага за изтриване (ЕИК се освобождава) или
 * след 30 дни (отказ). Срокът — в deadline.ts. Заявките и файловете остават 5 години след изтриването (KEPT_AFTER_PURGE).
 */
const REJECT_GRACE_MS = 30 * DAY;

/** Същото условие като заявка — за да не запушват изключените работника по сроковете. */
export const NEVER_ISSUED = {
  documents: { none: {} },
  proformas: { none: {} },
  firmMandates: { none: {} },
} as const satisfies Prisma.OrganizationWhereInput;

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

/**
 * Прекратяване на непроверена фирма (под заключването ѝ, в транзакцията на решението). Платила фирма не си
 * отива без следа (общите условия, т. 11; одит 3, №3): мастърите получават писмо с неизползваното — веднъж,
 * при първото прекратяване. Връща сумата (центове) за одита.
 */
export async function terminateUnverified(
  tx: Prisma.TransactionClient,
  organizationId: string,
  now: Date,
  purgeNow: boolean,
): Promise<{ refundCents: number }> {
  const org = await tx.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { legalName: true, terminatedAt: true },
  });
  const unused = org.terminatedAt ? null : await unusedPaid(tx, organizationId, now);
  if (unused) {
    // `cause` избира текста на писмото (src/mail/unverified-refund-mail.ts).
    const notice: RefundNotice & { cause: 'unverified' } = {
      ...unused,
      cause: 'unverified',
      reason: 'legalRefused',
      organizationId,
      legalName: org.legalName,
      paidAt: unused.paidAt.toISOString(),
      dueBy: null,
    };
    await queueRefundNotice(tx, notice);
  }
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
  return { refundCents: unused?.amountCents ?? 0 };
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
