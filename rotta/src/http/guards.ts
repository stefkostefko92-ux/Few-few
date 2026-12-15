import type { NextFunction, Request, Response } from 'express';
import type { Role } from '../domain/roles.js';
import { atLeast, canUseOffice, isRole, needsSecondFactor } from '../domain/roles.js';
import { verifyDevice, verifyOffice } from '../auth/tokens.js';
import { HttpError, forbidden, notFound, unauthorized } from './errors.js';
import { nowOf, type AppDeps } from './deps.js';

export const SESSION_COOKIE = 'rotta_session';

/** Офисът в res.locals — ролята е прочетена от базата при ТАЗИ заявка (C2). */
export interface OfficeContext {
  userId: string;
  platformAdmin: boolean;
  companyId: string | null;
  role: Role | null;
  /** Платформен админ по SupportGrant — само четене (M2). */
  support: { includePositions: boolean; includeFiles: boolean } | null;
  /** Сесията е минала през TOTP — пренася се при всяко преиздаване (смяна на паролата и на фирмата). */
  secondFactor: boolean;
}

export interface DeviceContext {
  deviceId: string;
  companyId: string;
  driverId: string;
  /** Акаунтът, с който устройството е влязло с парола; null при QR (инв. 41). */
  userId: string | null;
}

export const officeOf = (res: Response): OfficeContext => {
  const o = res.locals.office as OfficeContext | undefined;
  if (!o) throw unauthorized();
  return o;
};

/** Фирмата на сесията — единственият източник на companyId (инв. 1). Без фирма → 404. */
export const companyOf = (res: Response): string => {
  const id = officeOf(res).companyId;
  if (!id) throw notFound();
  return id;
};

export const deviceOf = (res: Response): DeviceContext => {
  const d = res.locals.device as DeviceContext | undefined;
  if (!d) throw unauthorized();
  return d;
};

/** CSRF: всяка заявка с бисквитка, която променя нещо, идва от нашия Origin (плюс SameSite=Strict). */
export function sameOrigin(appOrigin: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    if (req.get('origin') === appOrigin) return next();
    res.status(403).json({ error: 'BAD_ORIGIN' });
  };
}

/**
 * Сесията на офиса от бисквитката: ролята е прочетена от базата сега (C2). null — невалидна. Ползват я
 * middleware-ът и потокът на събитията, който я проверява наново по време на връзката (инв. 47).
 */
export async function resolveOffice(deps: AppDeps, token: string): Promise<OfficeContext | null> {
  const claims = await verifyOffice(token, deps.config.officeJwtSecret);
  if (!claims) return null;
  const user = await deps.db.user.findUnique({ where: { id: claims.userId } });
  if (!user || !user.active || user.sessionVersion !== claims.sessionVersion) return null;
  // Платформеният админ влиза само с TOTP (инв. 63); флаг, вдигнат след вход без него, не важи.
  if (user.platformAdmin && !claims.secondFactor) return null;

  const ctx: OfficeContext = {
    userId: user.id,
    platformAdmin: user.platformAdmin,
    companyId: null,
    role: null,
    support: null,
    secondFactor: claims.secondFactor,
  };
  if (claims.companyId) {
    const m = await deps.db.membership.findUnique({
      where: { userId_companyId: { userId: user.id, companyId: claims.companyId } },
    });
    if (m && isRole(m.role) && canUseOffice(m.role)) {
      // Повишение до роля с TOTP след вход без втори фактор → нов вход (прегледът 05.12.2026).
      if (needsSecondFactor(m.role) && !claims.secondFactor) return null;
      ctx.companyId = m.companyId;
      ctx.role = m.role;
    } else if (user.platformAdmin) {
      const grant = await deps.db.supportGrant.findFirst({
        where: {
          companyId: claims.companyId,
          granteeId: user.id,
          revokedAt: null,
          expiresAt: { gt: nowOf(deps) },
        },
        orderBy: { expiresAt: 'desc' },
      });
      if (grant) {
        ctx.companyId = claims.companyId;
        ctx.role = 'VIEWER';
        ctx.support = {
          includePositions: grant.includePositions,
          includeFiles: grant.includeFiles,
        };
      }
    }
  }
  return ctx;
}

export function officeSession(deps: AppDeps) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token !== 'string') throw unauthorized();
    const ctx = await resolveOffice(deps, token);
    if (!ctx) throw unauthorized();
    res.locals.office = ctx;
    next();
  };
}

/** Фирма + минимална роля. Поддръжката е само за четене. */
export function requireRole(min: Role) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const o = officeOf(res);
    companyOf(res);
    if (!o.role || !atLeast(o.role, min)) throw forbidden();
    if (o.support && req.method !== 'GET') throw forbidden();
    next();
  };
}

/** Минимална роля или изрично изброените. */
function requireRoleOr(min: Role, ...also: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const o = officeOf(res);
    companyOf(res);
    if (!o.role || !(atLeast(o.role, min) || also.includes(o.role))) throw forbidden();
    if (o.support && req.method !== 'GET') throw forbidden();
    next();
  };
}

