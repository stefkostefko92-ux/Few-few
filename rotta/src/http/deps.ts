import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import type { MailerFactory } from '../mail/smtp.js';
import { DriverEvents } from '../services/driver-events.js';
import { OfficeEvents } from '../services/events.js';
import { Settings } from '../settings/service.js';
import type { PushProvider } from '../push/provider.js';
import type { OrderModel } from '../ai/vertex.js';

export interface AppDeps {
  config: AppConfig;
  db: PrismaClient;
  logger: Logger;
  now?: () => Date;
  /** Сигналите към офиса (SSE); createApp прави една шина, ако няма подадена. */
  events?: OfficeEvents;
  /** Сигналите към отворените приложения на шофьорите (SSE, инв. 79); createApp прави една шина. */
  driverEvents?: DriverEvents;
  /** Настройките от мастър панела (SPEC инв. 63); createApp прави една, ако няма подадена. */
  settings?: Settings;
  /** SMTP по подразбиране; тестовете подават свой. */
  mailerFactory?: MailerFactory;
  /** Push веднага след записа (SPEC инв. 87): по подразбиране от мастър панела; тестовете подават свой. */
  push?: PushProvider;
  /** Моделът за поръчки от документи (SPEC инв. 108): по подразбиране Vertex AI от мастър панела. */
  orderModel?: OrderModel;
}

export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

export const nowOf = (deps: AppDeps): Date => (deps.now ? deps.now() : new Date());

const detached = new OfficeEvents();
/** Шината на приложението; извън createApp (CLI, тестове на услуги) — шина без слушатели. */
export const eventsOf = (deps: AppDeps): OfficeEvents => deps.events ?? detached;

const detachedDrivers = new DriverEvents();
/** Шината към телефоните; извън createApp — без слушатели. */
export const driverEventsOf = (deps: AppDeps): DriverEvents => deps.driverEvents ?? detachedDrivers;

const loose = new WeakMap<PrismaClient, Settings>();
/** Настройките на приложението; извън createApp (CLI, тестове на услуги) — една на база. */
export const settingsOf = (deps: {
  db: PrismaClient;
  config: AppConfig;
  settings?: Settings;
}): Settings => {
  if (deps.settings) return deps.settings;
  let s = loose.get(deps.db);
  if (!s) {
    s = new Settings(deps.db, deps.config);
    loose.set(deps.db, s);
  }
  return s;
};
