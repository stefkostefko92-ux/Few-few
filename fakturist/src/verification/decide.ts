import type { Prisma, VerificationRejectReason } from '@prisma/client';
import { prisma } from '../db.js';
import { audit } from '../audit.js';
import { lockOrganization } from '../accounts/transfer-core.js';
import { purgeTerminated } from '../accounts/termination-purge.js';
import { neverIssued, terminateUnverified } from './lifecycle.js';
import { setVerification } from './status.js';
import { VerificationError } from './submit.js';

/**
 * Решенията на мастъра (SPEC 105–107): „Одобри“, „Поискай още“, „Откажи“ по заявка (условен запис по
 * id-то И състоянието — остарял раздел не решава); „Отнеми проверката“; „Изтрий файла“ (лична карта /
 * открито ЕГН); „Освободи ЕИК“. Всичко под заключването на фирмата, с одит и писмо.
 */
export type Decision = 'approve' | 'needsMore' | 'reject';

const cleanNote = (note: string | undefined): string | null => {
  const value = (note ?? '').replace(/\s+/g, ' ').trim();
  return value.length >= 10 && value.length <= 500 ? value : null;
};

async function notify(
  tx: Prisma.TransactionClient,
  kind: string,
  toEmail: string | null,
  organizationId: string,
  payload: Prisma.InputJsonValue,
): Promise<void> {
  if (!toEmail) return;
  await tx.notification.create({ data: { kind, toEmail, organizationId, payload } });
}

