import { prisma } from './db.js';
import { errorMessage, logger } from './logger.js';
import { DAY, HOUR } from './time.js';
import { purgeBankData } from './bank/retention.js';
import { purgeTerminated } from './accounts/termination-purge.js';
import { purgeLegalRecords } from './legal/retention.js';
import { expireUnverified } from './verification/deadline.js';
import { purgeVerificationRecords } from './verification/lifecycle.js';
import { purgeExpiredPayments } from './billing/retention.js';

/**
 * Сроковете от политиката за поверителност (views/legal/privacy): изтеклите сесии и връзките по имейл
 * се трият 30 дни след изтичането си, а изпратените и неуспешните писма от опашката — 90 дни след
 * изпращането (неуспешните — от създаването); данните от банковите извлечения — по bank/retention.ts;
 * еднократните ключове на „Издай“ — след 30 дни; известията от Peppol (с отговорите на доставчика) — 90 дни.
 * Неприетите покани (членове, собственост) са връзки по имейл: 30 дни след изтичането или отмяната; приетата
 * остава (сочи профила, който я прие). Предложенията за предаване на кантора — 30 дни след решението/срока.
 * Фирмите — 30 дни след прекратяването (accounts/termination-purge.ts). Нищо друго не се трие оттук:
 * документите на действащите фирми, одитът и приетите условия остават.
 */
export const RETENTION = {
  expiredSessionsMs: 30 * DAY,
  expiredTokensMs: 30 * DAY,
  finishedMailsMs: 90 * DAY,
  issueSubmissionsMs: 30 * DAY,
  peppolEventsMs: 90 * DAY,
} as const;

export async function purgeExpired(now: Date = new Date()): Promise<{
  sessions: number;
  tokens: number;
  mails: number;
  erased: number;
  deleted: number;
  statements: number;
  submissions: number;
  peppolEvents: number;
  invites: number;
}> {
  const before = (ms: number) => new Date(now.getTime() - ms);
  const sessions = await prisma.session.deleteMany({
    where: { expiresAt: { lt: before(RETENTION.expiredSessionsMs) } },
  });
  const tokens = await prisma.userToken.deleteMany({
    where: { expiresAt: { lt: before(RETENTION.expiredTokensMs) } },
  });
  const mails = await prisma.notification.deleteMany({
    where: {
      OR: [
        { status: 'SENT', sentAt: { lt: before(RETENTION.finishedMailsMs) } },
        // Неуспешното писмо спира да се опитва до часове след създаването си.
        { status: 'FAILED', createdAt: { lt: before(RETENTION.finishedMailsMs) } },
      ],
    },
  });
  const bank = await purgeBankData(now);
  const submissions = await prisma.issueSubmission.deleteMany({
    where: { createdAt: { lt: before(RETENTION.issueSubmissionsMs) } },
  });
  const peppolEvents = await prisma.peppolEvent.deleteMany({
    where: { receivedAt: { lt: before(RETENTION.peppolEventsMs) } },
  });
  const staleInvite = {
    acceptedAt: null,
    OR: [
      { expiresAt: { lt: before(RETENTION.expiredTokensMs) } },
      { revokedAt: { lt: before(RETENTION.expiredTokensMs) } },
    ],
  };
  const memberInvites = await prisma.memberInvite.deleteMany({ where: staleInvite });
  const transferInvites = await prisma.transferInvite.deleteMany({ where: staleInvite });
  // Предложенията към кантора — решените/отменените и изтеклите, 30 дни след това (SPEC 88).
  const firmHandovers = await prisma.firmHandover.deleteMany({
    where: {
      OR: [
        { status: { not: 'PENDING' }, decidedAt: { lt: before(RETENTION.expiredTokensMs) } },
        { status: 'PENDING', expiresAt: { lt: before(RETENTION.expiredTokensMs) } },
      ],
    },
  });
  return {
    sessions: sessions.count,
    tokens: tokens.count,
    mails: mails.count,
    ...bank,
    submissions: submissions.count,
    peppolEvents: peppolEvents.count,
    invites: memberInvites.count + transferInvites.count + firmHandovers.count,
  };
}

/** Стъпките по сроковете — всяка поотделно: паднала само се записва и не спира следващите (одит 3, №22). */
const STEPS: Record<string, (now: Date) => Promise<unknown>> = {
  expired: purgeExpired,
  // Непроверените регистрации (SPEC 107): напомняне на 23-тия ден, изтриване на 30-тия.
  verification: expireUnverified,
  organizations: purgeTerminated,
  legal: purgeLegalRecords,
  verificationRecords: purgeVerificationRecords,
  payments: purgeExpiredPayments,
};

export async function runMaintenance(
  now: Date = new Date(),
  steps: Record<string, (now: Date) => Promise<unknown>> = STEPS,
): Promise<{ results: Record<string, unknown>; failed: string[] }> {
  const results: Record<string, unknown> = {};
  const failed: string[] = [];
  for (const [step, run] of Object.entries(steps)) {
    try {
      results[step] = await run(now);
    } catch (error) {
      failed.push(step);
      logger.error({ err: errorMessage(error), step }, 'стъпка от почистването не мина');
    }
  }
  return { results, failed };
}

/** При старт и на всеки 6 часа; грешка само се записва — следващият път опитва пак. */
export function startMaintenanceLoop(): NodeJS.Timeout {
  const run = () => {
    void runMaintenance().then((result) => logger.info(result, 'почистване по сроковете'));
  };
  run();
  const timer = setInterval(run, 6 * HOUR);
  timer.unref();
  return timer;
}
