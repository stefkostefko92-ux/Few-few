import type { Prisma } from '@prisma/client';

/**
 * Фактура със сума за плащане иска падеж или условия за плащане (BR-CO-25). Шаблон без условия няма откъде да
 * вземе падеж, освен от „Падеж след (дни)“ — без тях всяко издаване би било отказано (одит 2, №2).
 */
export function dueRequired(template: unknown): boolean {
  const terms = (template as { paymentTerms?: unknown } | null)?.paymentTerms;
  return typeof terms !== 'string' || terms.trim() === '';
}

/**
 * Шаблонът спря сам → писмо до собствениците и администраторите на фирмата, а създаденият по пълномощно — и до
 * тези на кантората, докато пълномощното ѝ действа (след оттегляне тя не получава нищо за клиента).
 */
export async function queuePausedNotice(
  tx: Prisma.TransactionClient,
  template: { id: string; organizationId: string; viaFirmId: string | null },
  reason: string,
): Promise<void> {
  const firm =
    template.viaFirmId &&
    (await tx.clientMandate.findFirst({
      where: { firmId: template.viaFirmId, clientId: template.organizationId, status: 'ACTIVE' },
      select: { firmId: true },
    }));
  const members = await tx.membership.findMany({
    where: {
      organizationId: { in: [template.organizationId, ...(firm ? [firm.firmId] : [])] },
      role: { in: ['OWNER', 'ADMIN'] },
      user: { disabledAt: null },
    },
    select: { user: { select: { email: true } } },
  });
  const emails = [...new Set(members.map((m) => m.user.email))];
  if (emails.length === 0) return;
  await tx.notification.createMany({
    data: emails.map((toEmail) => ({
      kind: 'org.recurringPaused',
      toEmail,
      organizationId: template.organizationId,
      payload: { recurringId: template.id, reason },
    })),
  });
}
