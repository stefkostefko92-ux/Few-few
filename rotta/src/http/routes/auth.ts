import { Router, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { driverCap } from '../../billing/cap.js';
import { subscriptionOf } from '../../domain/subscription.js';
import { z } from 'zod';
import type { User } from '@prisma/client';
import { dummyVerify, hashPassword, passwordSchema, verifyPassword } from '../../auth/password.js';
import { decryptSecret, encryptSecret } from '../../auth/crypto.js';
import { generateTotpSecret, otpauthUri, verifyTotp } from '../../auth/totp.js';
import {
  OFFICE_SESSION_HOURS,
  signChallenge,
  signOffice,
  verifyChallenge,
} from '../../auth/tokens.js';
import { canUseOffice, isRole, type Role } from '../../domain/roles.js';
import { audit } from '../../services/audit.js';
import { loadProfile, seesPositions } from '../../services/tracking.js';
import { recordFailedLogin } from '../../services/accounts.js';
import { HttpError, notFound, parse, unauthorized } from '../errors.js';
import { SESSION_COOKIE, officeOf, officeSession } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

const INVALID = (): HttpError => new HttpError(401, 'INVALID_CREDENTIALS');
const TOTP_ROLES: Role[] = ['OWNER', 'ADMIN'];

const LoginBody = z.strictObject({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(256),
  companyId: z.uuid().optional(),
});
const TotpBody = z.strictObject({ challenge: z.string().max(2048), code: z.string().max(10) });
const PasswordBody = z.strictObject({
  currentPassword: z.string().min(1).max(256),
  newPassword: passwordSchema,
});
const CompanyBody = z.strictObject({ companyId: z.uuid() });

async function officeMemberships(deps: AppDeps, userId: string) {
  const all = await deps.db.membership.findMany({
    where: { userId },
    include: { company: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return all.filter((m) => isRole(m.role) && canUseOffice(m.role));
}

export async function issueSession(
  deps: AppDeps,
  res: Response,
  user: Pick<User, 'id' | 'sessionVersion'>,
  companyId: string | null,
): Promise<void> {
  let membershipVersion = 0;
  if (companyId) {
    const m = await deps.db.membership.findUnique({
      where: { userId_companyId: { userId: user.id, companyId } },
    });
    membershipVersion = m?.version ?? 0;
  }
  const token = await signOffice(
    { userId: user.id, companyId, sessionVersion: user.sessionVersion, membershipVersion },
    deps.config.officeJwtSecret,
  );
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: deps.config.cookieSecure,
    sameSite: 'strict',
    path: '/',
    maxAge: OFFICE_SESSION_HOURS * 3_600_000,
  });
}

const registerFailure = (deps: AppDeps, user: User): Promise<void> =>
  recordFailedLogin(deps.db, user.id, nowOf(deps));

export function authRoutes(deps: AppDeps): Router {
  const r = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: deps.config.authRateLimit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'RATE_LIMITED' },
  });

  r.post('/login', limiter, async (req, res) => {
    const body = parse(LoginBody, req.body);
    const user = await deps.db.user.findUnique({ where: { email: body.email } });
    if (!user || !user.active) {
      await dummyVerify(body.password);
      throw INVALID();
    }
    const now = nowOf(deps);
    if (user.lockedUntil && user.lockedUntil > now) {
      await dummyVerify(body.password);
      throw INVALID();
    }
    if (!(await verifyPassword(user.passwordHash, body.password))) {
      await registerFailure(deps, user);
      throw INVALID();
    }
    await deps.db.user.update({
      where: { id: user.id },
      data: { failedLogins: 0, lockouts: 0, lockedUntil: null },
    });
    // Временна парола не отваря офиса (инв. 44).
    if (user.mustChangePassword) throw new HttpError(403, 'PASSWORD_CHANGE_REQUIRED');
    const memberships = await officeMemberships(deps, user.id);
    if (!memberships.length && !user.platformAdmin) throw new HttpError(403, 'NO_OFFICE_ACCESS');
    const chosen =
      memberships.find((m) => m.companyId === body.companyId) ?? memberships[0] ?? null;
    const companyId = chosen?.companyId ?? null;
    const needsTotp =
      user.platformAdmin || memberships.some((m) => TOTP_ROLES.includes(m.role as Role));
    if (!needsTotp) {
      await issueSession(deps, res, user, companyId);
      res.json({ status: 'OK', companies: memberships.map((m) => m.company) });
      return;
    }
    const challenge = await signChallenge(user.id, companyId, deps.config.officeJwtSecret);
    if (!user.totpConfirmedAt || !user.totpSecretEnc) {
      const secret = generateTotpSecret();
      await deps.db.user.update({
        where: { id: user.id },
        data: { totpSecretEnc: encryptSecret(secret, deps.config.totpKey), totpLastStep: null },
      });
      res.json({ status: 'TOTP_SETUP', challenge, otpauthUri: otpauthUri(secret, user.email) });
      return;
    }
    res.json({ status: 'TOTP_REQUIRED', challenge });
  });

  r.post('/totp', limiter, async (req, res) => {
    const body = parse(TotpBody, req.body);
    const ch = await verifyChallenge(body.challenge, deps.config.officeJwtSecret);
    if (!ch) throw unauthorized('INVALID_CODE');
    const user = await deps.db.user.findUnique({ where: { id: ch.userId } });
    if (!user || !user.active || !user.totpSecretEnc) throw unauthorized('INVALID_CODE');
    const now = nowOf(deps);
    if (user.lockedUntil && user.lockedUntil > now) throw unauthorized('INVALID_CODE');
    const secret = decryptSecret(user.totpSecretEnc, deps.config.totpKey);
    const step = verifyTotp(secret, body.code, Math.floor(now.getTime() / 1000), user.totpLastStep);
    if (step === null) {
      await registerFailure(deps, user);
      throw unauthorized('INVALID_CODE');
    }
    // Атомарно: една стъпка минава веднъж и при две паралелни заявки.
    const taken = await deps.db.user.updateMany({
      where: {
        id: user.id,
        OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }],
      },
      data: { totpLastStep: step, totpConfirmedAt: user.totpConfirmedAt ?? now, failedLogins: 0 },
    });
    if (taken.count !== 1) throw unauthorized('INVALID_CODE');
    await issueSession(deps, res, user, ch.companyId);
    res.json({ status: 'OK' });
  });

  const session = officeSession(deps);

  r.post('/logout', session, async (_req, res) => {
    const o = officeOf(res);
    await deps.db.user.update({
      where: { id: o.userId },
      data: { sessionVersion: { increment: 1 } },
    });
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  r.post('/password', session, async (req, res) => {
    const body = parse(PasswordBody, req.body);
    const o = officeOf(res);
    const user = await deps.db.user.findUniqueOrThrow({ where: { id: o.userId } });
    if (!(await verifyPassword(user.passwordHash, body.currentPassword))) {
      await registerFailure(deps, user);
      throw unauthorized('REAUTH_FAILED');
    }
    const updated = await deps.db.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await hashPassword(body.newPassword),
        sessionVersion: { increment: 1 },
      },
    });
    await audit(deps.db, {
      companyId: o.companyId,
      action: 'user.password',
      entity: 'User',
      entityId: user.id,
      actorUserId: user.id,
    });
    await issueSession(deps, res, updated, o.companyId);
    res.json({ ok: true });
  });

  /** Смяна на активната фирма. Платформеният админ влиза само с валиден SupportGrant (M2). */
  r.post('/company', session, async (req, res) => {
    const body = parse(CompanyBody, req.body);
    const o = officeOf(res);
    const user = await deps.db.user.findUniqueOrThrow({ where: { id: o.userId } });
    const m = (await officeMemberships(deps, user.id)).find((x) => x.companyId === body.companyId);
    if (!m) {
      const grant = user.platformAdmin
        ? await deps.db.supportGrant.findFirst({
            where: {
              companyId: body.companyId,
              granteeId: user.id,
              revokedAt: null,
              expiresAt: { gt: nowOf(deps) },
            },
          })
        : null;
      if (!grant) throw notFound();
      await audit(deps.db, {
        companyId: body.companyId,
        action: 'support.enter',
        entity: 'SupportGrant',
        entityId: grant.id,
        actorUserId: user.id,
      });
    }
    await issueSession(deps, res, user, body.companyId);
    res.json({ ok: true });
  });

  return r;
}

