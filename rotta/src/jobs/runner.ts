import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import { buildExport } from '../services/export.js';
import { eraseCompany } from '../services/erasure.js';
import { syncMessage, type PushProvider } from '../push/provider.js';
import { smtpMailer, type Mailer, type MailerFactory } from '../mail/smtp.js';
import type { Settings } from '../settings/service.js';
import { settingsOf } from '../http/deps.js';
import { sendPodEmail } from '../services/pod-email.js';
import { geocodeStop, routeTrip } from '../routing/jobs.js';
import { claimNext, finish } from './queue.js';

export interface RunnerDeps {
  db: PrismaClient;
  config: AppConfig;
  logger?: Logger;
  /** По подразбиране — от мастър панела (SPEC инв. 63), иначе от средата; тестовете подават свой. */
  push?: PushProvider;
  /** По подразбиране — SMTP от мастър панела, иначе от средата; тестовете подават свой. */
  mailer?: Mailer;
  mailerFactory?: MailerFactory;
  settings?: Settings;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length ? v : null);

/** Събужда телефоните на шофьора със съобщение без съдържание; мъртвите токени се махат. */
async function pushSync(deps: RunnerDeps, driverId: string): Promise<void> {
  const push = deps.push ?? (await settingsOf(deps).pushProvider());
  if (!push.enabled) return;
  const devices = await deps.db.device.findMany({
    where: { driverId, revokedAt: null, pushToken: { not: null } },
    select: { id: true, pushToken: true },
  });
  for (const d of devices) {
    if (!d.pushToken) continue;
    const result = await push.send(d.pushToken, syncMessage(d.pushToken));
    if (result === 'INVALID_TOKEN') {
      await deps.db.device.update({ where: { id: d.id }, data: { pushToken: null } });
    }
  }
}

/** Изпълнява всички чакащи задачи; връща колко са минали. Грешка в една не спира другите. */
export async function runPendingJobs(deps: RunnerDeps, max = 50): Promise<number> {
  let done = 0;
  for (let i = 0; i < max; i++) {
    const job = await claimNext(deps.db);
    if (!job) break;
    try {
      const payload = (job.payload ?? {}) as Record<string, unknown>;
      if (job.kind === 'EXPORT' && str(payload.exportId)) {
        await buildExport(deps.db, deps.config, String(payload.exportId));
      } else if (job.kind === 'ERASE_COMPANY' && str(payload.companyId)) {
        await eraseCompany(deps.db, deps.config, String(payload.companyId), new Date());
      } else if (job.kind === 'PUSH_SYNC' && str(payload.driverId)) {
        await pushSync(deps, String(payload.driverId));
      } else if (job.kind === 'GEOCODE_STOP' && str(payload.stopId)) {
        const routing = await settingsOf(deps).routing();
        await geocodeStop(deps.db, routing, String(payload.stopId), deps.logger);
      } else if (job.kind === 'ROUTE_TRIP' && str(payload.tripId)) {
        await routeTrip(deps.db, await settingsOf(deps).routing(), String(payload.tripId));
      } else if (job.kind === 'POD_EMAIL' && str(payload.stopId) && str(payload.companyId)) {
        const smtp = (await settingsOf(deps).current()).smtp;
        const mailer = deps.mailer ?? (smtp ? (deps.mailerFactory ?? smtpMailer)(smtp) : null);
        if (mailer) {
          await sendPodEmail(
            deps.db,
            deps.config,
            mailer,
            {
              stopId: String(payload.stopId),
              companyId: String(payload.companyId),
              force: payload.force === true,
            },
            new Date(),
          );
        }
      } else {
        throw new Error(`непозната задача: ${job.kind}`);
      }
      await finish(deps.db, job.id, null);
      done++;
    } catch (e) {
      const kind = e instanceof Error ? e.name : 'Error';
      deps.logger?.error({ jobId: job.id.toString(), jobKind: job.kind, kind }, 'задачата падна');
      await finish(deps.db, job.id, kind);
    }
  }
  return done;
}
