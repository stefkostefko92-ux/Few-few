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
import { scheduler } from './jobs/schedule.js';
import { deliverWebhooks } from './webhooks/deliver.js';
import { purgeSdiInbox, runSdi, syncSdiInbox } from './sdi/worker.js';
import { pollTelematics } from './telematics/worker.js';

/**
 * Фоновият процес: задачите от опашката (износ), самозатварянето на сесиите и сроковете за съхранение.
 * Всяка задача е в свой try/catch (`jobs/schedule.ts`) — една грешка не спира нито worker-а, нито другите задачи.
 */
const logger = createLogger();
const TICK_MS = 15_000;
const SESSIONS_EVERY_MS = 5 * 60_000;
const PURGE_EVERY_MS = 60 * 60_000;
/** Сверката с Revolut — изгубен webhook или човек, който не се е върнал от плащането (SPEC инв. 66). */
const BILLING_EVERY_MS = 5 * 60_000;
const SDI_INBOX_EVERY_MS = 60 * 60_000;
/** Телематиката (SPEC инв. 109): проверката е на 60 s; всяка фирма се пита по своя ред (max(120 s, честотата)). */
const TELEMATICS_EVERY_MS = 60_000;

/** Повторът на паднала задача — не на всеки такт, но и не след цял час. */
const RETRY_MS = 5 * 60_000;

async function main(): Promise<void> {
  const config = loadConfig();
  const db = new PrismaClient();
  await db.$connect();
  // Push, поща и маршрути — от мастър панела, иначе от средата; новата настройка важи до 15 s (SPEC инв. 63).
  const settings = new Settings(db, config);
  let running = true;
  const stop = (): void => {
    running = false;
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  // Всяка задача със свой срок и своя грешка: падаща стъпка не спира напомнянията за сроковете.
  const tick = scheduler(
    [
      {
        name: 'jobs',
        everyMs: 0,
        run: async () => void (await runPendingJobs({ db, config, logger, settings })),
      },
      {
        // Уебхуците (SPEC инв. 105): на всеки такт, до 20 доставки наведнъж, по 10 s най-много всяка.
        name: 'webhooks',
        everyMs: 0,
        run: async () => {
          const out = await deliverWebhooks({ db, config, logger }, new Date());
          if (out.delivered + out.retried + out.failed + out.cancelled) logger.info(out, 'уебхуци');
        },
      },
      {
        // SdI (SPEC инв. 106): изпращанията и проверката на резултата на всеки такт, до 20 наведнъж.
        name: 'sdi',
        everyMs: 0,
        run: async () => void (await runSdi({ db, config, logger }, new Date())),
      },
      {
        // Получените фактури — на 60 min, само данните от списъка; изтеклите се трият преди четенето.
        name: 'sdi-inbox',
        everyMs: SDI_INBOX_EVERY_MS,
        run: async () => {
          const purged = await purgeSdiInbox(db, new Date());
          const stored = await syncSdiInbox({ db, config, logger }, new Date());
          if (purged || stored) logger.info({ purged, stored }, 'sdi: получени фактури');
        },
      },
      {
        name: 'telematics',
        everyMs: TELEMATICS_EVERY_MS,
        run: async () => {
          const out = await pollTelematics(
            { db, config, logger, routing: () => settings.routing() },
            new Date(),
          );
          if (out.polled) logger.info(out, 'телематика');
        },
      },
      {
        name: 'sessions',
        everyMs: SESSIONS_EVERY_MS,
        run: async () => {
          const closed = await closeStaleSessions(db, new Date());
          if (closed) logger.info({ closed }, 'затворени сесии без „Край“');
        },
      },
      {
        name: 'purge',
        everyMs: PURGE_EVERY_MS,
        run: async () => void logger.info(await purgeExpired(db, new Date()), 'изтрити по срок'),
      },
      {
        name: 'tacho',
        everyMs: PURGE_EVERY_MS,
        run: async () => void (await purgeTacho(db, config, new Date())),
      },
      {
        name: 'expiry',
        everyMs: PURGE_EVERY_MS,
        run: async () => {
          // Изтекъл абонамент: писмо 30 дни преди края на 12-те месеца, после закриване (SPEC инв. 65).
          const expiry = await closeExpired({ db, send: mailSender(settings), logger }, new Date());
          if (expiry.noticed || expiry.closed) logger.info(expiry, 'изтекли абонаменти');
        },
      },
      {
        name: 'deadlines',
        everyMs: PURGE_EVERY_MS,
        run: async () => {
          // Сроковете: писмо при 30, 7 и 0 дни, всеки праг веднъж (SPEC инв. 68).
          const reminded = await remindDeadlines(
            { db, send: mailSender(settings), logger },
            new Date(),
          );
          if (reminded) logger.info({ reminded }, 'напомняния за срокове');
        },
      },
      {
        name: 'billing',
        everyMs: BILLING_EVERY_MS,
        run: async () => {
          // До 60 s на такт: бавен Revolut не спира износа и писмата на останалите фирми.
          const read = await reconcilePending(
            { db, config, logger, notify: billingMail({ db, settings }) },
            new Date(),
            { budgetMs: 60_000 },
          );
          if (read) logger.info({ read }, 'revolut: сверка на висящите плащания');
        },
      },
    ],
    {
      retryMs: RETRY_MS,
      onError: (task, e) =>
        logger.error(
          { task, kind: e instanceof Error ? e.name : typeof e },
          'задача на worker-а падна',
        ),
    },
  );

  while (running) {
    await tick(Date.now());
    await new Promise((r) => setTimeout(r, TICK_MS));
  }
  await db.$disconnect();
}

main().catch((e: unknown) => {
  logger.fatal({ kind: e instanceof Error ? e.name : typeof e }, 'worker-ът не тръгна');
  process.exit(1);
});