const PrefsBody = z
  .strictObject({
    locale: z.enum(['it', 'en', 'bg']),
    theme: z.enum(['light', 'dark', 'system']),
  })
  .partial();

/** Кой е влязъл, къде и с какви предпочитания (SPEC инв. 50): езикът и темата са в базата. */
export function meRoute(deps: AppDeps): Router {
  const r = Router();
  r.get('/me', async (_req, res) => {
    const o = officeOf(res);
    const user = await deps.db.user.findUniqueOrThrow({
      where: { id: o.userId },
      select: { id: true, name: true, email: true, locale: true, theme: true },
    });
    const row = o.companyId
      ? await deps.db.company.findUnique({
          where: { id: o.companyId },
          select: {
            id: true,
            name: true,
            trialUntil: true,
            paidUntil: true,
            maxDrivers: true,
            _count: { select: { drivers: { where: { active: true } } } },
          },
        })
      : null;
    // Абонаментът за лентата в уеба (SPEC инв. 65).
    const company = row
      ? {
          id: row.id,
          name: row.name,
          subscription: {
            ...subscriptionOf(row, nowOf(deps)),
            maxDrivers: await driverCap(deps.db, row.id, nowOf(deps)),
            drivers: row._count.drivers,
          },
        }
      : null;
    const companies = (await officeMemberships(deps, o.userId)).map((m) => m.company);
    // GPS за уеба (инв. 80): включен ли е профилът и вижда ли този вход позициите; сървърът проверява пак при четене.
    const profile = o.companyId ? await loadProfile(deps.db, o.companyId) : null;
    const tracking = profile ? { active: profile.active, live: seesPositions(profile, o) } : null;
    const { locale, theme, ...who } = user;
    res.json({
      user: who,
      company,
      companies,
      role: o.role,
      platformAdmin: o.platformAdmin,
      support: o.support,
      tracking,
      prefs: { locale, theme },
    });
  });

  r.patch('/me', async (req, res) => {
    const body = parse(PrefsBody, req.body);
    const o = officeOf(res);
    const prefs = await deps.db.user.update({
      where: { id: o.userId },
      data: body,
      select: { locale: true, theme: true },
    });
    res.json({ prefs });
  });
  return r;
}
