import type { PrismaClient } from '@prisma/client';
import type { Role } from '../domain/roles.js';
import type { Tx } from '../http/deps.js';
import { audit } from './audit.js';

/**
 * Членство само със съгласие (SPEC инв. 44, прегледът за сигурност 05.12.2026). Фирма не закача чужд акаунт:
 * съществуващият получава покана и сам я приема или отказва. Името в поканата е написаното от фирмата — името
 * на акаунта от друга фирма не стига до нея. Акаунтът на шофьор не вижда и не приема покани.
 */

/** Срокът на поканата; изтеклите се трият от поддръжката. */
export const INVITE_DAYS = 14;
const DAY_MS = 86_400_000;

type Db = PrismaClient | Tx;

/** Висящите покани на акаунта (без тези към акаунт на шофьор). */
export function pendingInvitations(db: Db, userId: string, now: Date) {
  return db.memberInvite.findMany({
    where: { userId, expiresAt: { gt: now }, user: { driver: { is: null } } },
    select: {
      id: true,
      role: true,
      expiresAt: true,
      company: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'asc' },
  });
}

/** Висящите покани на фирмата — за списъка на членовете. */
export function companyInvites(db: Db, companyId: string, now: Date) {
  return db.memberInvite.findMany({
    where: { companyId, expiresAt: { gt: now } },
    select: {
      id: true,
      name: true,
      role: true,
      createdAt: true,
      expiresAt: true,
      user: { select: { email: true } },
    },
    orderBy: { createdAt: 'asc' },
  });
}

export interface InviteInput {
  companyId: string;
  userId: string;
  role: Role;
  name: string;
  actorUserId: string;
}

/** Нова покана или обновяване на висящата: последната роля, името и нов срок. */
export async function upsertInvite(tx: Tx, input: InviteInput, now: Date): Promise<string> {
  const { companyId, userId, role, name, actorUserId } = input;
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * DAY_MS);
  const invite = await tx.memberInvite.upsert({
    where: { companyId_userId: { companyId, userId } },
    create: { companyId, userId, role, name, createdById: actorUserId, expiresAt },
    update: { role, name, createdById: actorUserId, createdAt: now, expiresAt },
    select: { id: true },
  });
  await audit(tx, {
    companyId,
    action: 'member.invite',
    entity: 'MemberInvite',
    entityId: invite.id,
    actorUserId,
    meta: { role },
  });
  return invite.id;
}

export type InviteAnswer =
  { status: 'APPLIED'; companyId: string } | { status: 'NOT_FOUND' } | { status: 'ALREADY_MEMBER' };

/**
 * Отговорът на поканения. Поканата се трие с условен запис — две паралелни приемания дават едно членство.
 * Чужда, изтекла или към акаунт на шофьор → NOT_FOUND.
 */
export async function answerInvite(
  tx: Tx,
  userId: string,
  inviteId: string,
  accept: boolean,
  now: Date,
): Promise<InviteAnswer> {
  const invite = await tx.memberInvite.findFirst({
    where: { id: inviteId, userId, expiresAt: { gt: now }, user: { driver: { is: null } } },
  });
  if (!invite) return { status: 'NOT_FOUND' };
  const taken = await tx.memberInvite.deleteMany({ where: { id: invite.id } });
  if (taken.count !== 1) return { status: 'NOT_FOUND' };
  const { companyId, role } = invite;
  if (!accept) {
    await audit(tx, {
      companyId,
      action: 'member.invite.decline',
      entity: 'MemberInvite',
      entityId: invite.id,
      actorUserId: userId,
    });
    return { status: 'APPLIED', companyId };
  }
  const exists = await tx.membership.findUnique({
    where: { userId_companyId: { userId, companyId } },
    select: { id: true },
  });
  if (exists) return { status: 'ALREADY_MEMBER' };
  const m = await tx.membership.create({ data: { userId, companyId, role } });
  await audit(tx, {
    companyId,
    action: 'member.invite.accept',
    entity: 'Membership',
    entityId: m.id,
    actorUserId: userId,
    meta: { role },
  });
  return { status: 'APPLIED', companyId };
}