/** Четенето на Presenze (SPEC инв. 91): от MANAGER нагоре и консултантът по заплатите. */
export const presenzeReaders = requireRoleOr('MANAGER', 'PAYROLL');

/**
 * Видът на отсъствието (SPEC инв. 92, чл. 9 GDPR): само OWNER, ADMIN и консултантът — никога MANAGER, DISPATCHER
 * или поддръжката на платформата.
 */
export const seesAbsenceKinds = (res: Response): boolean => {
  const o = officeOf(res);
  return !o.support && (o.role === 'OWNER' || o.role === 'ADMIN' || o.role === 'PAYROLL');
};

/** Консултантът вижда само служителите: самонаетите и тези от агенция не са в неговите заплати. */
export const employeesOnly = (res: Response): boolean => officeOf(res).role === 'PAYROLL';

/** Какво може консултантът по заплатите (SPEC инв. 91): `/me` (и своите предпочитания) и четенето на Presenze. */
const PAYROLL_READ = [
  /^\/me$/,
  /^\/payroll\/drivers$/,
  /^\/payroll\/months\/[^/]+$/,
  /^\/payroll\/months\/[^/]+\/export\.(csv|xlsx)$/,
  /^\/payroll\/drivers\/[^/]+\/months\/[^/]+$/,
  /^\/payroll\/drivers\/[^/]+\/months\/[^/]+\/pdf$/,
  /^\/payroll\/absences$/,
  // Командировките (SPEC инв. 93) — четене на деня на служителя.
  /^\/payroll\/drivers\/[^/]+\/months\/[^/]+\/trasferte$/,
];

/** Отговорът на покана за членство в друга фирма (SPEC инв. 44). */
export const INVITATION_ANSWER = /^\/me\/invitations\/[^/]+\/(accept|decline)$/;

/** Веднага след сесията: ролята PAYROLL стига само до списъка по-горе; всичко друго → 403 (allowlist). */
export function payrollScope(req: Request, res: Response, next: NextFunction): void {
  const o = officeOf(res);
  if (o.role !== 'PAYROLL') return next();
  const read =
    (req.method === 'GET' || req.method === 'HEAD') && PAYROLL_READ.some((re) => re.test(req.path));
  // Езикът и темата са негови предпочитания, а поканите — неговият акаунт, не данни на фирмата.
  const ok =
    read ||
    (req.method === 'PATCH' && req.path === '/me') ||
    (req.method === 'POST' && INVITATION_ANSWER.test(req.path));
  if (!ok) throw forbidden();
  next();
}

/**
 * Мастър панелът (SPEC инв. 63): само платформеният админ, и то не в сесия за поддръжка на фирма. Входът му
 * вече иска TOTP; промените искат и повторен вход.
 */
export function requirePlatformAdmin(_req: Request, res: Response, next: NextFunction): void {
  const o = officeOf(res);
  if (!o.platformAdmin || o.support) throw forbidden();
  next();
}

/** Точно определени роли (не стълба) — например профилът за GPS (само OWNER). */
export function requireExactly(...roles: Role[]) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const o = officeOf(res);
    companyOf(res);
    if (o.support || !o.role || !roles.includes(o.role)) throw forbidden();
    next();
  };
}

/**
 * Устройството зад Bearer токена, проверено наново в базата: отписване, активен шофьор и акаунт, същата фирма
 * (H2). `null` — невалидно. Ползва го и потокът към телефона при всяка повторна проверка (инв. 79).
 */
export async function resolveDevice(
  deps: AppDeps,
  token: string,
): Promise<{ device: DeviceContext; mustChangePassword: boolean } | null> {
  if (!token) return null;
  const claims = await verifyDevice(token, deps.config.deviceJwtSecret);
  if (!claims) return null;
  const device = await deps.db.device.findUnique({
    where: { id: claims.deviceId },
    include: {
      driver: { select: { active: true } },
      user: { select: { active: true, mustChangePassword: true } },
    },
  });
  if (
    !device ||
    device.revokedAt ||
    !device.driver.active ||
    (device.user !== null && !device.user.active) ||
    device.companyId !== claims.companyId ||
    device.driverId !== claims.driverId
  ) {
    return null;
  }
  return {
    device: {
      deviceId: device.id,
      companyId: device.companyId,
      driverId: device.driverId,
      userId: device.userId,
    },
    mustChangePassword: device.user?.mustChangePassword ?? false,
  };
}

/** Bearer токенът от заглавката или празен низ. */
export const bearerOf = (req: Request): string =>
  /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1] ?? '';

/**
 * Bearer токен на устройството при всяка заявка. `passwordPending` пуска само маршрутите, нужни за смяната на
 * временната парола (инв. 42): `password` и `logout`.
 */
export function deviceSession(deps: AppDeps, opts: { passwordPending?: boolean } = {}) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const found = await resolveDevice(deps, bearerOf(req));
    if (!found) throw unauthorized();
    if (found.mustChangePassword && !opts.passwordPending) {
      throw new HttpError(403, 'PASSWORD_CHANGE_REQUIRED');
    }
    res.locals.device = found.device;
    next();
  };
}
