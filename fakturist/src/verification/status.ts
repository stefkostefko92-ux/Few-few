import { randomInt } from 'node:crypto';
import type { Prisma, VerificationStatus } from '@prisma/client';
import { HttpError } from '../auth/guards.js';
import { config } from '../config.js';

/**
 * Проверката на фирмата (SPEC 100–108; собственикът, 28.11.2026): издава само фирма в EXEMPT или APPROVED.
 * Преходите — само през `setVerification`: той пише и `verifiedAt` (шкафчето и Peppol го четат) — една
 * истина вместо две (Разбивача, Н1).
 */
export const ISSUABLE: readonly VerificationStatus[] = ['EXEMPT', 'APPROVED'];

export const canIssue = (status: VerificationStatus): boolean => ISSUABLE.includes(status);

/** Проверката при издаване е включена (изключва се само в тестове и разработка). */
export const verificationEnforced = (): boolean => config().VERIFICATION_REQUIRED;

/**
 * Под заключването на фирмата (recheckAccess, поръчката на план): всяка от фирмите трябва да може да
 * издава — иначе 409 `unverified`. Собственик „за проверка“ не издава пряко (`ownerReview`).
 */
export async function assertIssuable(
  tx: Prisma.TransactionClient,
  organizationIds: string[],
  options: { direct?: boolean } = {},
): Promise<void> {
  if (!verificationEnforced()) return;
  const orgs = await tx.organization.findMany({
    where: { id: { in: organizationIds } },
    select: { id: true, verificationStatus: true, ownerReviewPendingAt: true },
  });
  if (
    orgs.length !== organizationIds.length ||
    orgs.some((org) => !canIssue(org.verificationStatus))
  ) {
    throw new HttpError(409, 'unverified');
  }
  if (options.direct && orgs.some((org) => org.ownerReviewPendingAt !== null)) {
    throw new HttpError(409, 'unverified');
  }
}

/**
 * Единственият запис на статуса. APPROVED → `verifiedAt` (ако го няма); REQUIRED → нов срок за документите
 * (SPEC 107) и без `verifiedAt`; SUBMITTED/REJECTED → без `verifiedAt`; EXEMPT → `verifiedAt` не се пипа.
 * Всеки преход освен подаването затваря отворената заявка (CLOSED): решението по нея вече е взето по друг
 * път („Отнеми собствеността“, прехвърляне, пълномощно от мастъра) и старите документи не я решават.
 */
export async function setVerification(
  tx: Prisma.TransactionClient,
  organizationId: string,
  status: VerificationStatus,
  now: Date = new Date(),
): Promise<void> {
  const current = await tx.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { verifiedAt: true, verificationCode: true },
  });
  const data: Prisma.OrganizationUpdateInput = { verificationStatus: status };
  if (status === 'APPROVED') {
    data.verifiedAt = current.verifiedAt ?? now;
    data.verificationRequiredSince = null;
    data.verificationRemindedAt = null;
  } else if (status === 'REQUIRED') {
    data.verifiedAt = null;
    data.verificationRequiredSince = now;
    data.verificationRemindedAt = null;
    // Фирмите отпреди проверката (EXEMPT) нямат код, а образците го носят (одит 3, №8).
    if (!current.verificationCode) data.verificationCode = newVerificationCode();
  } else if (status === 'SUBMITTED' || status === 'REJECTED') {
    data.verifiedAt = null;
  }
  await tx.organization.update({ where: { id: organizationId }, data });
  if (status !== 'SUBMITTED') {
    await tx.verificationRequest.updateMany({
      where: { organizationId, status: 'SUBMITTED' },
      data: { status: 'CLOSED', decidedAt: now },
    });
  }
}

/** Без 0/O, 1/I/L — четат се от хартия. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** Кодът в образците (SPEC 102): FKT-XXXX-XXXX, ~40 бита — свързва подписания документ с регистрацията. */
export function newVerificationCode(): string {
  const part = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `FKT-${part()}-${part()}`;
}

/** Полетата на новосъздадена фирма — регистрация или клиент на кантора. */
export const newOrganizationVerification = (now: Date = new Date()) => ({
  verificationStatus: 'REQUIRED' as const,
  verificationCode: newVerificationCode(),
  verificationRequiredSince: now,
});
