import { PrismaClient } from '@prisma/client';
import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { runPendingJobs } from './jobs/runner.js';
import { billingMail } from './billing/notify.js';
import { mailSender } from './mail/send.js';
import { closeExpired } from './services/expiry.js';
import { remindDeadlines } from './services/deadlines.js';
import { purgeTacho } from './tacho/store.js';
import { reconcilePending } from './billing/reconcile.js';
import { closeStaleSessions, purgeExpired } from './services/maintenance.js';
import { Settings } from './settings/service.js';

/**
 * Фоновият процес: задачите от опашката (износ), самозатварянето на сесиите и сроковете за съхранение.
 * Всеки цикъл е в try/catch — една грешка не спира worker-а.
 */
const logger = createLogger();
const TICK_MS = 15_000;
const SESSIONS_EVERY_MS = 5 * 60_000;
const PURGE_EVERY_MS = 60 * 60_000;
/** Сверката с Revolut — изгубен webhook или човек, който не се е върнал от плащането (SPEC инв. 66). */
const BILLING_EVERY_MS = 5 * 60_000;

async function main(): Promise<void> {
  const config = loadConfig();
  const db = new PrismaClient();
  await db.$connect();
  // Push, поща и маршрути — от мастър панела, иначе от средата; новата настройка важи до 15 s (SPEC инв. 63).
  const settings = new Settings(db, config);
  let lastSessions = 0;
  let lastPurge = 0;
  let lastBilling = 0;
  let running = true;
  const stop = (): void => {
    running = false;
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  while (running) {
    const now = Date.now();
    try {
      await runPendingJobs({ db, config, logger, settings });
      if (now - lastSessions >= SESSIONS_EVERY_MS) {
        const closed = await closeStaleSessions(db, new Date());
        if (closed) logger.info({ closed }, 'затворени сесии без „Край“');
        lastSessions = now;
      }
      if (now - lastPurge >= PURGE_EVERY_MS) {
        logger.info(await purgeExpired(db, new Date()), 'изтрити по срок');
        await purgeTacho(db, config, new Date());
        // Изтекъл абонамент: писмо 30 дни преди края на 12-те месеца, после закриване (SPEC инв. 65).
        const expiry = await closeExpired({ db, send: mailSender(settings), logger }, new Date());
        if (expiry.noticed || expiry.closed) logger.info(expiry, 'изтекли абонаменти');
        // Сроковете: писмо при 30, 7 и 0 дни, всеки праг веднъж (SPEC инв. 68).
        const reminded = await remindDeadlines(
          { db, send: mailSender(settings), logger },
          new Date(),
        );
        if (reminded) logger.info({ reminded }, 'напомняния за срокове');
        lastPurge = now;
      }
      if (now - lastBilling >= BILLING_EVERY_MS) {
        // До 60 s на такт: бавен Revolut не спира износа и писмата на останалите фирми.
        const read = await reconcilePending(
          { db, config, logger, notify: billingMail({ db, settings }) },
          new Date(),
          { budgetMs: 60_000 },
        );
        if (read) logger.info({ read }, 'revolut: сверка на висящите плащания');
        lastBilling = now;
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
