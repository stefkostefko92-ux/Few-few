import { PrismaClient } from '@prisma/client';
import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { runPendingJobs } from './jobs/runner.js';
import { closeStaleSessions, purgeExpired } from './services/maintenance.js';
import { NoopPush, type PushProvider } from './push/provider.js';
import { FcmPush } from './push/fcm.js';

/**
 * Фоновият процес: задачите от опашката (износ), самозатварянето на сесиите и сроковете за съхранение.
 * Всеки цикъл е в try/catch — една грешка не спира worker-а.
 */
const logger = createLogger();
const TICK_MS = 15_000;
const SESSIONS_EVERY_MS = 5 * 60_000;
const PURGE_EVERY_MS = 60 * 60_000;

async function main(): Promise<void> {
  const config = loadConfig();
  const db = new PrismaClient();
  await db.$connect();
  const push: PushProvider =
    config.pushProvider === 'fcm' && config.fcmServiceAccountFile
      ? await FcmPush.fromFile(config.fcmServiceAccountFile)
      : new NoopPush();
  let lastSessions = 0;
  let lastPurge = 0;
  let running = true;
  const stop = (): void => {
    running = false;
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  while (running) {
    const now = Date.now();
    try {
      await runPendingJobs({ db, config, logger, push });
      if (now - lastSessions >= SESSIONS_EVERY_MS) {
        const closed = await closeStaleSessions(db, new Date());
        if (closed) logger.info({ closed }, 'затворени сесии без „Край“');
        lastSessions = now;
      }
      if (now - lastPurge >= PURGE_EVERY_MS) {
        logger.info(await purgeExpired(db, new Date()), 'изтрити по срок');
        lastPurge = now;
      }
    } catch (e) {
      logger.error({ kind: e instanceof Error ? e.name : typeof e }, 'цикълът на worker-а падна');
    }
    await new Promise((r) => setTimeout(r, TICK_MS));
  }
  await db.$disconnect();
}

main().catch((e: unknown) => {
  logger.fatal({ kind: e instanceof Error ? e.name : typeof e }, 'worker-ът не тръгна');
  process.exit(1);
});
