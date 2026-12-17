import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config.js';
import { sha256Hex } from '../auth/crypto.js';
import { startAcceptanceDeadline } from './acceptance.js';

/**
 * Изтриване на фирма в края на договора (SPEC инв. 32; чл. 28(3)(g) GDPR). Изтрива всичко на фирмата —
 * включително одита (единственото изключение от тригера, само в тази транзакция и само за тази фирма),
 * файловете на диска и акаунтите, които нямат друга фирма. Остава само протокол без лични данни.
 * Връща false, ако изтриването е отменено или още не е дошло времето.
 */
export async function eraseCompany(
  db: PrismaClient,
  config: AppConfig,
  companyId: string,
  now: Date,
): Promise<boolean> {
  const company = await db.company.findUnique({ where: { id: companyId } });
  if (!company?.closureScheduledFor || company.closureScheduledFor > now) return false;
  const userIds = (
    await db.membership.findMany({ where: { companyId }, select: { userId: true } })
  ).map((m) => m.userId);

  await db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT set_config('rotta.erase_company', ${companyId}, true)`;
      const where = { companyId };
      const [drivers, trips, positions, attachments] = await Promise.all([
        tx.driver.count({ where }),
        tx.trip.count({ where }),
        tx.positionSample.count({ where }),
        tx.attachment.count({ where }),
      ]);
      const audit = await tx.auditLog.deleteMany({ where });
      // Доказателствата за приемане на договора остават 5 години (условия т. 8.3, 9.2).
      await startAcceptanceDeadline(tx, companyId, now);
      await tx.company.delete({ where: { id: companyId } });
      const users = await tx.user.deleteMany({
        where: { id: { in: userIds }, platformAdmin: false, memberships: { none: {} } },
      });
      await tx.erasureRecord.create({
        data: {
          companyRef: sha256Hex(companyId),
          requestedAt: company.closureRequestedAt ?? now,
          stats: {
            drivers,
            trips,
            positions,
            attachments,
            auditLog: audit.count,
            users: users.count,
          },
        },
      });
    },
    { timeout: 120_000 },
  );

  // Файловете — след успешната транзакция (база без файлове е по-добре от файлове без база).
  await rm(join(config.mediaDir, companyId), { recursive: true, force: true });
  await rm(join(config.mediaDir, 'exports', companyId), { recursive: true, force: true });
  return true;
}
