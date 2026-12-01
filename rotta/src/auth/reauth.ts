import type { PrismaClient } from '@prisma/client';
import { decryptSecret } from './crypto.js';
import { verifyPassword } from './password.js';
import { verifyTotp } from './totp.js';
import { HttpError } from '../http/errors.js';

/**
 * Повторен вход за опасни действия (GPS профилът, краят на договора): парола + TOTP. Стъпката на TOTP се
 * изразходва атомарно — един код не минава два пъти.
 */
export async function requireReauth(
  db: PrismaClient,
  totpKey: string,
  userId: string,
  password: string | undefined,
  totpCode: string | undefined,
  now: Date,
): Promise<void> {
  const fail = (): HttpError => new HttpError(401, 'REAUTH_FAILED');
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (!password || !totpCode || !user.totpSecretEnc || !user.totpConfirmedAt) throw fail();
  if (!(await verifyPassword(user.passwordHash, password))) throw fail();
  const step = verifyTotp(
    decryptSecret(user.totpSecretEnc, totpKey),
    totpCode,
    Math.floor(now.getTime() / 1000),
    user.totpLastStep,
  );
  if (step === null) throw fail();
  const taken = await db.user.updateMany({
    where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
    data: { totpLastStep: step },
  });
  if (taken.count !== 1) throw fail();
}
