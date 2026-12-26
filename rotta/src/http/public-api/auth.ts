import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { sameHash, sha256Hex } from '../../auth/crypto.js';
import { hasScope, keyUsable, parseApiToken, type ApiScope } from '../../domain/api-key.js';
import { subscriptionOf } from '../../domain/subscription.js';
import { isModuleOn } from '../../services/modules.js';
import { HttpError } from '../errors.js';
import { bearerOf } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Входът на публичното API (SPEC инв. 104): Bearer ключ, без бисквитки. Един и същ 401 за всеки негоден ключ;
 * налучкването се брои по IP, а таванът на заявките — по ключ.
 */

export interface ApiKeyContext {
  id: string;
  companyId: string;
  scopes: string[];
  /** Ключ за един клиент: всичко се стеснява до портала му (инв. 73); `null` — цялата фирма. */
  customerId: string | null;
}

export const apiKeyOf = (res: Response): ApiKeyContext => {
  const k = res.locals.apiKey as ApiKeyContext | undefined;
  if (!k) throw new HttpError(401, 'INVALID_KEY');
  return k;
};

const RATE_LIMITED = { error: 'RATE_LIMITED' };
const FAILED_WINDOW_MS = 15 * 60_000;
const FAILED_LIMIT = 20;
const PER_KEY_LIMIT = 120;
const LAST_USED_EVERY_MS = 60_000;

/** Неуспешните входове от един IP (само 401): след 20 за 15 минути — 429 и за верен ключ. */
export const failedAuthLimiter = () =>
  rateLimit({
    windowMs: FAILED_WINDOW_MS,
    limit: FAILED_LIMIT,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    message: RATE_LIMITED,
  });

/** 120 заявки в минута на ключ; след входа, затова ключът е известен. */
export const perKeyLimiter = () =>
  rateLimit({
    windowMs: 60_000,
    limit: PER_KEY_LIMIT,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (_req, res) => apiKeyOf(res).id,
    message: RATE_LIMITED,
  });

function invalidKey(res: Response): HttpError {
  res.setHeader('WWW-Authenticate', 'Bearer realm="rotta", error="invalid_token"');
  return new HttpError(401, 'INVALID_KEY');
}

export function apiKeyAuth(deps: AppDeps) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const parsed = parseApiToken(bearerOf(req));
    if (!parsed) throw invalidKey(res);
    const key = await deps.db.apiKey.findUnique({
      where: { id: parsed.id },
      select: {
        id: true,
        companyId: true,
        scopes: true,
        customerId: true,
        secretHash: true,
        revokedAt: true,
        expiresAt: true,
        lastUsedAt: true,
        company: { select: { trialUntil: true, paidUntil: true } },
      },
    });
    const now = nowOf(deps);
    // Хешът се сравнява в постоянно време; отнет и изтекъл получават същия отговор като непознат.
    if (!key || !sameHash(sha256Hex(parsed.secret), key.secretHash) || !keyUsable(key, now)) {
      throw invalidKey(res);
    }
    res.locals.apiKey = {
      id: key.id,
      companyId: key.companyId,
      scopes: key.scopes,
      customerId: key.customerId,
    } satisfies ApiKeyContext;
    if (!(await isModuleOn(deps.db, key.companyId, 'API'))) throw new HttpError(409, 'MODULE_OFF');
    const write = req.method !== 'GET' && req.method !== 'HEAD';
    if (write && subscriptionOf(key.company, now).kind === 'expired') {
      throw new HttpError(402, 'SUBSCRIPTION_EXPIRED');
    }
    if (!key.lastUsedAt || now.getTime() - key.lastUsedAt.getTime() >= LAST_USED_EVERY_MS) {
      await deps.db.apiKey.updateMany({ where: { id: key.id }, data: { lastUsedAt: now } });
    }
    next();
  };
}

export const requireScope =
  (scope: ApiScope) =>
  (_req: Request, res: Response, next: NextFunction): void => {
    if (!hasScope(apiKeyOf(res).scopes, scope)) throw new HttpError(403, 'SCOPE');
    next();
  };

/** Редът в лога: маршрутът, статусът и началото на ключа — без токена и без тялото (инв. 104). */
export function apiAccessLog(deps: AppDeps) {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.on('finish', () => {
      const key = res.locals.apiKey as ApiKeyContext | undefined;
      deps.logger.info(
        {
          api: `${req.method} ${req.route?.path ?? req.path.split('?')[0]}`,
          status: res.statusCode,
          key: key?.id.slice(0, 8) ?? null,
        },
        'публично API',
      );
    });
    next();
  };
}
