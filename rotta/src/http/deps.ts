import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';

export interface AppDeps {
  config: AppConfig;
  db: PrismaClient;
  logger: Logger;
  now?: () => Date;
}

export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

export const nowOf = (deps: AppDeps): Date => (deps.now ? deps.now() : new Date());
