import type { PrismaClient, WebhookDelivery, WebhookEndpoint } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import { decryptSecret } from '../auth/crypto.js';
import {
  MAX_FAILED_DELIVERIES,
  checkWebhookUrl,
  retryDelayMs,
  signatureHeader,
} from '../domain/webhook.js';
import { audit } from '../services/audit.js';
import { WebhookSendError, sendWebhook, type WebhookTransport } from './transport.js';

/**
 * Работникът на уебхуците (SPEC инв. 105): взима дошлите доставки със `SKIP LOCKED` и ги наема за 2 минути
 * (паднал работник → доставката тръгва пак, поне веднъж), праща ги и записва резултата. Тайната се разшифрова
 * само тук; в лога излизат първите 8 знака на адреса и видът на грешката — никога URL-ът и тялото.
 */

export interface DeliverDeps {
  db: PrismaClient;
  config: AppConfig;
  logger: Logger;
  transport?: WebhookTransport;
}

export interface DeliverResult {
  delivered: number;
  retried: number;
  failed: number;
  cancelled: number;
}

const BATCH = 20;
const LEASE_MS = 2 * 60_000;
const TIMEOUT_MS = 10_000;

/** Тайна, която не се разшифрова (сменен ключ, повреден запис), е грешка `SECRET`, не вечен цикъл. */
function readSecret(enc: string, key: string, id: string): string | null {
  try {
    return decryptSecret(enc, key, id);
  } catch {
    return null;
  }
}

type Outcome = keyof DeliverResult;

/** Тялото е едно и също при всеки опит: събитието, записано от тригера. */
export const webhookBody = (
  d: Pick<WebhookDelivery, 'eventId' | 'eventType' | 'createdAt' | 'data'>,
) =>
  JSON.stringify({
    id: d.eventId,
    type: d.eventType,
    createdAt: d.createdAt.toISOString(),
    data: d.data,
  });

async function claim(db: PrismaClient, now: Date, limit: number): Promise<string[]> {
  // Колоните са TIMESTAMP(3) в UTC: времето минава като ISO текст, без зависимост от зоната на сесията.
  const at = now.toISOString();
  const lease = new Date(now.getTime() + LEASE_MS).toISOString();
  const rows = await db.$queryRaw<{ id: string }[]>`
    UPDATE "WebhookDelivery" SET "nextAttemptAt" = (${lease}::timestamptz AT TIME ZONE 'UTC')
    WHERE "id" IN (
      SELECT "id" FROM "WebhookDelivery"
      WHERE "status" = 'PENDING' AND "nextAttemptAt" <= (${at}::timestamptz AT TIME ZONE 'UTC')
      ORDER BY "nextAttemptAt"
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id"`;
  return rows.map((r) => r.id);
}

/** Последният неуспех на адреса: брояч + спиране при 5 поредни; останалите доставки се отказват. */
async function countFailure(deps: DeliverDeps, ep: WebhookEndpoint, now: Date): Promise<void> {
  const { failureCount } = await deps.db.webhookEndpoint.update({
    where: { id: ep.id },
    data: { failureCount: { increment: 1 } },
    select: { failureCount: true },
  });
  if (failureCount < MAX_FAILED_DELIVERIES) return;
  await deps.db.$transaction(async (tx) => {
    const off = await tx.webhookEndpoint.updateMany({
      where: { id: ep.id, active: true },
      data: { active: false, disabledAt: now, disabledReason: 'FAILURES' },
    });
    if (!off.count) return;
    await tx.webhookDelivery.updateMany({
      where: { endpointId: ep.id, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
    await audit(tx, {
      companyId: ep.companyId,
      action: 'webhook.disabled',
      entity: 'WebhookEndpoint',
      entityId: ep.id,
      meta: { reason: 'FAILURES', failures: failureCount },
    });
  });
  deps.logger.warn({ webhook: ep.id.slice(0, 8) }, 'уебхук: спрян след поредни неуспехи');
}

async function attempt(
  deps: DeliverDeps,
  d: WebhookDelivery & { endpoint: WebhookEndpoint },
  moduleOn: boolean,
  now: Date,
): Promise<Outcome> {
  const { db } = deps;
  const ep = d.endpoint;
  const pending = { id: d.id, status: 'PENDING' as const };
  if (!moduleOn || !ep.active) {
    await db.webhookDelivery.updateMany({ where: pending, data: { status: 'CANCELLED' } });
    return 'cancelled';
  }
  let status: number | null = null;
  let error: string | null = null;
  if (checkWebhookUrl(ep.url)) {
    error = 'BLOCKED_ADDRESS';
  } else {
    const body = webhookBody(d);
    const secret = readSecret(ep.secretEnc, deps.config.settingsKey, ep.id);
    const send = deps.transport ?? sendWebhook;
    if (secret === null) {
      error = 'SECRET';
    } else {
      try {
        ({ status } = await send({
          url: ep.url,
          body,
          timeoutMs: TIMEOUT_MS,
          headers: {
            'content-type': 'application/json',
            'user-agent': 'Rotta-Webhooks/1',
            'rotta-event-id': d.eventId,
            'rotta-event-type': d.eventType,
            'rotta-signature': signatureHeader(secret, body, Math.floor(now.getTime() / 1000)),
          },
        }));
        if (status < 200 || status > 299) error = `HTTP_${status}`;
      } catch (e) {
        error = e instanceof WebhookSendError ? e.kind : 'CONNECTION';
      }
    }
  }
  const attempts = d.attempts + 1;
  if (!error) {
    await db.webhookDelivery.updateMany({
      where: pending,
      data: {
        status: 'DELIVERED',
        attempts,
        lastStatus: status,
        lastError: null,
        deliveredAt: now,
      },
    });
    await db.webhookEndpoint.updateMany({
      where: { id: ep.id, failureCount: { gt: 0 } },
      data: { failureCount: 0 },
    });
    return 'delivered';
  }
  const delay = retryDelayMs(attempts);
  const failed = { attempts, lastStatus: status, lastError: error };
  if (delay !== null) {
    await db.webhookDelivery.updateMany({
      where: pending,
      data: { ...failed, nextAttemptAt: new Date(now.getTime() + delay) },
    });
    return 'retried';
  }
  const done = await db.webhookDelivery.updateMany({
    where: pending,
    data: { ...failed, status: 'FAILED' },
  });
  if (done.count) await countFailure(deps, ep, now);
  return 'failed';
}

export async function deliverWebhooks(
  deps: DeliverDeps,
  now: Date,
  opts: { limit?: number } = {},
): Promise<DeliverResult> {
  const out: DeliverResult = { delivered: 0, retried: 0, failed: 0, cancelled: 0 };
  const ids = await claim(deps.db, now, opts.limit ?? BATCH);
  if (!ids.length) return out;
  const rows = await deps.db.webhookDelivery.findMany({
    where: { id: { in: ids } },
    include: { endpoint: true },
  });
  const companies = [...new Set(rows.map((r) => r.companyId))];
  const on = await deps.db.moduleConsent.findMany({
    where: { companyId: { in: companies }, module: 'API' },
    select: { companyId: true },
  });
  const moduleOn = new Set(on.map((m) => m.companyId));
  const results = await Promise.allSettled(
    rows.map((d) => attempt(deps, d, moduleOn.has(d.companyId), now)),
  );
  for (const r of results) {
    if (r.status === 'fulfilled') out[r.value] += 1;
    else
      deps.logger.error(
        { kind: r.reason instanceof Error ? r.reason.name : typeof r.reason },
        'уебхук: грешка в работника',
      );
  }
  return out;
}
