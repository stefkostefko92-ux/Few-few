import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { encryptSecret, randomToken } from '../../auth/crypto.js';
import { MAX_WEBHOOKS, WEBHOOK_EVENTS, checkWebhookUrl } from '../../domain/webhook.js';
import { audit } from '../../services/audit.js';
import { holdModule, moduleOn } from '../../services/modules.js';
import { badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps, type Tx } from '../deps.js';
import { assertCustomer } from './trip-schema.js';

/**
 * Адресите за уебхуци в офиса (SPEC инв. 105): ADMIN+. Създаване, нов адрес и нова тайна — с повторен вход, защото
 * пренасочват данните. Списъкът и изтриването работят и при изключен модул. Тайната се показва само веднъж.
 * Адрес за един клиент (`customerId`, само при създаване) получава само събитията, които порталът му би показал.
 */

const Url = z.string().trim().min(1).max(2000);
const Events = z
  .array(z.enum(WEBHOOK_EVENTS))
  .min(1)
  .max(WEBHOOK_EVENTS.length)
  .refine((e) => new Set(e).size === e.length);
const Reauth = {
  password: z.string().max(256).optional(),
  totpCode: z.string().max(10).optional(),
};
const CreateBody = z.strictObject({
  url: Url,
  events: Events,
  customerId: z.uuid().optional(),
  ...Reauth,
});
const PatchBody = z.strictObject({
  url: Url.optional(),
  events: Events.optional(),
  active: z.boolean().optional(),
  ...Reauth,
});
const RotateBody = z.strictObject(Reauth);

export const webhookSelect = {
  id: true,
  url: true,
  events: true,
  active: true,
  disabledAt: true,
  disabledReason: true,
  failureCount: true,
  createdAt: true,
  updatedAt: true,
  customer: { select: { id: true, name: true } },
} as const;

const newSecret = (): string => `whsec_${randomToken(32)}`;
/** В одита само хостът: заявката в адреса може да носи тайна на получателя. */
const hostOf = (url: string): string => new URL(url).host;

function checkUrl(url: string): void {
  const e = checkWebhookUrl(url);
  if (e) throw badRequest(e);
}

/** Чакащите доставки на спрян адрес не тръгват (инв. 105). */
export const cancelPending = (tx: Tx, endpointId: string) =>
  tx.webhookDelivery.updateMany({
    where: { endpointId, status: 'PENDING' },
    data: { status: 'CANCELLED' },
  });

export function webhookRoutes(deps: AppDeps): Router {
  const r = Router();
  const admin = requireRole('ADMIN');
  const on = moduleOn(deps, 'API');
  const reauth = (userId: string, b: { password?: string; totpCode?: string }) =>
    requireReauth(deps.db, deps.config.totpKey, userId, b.password, b.totpCode, nowOf(deps));

  r.get('/webhooks', admin, async (_req, res) => {
    const webhooks = await deps.db.webhookEndpoint.findMany({
      where: { companyId: companyOf(res) },
      select: webhookSelect,
      orderBy: { createdAt: 'asc' },
    });
    res.json({ webhooks });
  });

  r.post('/webhooks', admin, on, async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(CreateBody, req.body);
    checkUrl(body.url);
    if ((await deps.db.webhookEndpoint.count({ where: { companyId } })) >= MAX_WEBHOOKS) {
      throw conflict('WEBHOOK_LIMIT');
    }
    await assertCustomer(deps.db, companyId, body.customerId);
    await reauth(o.userId, body);
    const id = randomUUID();
    const secret = newSecret();
    const webhook = await deps.db.$transaction(async (tx) => {
      await holdModule(tx, companyId, 'API');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`webhook:${companyId}`}))`;
      if ((await tx.webhookEndpoint.count({ where: { companyId } })) >= MAX_WEBHOOKS) {
        throw conflict('WEBHOOK_LIMIT');
      }
      const made = await tx.webhookEndpoint.create({
        data: {
          id,
          companyId,
          url: body.url,
          events: body.events,
          secretEnc: encryptSecret(secret, deps.config.settingsKey, id),
          createdById: o.userId,
          customerId: body.customerId ?? null,
        },
        select: webhookSelect,
      });
      await audit(tx, {
        companyId,
        action: 'webhook.create',
        entity: 'WebhookEndpoint',
        entityId: id,
        actorUserId: o.userId,
        meta: {
          host: hostOf(body.url),
          events: body.events,
          customerId: body.customerId ?? null,
        },
      });
      return made;
    });
    res.status(201).json({ webhook, secret });
  });

  r.patch('/webhooks/:id', admin, on, async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const id = uuidParam(req);
    const body = parse(PatchBody, req.body);
    const before = await deps.db.webhookEndpoint.findFirst({ where: { id, companyId } });
    if (!before) throw notFound();
    const url = body.url;
    const moved = url !== undefined && url !== before.url;
    if (moved) {
      checkUrl(url);
      await reauth(o.userId, body);
    }
    const now = nowOf(deps);
    const webhook = await deps.db.$transaction(async (tx) => {
      const turn =
        body.active === true
          ? { active: true, disabledAt: null, disabledReason: null, failureCount: 0 }
          : body.active === false
            ? { active: false, disabledAt: now, disabledReason: 'MANUAL' }
            : {};
      const done = await tx.webhookEndpoint.updateMany({
        where: { id, companyId },
        data: {
          ...(moved ? { url } : {}),
          ...(body.events ? { events: body.events } : {}),
          ...turn,
        },
      });
      if (!done.count) throw notFound();
      if (body.active === false) await cancelPending(tx, id);
      await audit(tx, {
        companyId,
        action: 'webhook.update',
        entity: 'WebhookEndpoint',
        entityId: id,
        actorUserId: o.userId,
        meta: {
          ...(moved ? { host: hostOf(url) } : {}),
          ...(body.events ? { events: body.events } : {}),
          ...(body.active === undefined ? {} : { active: body.active }),
        },
      });
      return tx.webhookEndpoint.findUniqueOrThrow({ where: { id }, select: webhookSelect });
    });
    res.json({ webhook });
  });

  r.post('/webhooks/:id/rotate', admin, on, async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const id = uuidParam(req);
    const body = parse(RotateBody, req.body ?? {});
    if (!(await deps.db.webhookEndpoint.count({ where: { id, companyId } }))) throw notFound();
    await reauth(o.userId, body);
    const secret = newSecret();
    await deps.db.$transaction(async (tx) => {
      const done = await tx.webhookEndpoint.updateMany({
        where: { id, companyId },
        data: { secretEnc: encryptSecret(secret, deps.config.settingsKey, id) },
      });
      if (!done.count) throw notFound();
      await audit(tx, {
        companyId,
        action: 'webhook.rotate',
        entity: 'WebhookEndpoint',
        entityId: id,
        actorUserId: o.userId,
      });
    });
    res.json({ secret });
  });

  r.delete('/webhooks/:id', admin, async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const id = uuidParam(req);
    await deps.db.$transaction(async (tx) => {
      // Доставките падат с адреса (onDelete: Cascade).
      const gone = await tx.webhookEndpoint.deleteMany({ where: { id, companyId } });
      if (!gone.count) throw notFound();
      await audit(tx, {
        companyId,
        action: 'webhook.delete',
        entity: 'WebhookEndpoint',
        entityId: id,
        actorUserId: o.userId,
      });
    });
    res.status(204).end();
  });

  return r;
}
