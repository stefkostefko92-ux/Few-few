import type { Prisma } from '@prisma/client';

/** Ролите, които получават писмо за шкафчето (и счетоводителите на кантората по пълномощно). */
const NOTIFY_ROLES = ['OWNER', 'ADMIN', 'ACCOUNTANT'] as const;

const MEMBERS = {
  where: { role: { in: [...NOTIFY_ROLES] }, user: { disabledAt: null } },
  select: { user: { select: { email: true } } },
} satisfies Prisma.MembershipFindManyArgs;

/** Хората на фирмата-получател и на кантората ѝ с действащо пълномощно. */
export const INBOX_PEOPLE = {
  memberships: MEMBERS,
  clientMandates: {
    where: { status: 'ACTIVE' },
    select: { firm: { select: { memberships: MEMBERS } } },
  },
} satisfies Prisma.OrganizationSelect;

type People = Prisma.OrganizationGetPayload<{ select: typeof INBOX_PEOPLE }>;

/** Адресите без повторение — едни и същи за нов и за анулиран документ. */
export function inboxEmails(org: People): Set<string> {
  return new Set([
    ...org.memberships.map((m) => m.user.email),
    ...org.clientMandates.flatMap((m) => m.firm.memberships.map((fm) => fm.user.email)),
  ]);
}
