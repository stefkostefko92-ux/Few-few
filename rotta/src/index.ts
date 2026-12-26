import { PrismaClient } from '@prisma/client';
import { loadConfig } from './config.js';
import { createApp } from './http/app.js';
import { createLogger } from './logger.js';

/** Стартиране: конфигурация (zod) → база → HTTP. Процесът не тръгва с полуготова конфигурация. */
const logger = createLogger();

async function main(): Promise<void> {
  const config = loadConfig();
  const db = new PrismaClient();
  await db.$connect();
  const app = createApp({ config, db, logger });
  const server = app.listen(config.httpPort, () => {
    logger.info({ port: config.httpPort }, 'Rotta слуша');
  });
  const stop = (signal: string): void => {
    logger.info({ signal }, 'спиране');
    server.close(() => {
      void db.$disconnect().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}

main().catch((e: unknown) => {
  logger.fatal({ kind: e instanceof Error ? e.name : typeof e }, 'стартът падна');
  process.exit(1);
});
