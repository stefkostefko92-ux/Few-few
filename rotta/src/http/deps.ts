import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import { OfficeEvents } from '../services/events.js';

export interface AppDeps {
  config: AppConfig;
  db: PrismaClient;
  logger: Logger;
  now?: () => Date;
  /** Сигналите към офиса (SSE); createApp прави една шина, ако няма подадена. */
  events?: OfficeEvents;
}

export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

export const nowOf = (deps: AppDeps): Date => (deps.now ? deps.now() : new Date());

const detached = new OfficeEvents();
/** Шината на приложението; извън createApp (CLI, тестове на услуги) — шина без слушатели. */
export const eventsOf = (deps: AppDeps): OfficeEvents => deps.events ?? detached;
