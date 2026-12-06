import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { randomToken, sha256Hex } from '../../auth/crypto.js';
import {
  API_SCOPES,
  MAX_ACTIVE_KEYS,
  formatApiToken,
  keyPrefix,
  maxKeyExpiry,
} from '../../domain/api-key.js';
import { audit } from '../../services/audit.js';
import { holdModule, moduleOn } from '../../services/modules.js';
import { badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';
import { assertCustomer } from './trip-schema.js';

/**
 * Ключовете на публичното API в офиса (SPEC инв. 104): ADMIN+. Създаването е с повторен вход и при включен модул;
 * списъкът и отнемането работят и при изключен — отнемането е посоката на сигурността. Ключ за един клиент
 * (`customerId`) вижда само каквото вижда порталът му; клиентът се задава само при създаване.
 */

const CreateBody = z.strictObject({
  name: z.string().trim().min(1).max(60),
  scopes: z
    .array(z.enum(API_SCOPES))
    .min(1)
    .max(API_SCOPES.length)
    .refine((s) => new Set(s).size === s.length),
  expiresAt: z.iso.datetime({ offset: true }).optional(),
  customerId: z.uuid().optional(),
  password: z.string().max(256).optional(),
  totpCode: z.string().max(10).optional(),
});

const keySelect = {
  id: true,
  name: true,
  scopes: true,
  createdAt: true,
  lastUsedAt: true,
  expiresAt: true,
  revokedAt: true,
  createdById: true,
  customer: { select: { id: true, name: true } },
} as const;

type KeyRow = {
  id: string;
  name: string;
  scopes: string[];
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdById: string | null;
  customer: { id: string; name: string } | null;
};

const keyView = (k: KeyRow) => ({ ...k, prefix: keyPrefix(k.id) });

export function apiKeyRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/api-keys', requireRole('ADMIN'), async (_req, res) => {
    const rows = await deps.db.apiKey.findMany({
      where: { companyId: companyOf(res) },
      select: keySelect,
      orderBy: { createdAt: 'desc' },
    });
    res.json({ keys: rows.map(keyView) });
  });

  r.post('/api-keys', requireRole('ADMIN'), moduleOn(deps, 'API'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(CreateBody, req.body);
    const now = nowOf(deps);
    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
    if (expiresAt && (expiresAt <= now || expiresAt > maxKeyExpiry(now))) {
      throw badRequest('KEY_EXPIRY');
    }
    const live = { companyId, revokedAt: null };
    if ((await deps.db.apiKey.count({ where: live })) >= MAX_ACTIVE_KEYS)
      throw conflict('KEY_LIMIT');
    await assertCustomer(deps.db, companyId, body.customerId);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, body.password, body.totpCode, now);
    const id = randomUUID();
    const secret = randomToken(32);
    const key = await deps.db.$transaction(async (tx) => {
      await holdModule(tx, companyId, 'API');
      // Броят под заключване на фирмата: два едновременни заявки не минават 20.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`apikey:${companyId}`}))`;
      if ((await tx.apiKey.count({ where: live })) >= MAX_ACTIVE_KEYS) throw conflict('KEY_LIMIT');
      const made = await tx.apiKey.create({
        data: {
          id,
          companyId,
          name: body.name,
          scopes: body.scopes,
          secretHash: sha256Hex(secret),
          expiresAt,
          createdById: o.userId,
          customerId: body.customerId ?? null,
        },
        select: keySelect,
      });
      await audit(tx, {
        companyId,
        action: 'apikey.create',
        entity: 'ApiKey',
        entityId: id,
        actorUserId: o.userId,
        meta: {
          name: body.name,
          scopes: body.scopes,
          expiresAt: expiresAt?.toISOString() ?? null,
          customerId: body.customerId ?? null,
        },
      });
      return made;
    });
    // Токенът е само тук: в базата е хешът на тайната.
    res.status(201).json({ key: keyView(key), token: formatApiToken(id, secret) });
  });

  r.post('/api-keys/:id/revoke', requireRole('ADMIN'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const id = uuidParam(req);
    const key = await deps.db.$transaction(async (tx) => {
      const done = await tx.apiKey.updateMany({
        where: { id, companyId, revokedAt: null },
        data: { revokedAt: nowOf(deps), revokedById: o.userId },
      });
      if (!done.count) {
        if (!(await tx.apiKey.count({ where: { id, companyId } }))) throw notFound();
        throw conflict('REVOKED');
      }
      await audit(tx, {
        companyId,
        action: 'apikey.revoke',
        entity: 'ApiKey',
        entityId: id,
        actorUserId: o.userId,
      });
      return tx.apiKey.findUniqueOrThrow({ where: { id }, select: keySelect });
    });
    res.json({ key: keyView(key) });
  });

  return r;
}
