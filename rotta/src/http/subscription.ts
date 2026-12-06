import type { NextFunction, Request, Response } from 'express';
import { subscriptionOf } from '../domain/subscription.js';
import { HttpError } from './errors.js';
import { INVITATION_ANSWER, officeOf } from './guards.js';
import { nowOf, type AppDeps } from './deps.js';

/**
 * Изтекъл абонамент = само четене (SPEC инв. 65): всяка офис заявка, която не е GET, → 402. Остават
 * отворени износът (Data Act), краят на договора, предпочитанията, поканите, плащането и мастър панелът.
 */
const OPEN = [
  /^\/me$/,
  // Поканата е за акаунта на човека, не за данни на изтеклата фирма.
  INVITATION_ANSWER,
  /^\/exports(\/|$)/,
  /^\/company\/closure$/,
  /^\/billing(\/|$)/,
  /^\/master(\/|$)/,
];

/**
 * Посоката на сигурността (инв. 104–105): каквото спира изтичане на данни навън, работи и при изтекъл
 * абонамент — иначе ключ, уебхук или линк, изтекли навън, не могат да се спрат 12 месеца.
 */
const STOP: ReadonlyArray<readonly [string, RegExp]> = [
  ['POST', /^\/api-keys\/[^/]+\/revoke$/],
  ['DELETE', /^\/webhooks\/[^/]+$/],
  ['DELETE', /^\/customers\/[^/]+\/portal-link$/],
  ['DELETE', /^\/tracking-links\/[^/]+$/],
  ['POST', /^\/modules\/[^/]+\/disable$/],
  ['POST', /^\/payroll(\/absences|\/trasferte)?\/disable$/],
];

export function subscriptionGuard(deps: AppDeps) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    const o = officeOf(res);
    if (!o.companyId || OPEN.some((r) => r.test(req.path))) return next();
    if (STOP.some(([m, r]) => m === req.method && r.test(req.path))) return next();
    const c = await deps.db.company.findUnique({
      where: { id: o.companyId },
      select: { trialUntil: true, paidUntil: true },
    });
    if (c && subscriptionOf(c, nowOf(deps)).kind === 'expired') {
      throw new HttpError(402, 'SUBSCRIPTION_EXPIRED');
    }
    next();
  };
}