export async function decideVerification(input: {
  requestId: string;
  actorId: string;
  decision: Decision;
  note?: string;
  rejectReason?: VerificationRejectReason;
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  const note = cleanNote(input.note);
  if (input.decision !== 'approve' && !note) throw new VerificationError('note');
  if (input.decision === 'reject' && !input.rejectReason) throw new VerificationError('note');
  await prisma.$transaction(async (tx) => {
    const request = await tx.verificationRequest.findUnique({
      where: { id: input.requestId },
      select: {
        id: true,
        organizationId: true,
        mandateId: true,
        viaFirmId: true,
        submittedBy: { select: { email: true } },
        organization: { select: { legalName: true, eik: true } },
      },
    });
    if (!request) throw new VerificationError('notFound');
    await lockOrganization(tx, request.organizationId);
    // Решава се само заявка на фирма, която чака точно нея (иначе статусът е сменен по друг път).
    const organization = await tx.organization.findUniqueOrThrow({
      where: { id: request.organizationId },
      select: { verificationStatus: true, ownerReviewPendingAt: true },
    });
    if (organization.verificationStatus !== 'SUBMITTED') throw new VerificationError('state');
    const status =
      input.decision === 'approve'
        ? 'APPROVED'
        : input.decision === 'needsMore'
          ? 'NEEDS_MORE'
          : 'REJECTED';
    const claimed = await tx.verificationRequest.updateMany({
      where: { id: request.id, status: 'SUBMITTED' },
      data: {
        status,
        decidedAt: now,
        decidedById: input.actorId,
        decisionNote: note,
        rejectReason: input.decision === 'reject' ? input.rejectReason! : null,
      },
    });
    if (claimed.count !== 1) throw new VerificationError('state');
    const orgId = request.organizationId;
    const base = { legalName: request.organization.legalName, organizationId: orgId };
    const to = request.submittedBy?.email ?? null;
    let refundCents = 0;
    if (input.decision === 'approve') {
      await setVerification(tx, orgId, 'APPROVED', now);
      // Пълномощното на кантората от заявката (SPEC 106) — в сила с одобрението.
      if (request.mandateId) {
        await tx.clientMandate.updateMany({
          where: { id: request.mandateId, clientId: orgId, status: 'PENDING' },
          data: { status: 'ACTIVE' },
        });
      }
      // Собственик „за проверка“ още не издава пряко — писмото го казва (одит 3, №9); кантората може.
      const ownerReview = organization.ownerReviewPendingAt !== null && request.viaFirmId === null;
      await notify(tx, 'verification.approved', to, orgId, { ...base, ownerReview });
    } else if (input.decision === 'needsMore') {
      await setVerification(tx, orgId, 'REQUIRED', now);
      await notify(tx, 'verification.needsMore', to, orgId, {
        ...base,
        firmId: request.viaFirmId,
        note: note!,
      });
    } else {
      await setVerification(tx, orgId, 'REJECTED', now);
      if (request.organization.eik) {
        await tx.verificationRejection.create({
          data: { eik: request.organization.eik, reason: input.rejectReason!, rejectedAt: now },
        });
      }
      ({ refundCents } = await terminateUnverified(tx, orgId, now, false));
      await notify(tx, 'verification.rejected', to, orgId, { ...base, note: note! });
    }
    await audit(tx, {
      actorId: input.actorId,
      organizationId: orgId,
      action: `verification.${input.decision}`,
      targetType: 'VerificationRequest',
      targetId: request.id,
      details: {
        mandateId: request.mandateId,
        rejectReason: input.rejectReason ?? null,
        ...(input.decision === 'reject' ? { refundCents } : {}),
      },
    });
  });
}

/** „Отнеми проверката“ (Разбивача, Н2): APPROVED/EXEMPT → REQUIRED; издадените остават. */
export async function revokeVerification(input: {
  organizationId: string;
  actorId: string;
  note: string;
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  const note = cleanNote(input.note);
  if (!note) throw new VerificationError('note');
  await prisma.$transaction(async (tx) => {
    await lockOrganization(tx, input.organizationId);
    const org = await tx.organization.findUniqueOrThrow({
      where: { id: input.organizationId },
      select: { verificationStatus: true, legalName: true, deletedAt: true },
    });
    if (org.deletedAt) throw new VerificationError('notFound');
    if (org.verificationStatus !== 'APPROVED' && org.verificationStatus !== 'EXEMPT') {
      throw new VerificationError('state');
    }
    await setVerification(tx, input.organizationId, 'REQUIRED', now);
    const owners = await tx.membership.findMany({
      where: { organizationId: input.organizationId, role: 'OWNER', user: { disabledAt: null } },
      select: { user: { select: { email: true } } },
    });
    for (const owner of owners) {
      await notify(tx, 'verification.revoked', owner.user.email, input.organizationId, {
        legalName: org.legalName,
        organizationId: input.organizationId,
        note,
      });
    }
    await audit(tx, {
      actorId: input.actorId,
      organizationId: input.organizationId,
      action: 'verification.revoked',
      targetType: 'Organization',
      targetId: input.organizationId,
      details: { from: org.verificationStatus },
    });
  });
}

/** „Изтрий файла“ — лична карта или открито ЕГН (Правният Разбирач, H2): съдържанието — веднага. */
export async function deleteVerificationFile(input: {
  fileId: string;
  actorId: string;
  reason: 'identityDocument' | 'personalNumber';
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  await prisma.$transaction(async (tx) => {
    const file = await tx.verificationFile.findUnique({
      where: { id: input.fileId },
      select: { id: true, organizationId: true, requestId: true },
    });
    if (!file) throw new VerificationError('notFound');
    const done = await tx.verificationFile.updateMany({
      where: { id: file.id, deletedAt: null },
      data: { content: null, deletedAt: now, deletedReason: input.reason },
    });
    if (done.count !== 1) throw new VerificationError('state');
    await audit(tx, {
      actorId: input.actorId,
      organizationId: file.organizationId,
      action: 'verification.file.deleted',
      targetType: 'VerificationFile',
      targetId: file.id,
      details: { reason: input.reason, requestId: file.requestId },
    });
  });
}

/**
 * „Освободи ЕИК“ (SPEC 107): непроверена фирма, която не е издавала, — прекратена и изтрита веднага, за
 * да се регистрира истинската. Заявките ѝ остават 5 години (KEPT_AFTER_PURGE).
 */
export async function releaseEik(input: {
  organizationId: string;
  actorId: string;
  note: string;
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  const note = cleanNote(input.note);
  if (!note) throw new VerificationError('note');
  await prisma.$transaction(async (tx) => {
    await lockOrganization(tx, input.organizationId);
    const org = await tx.organization.findUniqueOrThrow({
      where: { id: input.organizationId },
      select: { verificationStatus: true, deletedAt: true },
    });
    if (org.deletedAt) throw new VerificationError('notFound');
    if (org.verificationStatus === 'APPROVED' || org.verificationStatus === 'EXEMPT') {
      throw new VerificationError('state');
    }
    if (!(await neverIssued(tx, input.organizationId))) throw new VerificationError('state');
    await tx.verificationRequest.updateMany({
      where: { organizationId: input.organizationId, status: 'SUBMITTED' },
      data: { status: 'REJECTED', decidedAt: now, decidedById: input.actorId, decisionNote: note },
    });
    const { refundCents } = await terminateUnverified(tx, input.organizationId, now, true);
    await audit(tx, {
      actorId: input.actorId,
      organizationId: input.organizationId,
      action: 'verification.eikReleased',
      targetType: 'Organization',
      targetId: input.organizationId,
      details: { refundCents },
    });
  });
  await purgeTerminated(now);
}
