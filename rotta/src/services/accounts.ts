import { Prisma, type PrismaClient } from '@prisma/client';
import { afterFailedLogin, type LockoutState } from '../auth/lockout.js';
import { generateTempPassword, hashPassword } from '../auth/password.js';
import type { Tx } from '../http/deps.js';
import { audit } from './audit.js';
import { revokeDriverDevices } from './devices.js';

/**
 * Акаунтите на шофьорите (SPEC инв. 39–40). Временната парола се връща веднъж на офиса и никъде не се пази в
 * чист вид: не влиза в одита, в логовете и в имейли.
 */

export interface TempAccount {
  email: string;
  tempPassword: string;
}

export class AccountError extends Error {
  constructor(readonly code: 'EMAIL_TAKEN' | 'HAS_ACCOUNT' | 'NO_ACCOUNT') {
    super(code);
  }
}

const isUnique = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** Грешна парола брои към заключването (инв. 5) — общо за офиса и телефона. */
export async function recordFailedLogin(
  db: PrismaClient,
  user: LockoutState & { id: string },
  now: Date,
): Promise<void> {
  await db.user.update({ where: { id: user.id }, data: afterFailedLogin(user, now) });
}

/** Хешът се смята извън транзакцията — argon2 е бавен нарочно, а транзакцията държи заключвания. */
export async function newTempPassword(): Promise<{ plain: string; hash: string }> {
  const plain = generateTempPassword();
  return { plain, hash: await hashPassword(plain) };
}

export async function createDriverAccount(
  tx: Tx,
  input: {
    companyId: string;
    driver: { id: string; firstName: string; lastName: string; userId: string | null };
    email: string;
    actorUserId: string;
  },
  temp: { plain: string; hash: string },
): Promise<TempAccount> {
  if (input.driver.userId) throw new AccountError('HAS_ACCOUNT');
  // Чужд акаунт не се връзва към шофьор: иначе фирма би превзела потребител на друга фирма.
  if (await tx.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
    throw new AccountError('EMAIL_TAKEN');
  }
  const user = await tx.user
    .create({
      data: {
        email: input.email,
        name: `${input.driver.firstName} ${input.driver.lastName}`,
        passwordHash: temp.hash,
        mustChangePassword: true,
      },
    })
    .catch((e: unknown) => {
      throw isUnique(e) ? new AccountError('EMAIL_TAKEN') : e;
    });
  await tx.membership.create({
    data: { userId: user.id, companyId: input.companyId, role: 'DRIVER' },
  });
  await tx.driver.update({ where: { id: input.driver.id }, data: { userId: user.id } });
  await audit(tx, {
    companyId: input.companyId,
    action: 'driver.account',
    entity: 'Driver',
    entityId: input.driver.id,
    actorUserId: input.actorUserId,
    subjectDriverId: input.driver.id,
  });
  return { email: user.email, tempPassword: temp.plain };
}

/** Нова временна парола: флагът се вдига, заключването пада, всички устройства на шофьора излизат. */
export async function resetDriverPassword(
  tx: Tx,
  input: { companyId: string; driverId: string; userId: string | null; actorUserId: string },
  temp: { plain: string; hash: string },
  now: Date,
): Promise<TempAccount> {
  if (!input.userId) throw new AccountError('NO_ACCOUNT');
  const user = await tx.user.update({
    where: { id: input.userId },
    data: {
      passwordHash: temp.hash,
      mustChangePassword: true,
      failedLogins: 0,
      lockouts: 0,
      lockedUntil: null,
      sessionVersion: { increment: 1 },
    },
  });
  await revokeDriverDevices(tx, input.driverId, now, 'PASSWORD_RESET');
  await audit(tx, {
    companyId: input.companyId,
    action: 'driver.password_reset',
    entity: 'Driver',
    entityId: input.driverId,
    actorUserId: input.actorUserId,
    subjectDriverId: input.driverId,
  });
  return { email: user.email, tempPassword: temp.plain };
}
