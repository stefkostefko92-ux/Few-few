import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import { buildExport } from '../services/export.js';
import { claimNext, finish } from './queue.js';

export interface RunnerDeps {
  db: PrismaClient;
  config: AppConfig;
  logger?: Logger;
}

/** Изпълнява всички чакащи задачи; връща колко са минали. Грешка в една не спира другите. */
export async function runPendingJobs(deps: RunnerDeps, max = 50): Promise<number> {
  let done = 0;
  for (let i = 0; i < max; i++) {
    const job = await claimNext(deps.db);
    if (!job) break;
    try {
      const payload = (job.payload ?? {}) as Record<string, unknown>;
      if (job.kind === 'EXPORT' && typeof payload.exportId === 'string') {
        await buildExport(deps.db, deps.config, payload.exportId);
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
