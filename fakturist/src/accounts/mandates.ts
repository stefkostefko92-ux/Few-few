import { prisma } from '../db.js';
import { audit } from '../audit.js';
import { HttpError } from '../auth/guards.js';
import { lockOrganization } from './transfer-core.js';
import { setVerification } from '../verification/status.js';

/**
 * Решение по пълномощно на кантора (чл. 113, ал. 7 ЗДДС). Потвърждава собственикът/администраторът на
 * фирмата-клиент или мастър акаунтът (когато фирмата няма собствен профил — тогава мастърът е проверил
 * писменото пълномощно и фирмата става потвърдена). Условният UPDATE не позволява двойно решение.
 */
export async function decideMandate(input: {
  mandateId: string;
  actorId: string;
  decision: 'approve' | 'revoke';
  /** Фирмата, от чието име се решава (собственикът); null — мастър акаунтът. */
  clientOrgId: string | null;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const mandate = await tx.clientMandate.findUnique({
      where: { id: input.mandateId },
      include: { client: { select: { id: true, _count: { select: { memberships: true } } } } },
    });
    if (!mandate) throw new HttpError(404);
    if (input.clientOrgId !== null && mandate.clientId !== input.clientOrgId)
      throw new HttpError(404);
    // Оттеглянето — под заключването на фирмата, като приемането на предаване от кантората
    // (`decideFirmHandover`): двете не се разминават (Разбивача, 25.11.2026).
    if (input.decision === 'revoke') await lockOrganization(tx, mandate.clientId);
    // Собственик „за проверка“ или фирма със спор за собствеността не дава пълномощно — иначе забраната да
    // издава пряко се заобикаля през кантора (Разбивача, Н2, 16.12.2026). Мастърът (clientOrgId null) — може.
    if (input.decision === 'approve' && input.clientOrgId !== null) {
      await lockOrganization(tx, mandate.clientId);
      const client = await tx.organization.findUniqueOrThrow({
        where: { id: mandate.clientId },
        select: { ownerReviewPendingAt: true, ownershipLockedAt: true },
      });
      if (client.ownerReviewPendingAt || client.ownershipLockedAt) throw new HttpError(409);
    }
    // Към изтрита, прекратена или отказана фирма пълномощно не се потвърждава и от мастъра (SPEC 66, 105).
    if (input.decision === 'approve') {
      const client = await tx.organization.findUniqueOrThrow({
        where: { id: mandate.clientId },
        select: { deletedAt: true, terminatedAt: true, verificationStatus: true },
      });
      if (client.deletedAt || client.terminatedAt || client.verificationStatus === 'REJECTED') {
        throw new HttpError(409, 'closed');
      }
    }
    const from = input.decision === 'approve' ? 'PENDING' : undefined;
    const updated = await tx.clientMandate.updateMany({
      where: {
        id: mandate.id,
        ...(from ? { status: from } : { status: { not: 'REVOKED' } }),
      },
      data:
        input.decision === 'approve'
          ? { status: 'ACTIVE' }
          : { status: 'REVOKED', revokedAt: new Date() },
    });
    if (updated.count !== 1) throw new HttpError(409);
    // Оттеглено пълномощно → и поканите на кантората към собственик по него падат (иначе поканеният
    // от нея имейл става собственик след оттеглянето).
    if (input.decision === 'revoke') {
      // И чакащото предложение фирмата да мине към тази кантора (SPEC 86) — без пълномощно не се поема.
      await tx.firmHandover.updateMany({
        where: { organizationId: mandate.clientId, firmId: mandate.firmId, status: 'PENDING' },
        data: { status: 'REVOKED', decidedAt: new Date() },
      });
      const invites = await tx.transferInvite.findMany({
        where: { mandateId: mandate.id, acceptedAt: null, revokedAt: null },
        select: { id: true },
      });
      if (invites.length > 0) {
        const now = new Date();
        await tx.transferInvite.updateMany({
          where: { id: { in: invites.map((invite) => invite.id) }, acceptedAt: null },
          data: { revokedAt: now },
        });
        for (const invite of invites) {
          await tx.notification.updateMany({
            where: {
              kind: 'transfer.invite',
              status: 'PENDING',
              payload: { path: ['inviteId'], equals: invite.id },
            },
            data: { status: 'FAILED', lastError: 'Пълномощното е оттеглено.' },
          });
        }
      }
    }
    // Мастърът потвърждава пълномощно за фирма без профил → проверил е и самата фирма.
    if (
      input.decision === 'approve' &&
      input.clientOrgId === null &&
      mandate.client._count.memberships === 0
    ) {
      // Проверката на фирмата (SPEC 106): един преход за статуса и `verifiedAt`.
      const client = await tx.organization.findUniqueOrThrow({
        where: { id: mandate.clientId },
        select: { verificationStatus: true, verifiedAt: true },
      });
      if (client.verificationStatus === 'EXEMPT') {
        if (!client.verifiedAt) {
          await tx.organization.update({
            where: { id: mandate.clientId },
            data: { verifiedAt: new Date() },
          });
        }
      } else {
        await setVerification(tx, mandate.clientId, 'APPROVED');
      }
    }
    await audit(tx, {
      actorId: input.actorId,
      organizationId: mandate.clientId,
      action: input.decision === 'approve' ? 'mandate.approved' : 'mandate.revoked',
      targetType: 'ClientMandate',
      targetId: mandate.id,
      details: { firmId: mandate.firmId, byMaster: input.clientOrgId === null },
    });
  });
}
