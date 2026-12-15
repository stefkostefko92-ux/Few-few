import { Router, type Response } from 'express';
import rateLimit from 'express-rate-limit';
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
import { canUseOffice, isRole, needsSecondFactor } from '../../domain/roles.js';
import { audit } from '../../services/audit.js';
import { recordFailedLogin } from '../../services/accounts.js';
import { pendingInvitations } from '../../services/member-invites.js';
import { HttpError, notFound, parse, unauthorized, invalidCredentials } from '../errors.js';
import { SESSION_COOKIE, officeOf, officeSession } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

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

export async function officeMemberships(deps: AppDeps, userId: string) {
  const all = await deps.db.membership.findMany({
    where: { userId },
    include: { company: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return all.filter((m) => isRole(m.role) && canUseOffice(m.role));
}

/** `secondFactor` — сесията е минала през TOTP; без него ролите от TOTP_ROLES не важат (guards.ts). */
export async function issueSession(
  deps: AppDeps,
  res: Response,
  user: Pick<User, 'id' | 'sessionVersion'>,
  companyId: string | null,
  secondFactor: boolean,
): Promise<void> {
  let membershipVersion = 0;
  if (companyId) {
    const m = await deps.db.membership.findUnique({
      where: { userId_companyId: { userId: user.id, companyId } },
    });
    membershipVersion = m?.version ?? 0;
  }
  const token = await signOffice(
    {
      userId: user.id,
      companyId,
      sessionVersion: user.sessionVersion,
      membershipVersion,
      secondFactor,
    },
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

/** Пълен вход: грешките и заключванията се нулират (SPEC инв. 5). */
const clearFailures = (deps: AppDeps, userId: string) =>
  deps.db.user.update({
    where: { id: userId },
    data: { failedLogins: 0, lockouts: 0, lockedUntil: null },
  });

const isLocked = (user: User, now: Date): boolean =>
  user.lockedUntil !== null && user.lockedUntil > now;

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
      throw invalidCredentials();
    }
    const now = nowOf(deps);
    if (isLocked(user, now)) {
      await dummyVerify(body.password);
      throw invalidCredentials();
    }
    if (!(await verifyPassword(user.passwordHash, body.password))) {
      await registerFailure(deps, user);
      throw invalidCredentials();
    }
    const memberships = await officeMemberships(deps, user.id);
    const needsTotp =
      user.platformAdmin || memberships.some((m) => isRole(m.role) && needsSecondFactor(m.role));
    // С TOTP броячът се нулира чак след втория фактор: иначе вярна парола и грешни кодове никога не
    // заключват (прегледът 05.12.2026).
    if (!needsTotp) await clearFailures(deps, user.id);
    // Временна парола не отваря офиса (инв. 44).
    if (user.mustChangePassword) throw new HttpError(403, 'PASSWORD_CHANGE_REQUIRED');
    // Без фирма влиза само акаунт с висяща покана — за да отговори на нея (инв. 44).
    if (
      !memberships.length &&
      !user.platformAdmin &&
      !(await pendingInvitations(deps.db, user.id, now)).length
    ) {
      throw new HttpError(403, 'NO_OFFICE_ACCESS');
    }
    const chosen =
      memberships.find((m) => m.companyId === body.companyId) ?? memberships[0] ?? null;
    const companyId = chosen?.companyId ?? null;
    if (!needsTotp) {
      await issueSession(deps, res, user, companyId, false);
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
    if (isLocked(user, now)) throw unauthorized('INVALID_CODE');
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
      data: {
        totpLastStep: step,
        totpConfirmedAt: user.totpConfirmedAt ?? now,
        failedLogins: 0,
        lockouts: 0,
        lockedUntil: null,
      },
    });
    if (taken.count !== 1) throw unauthorized('INVALID_CODE');
    await issueSession(deps, res, user, ch.companyId, true);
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

  // Повторната проверка на паролата е като входа: лимит по адрес и заключване (прегледът 05.12.2026).
  r.post('/password', limiter, session, async (req, res) => {
    const body = parse(PasswordBody, req.body);
    const o = officeOf(res);
    const user = await deps.db.user.findUniqueOrThrow({ where: { id: o.userId } });
    if (isLocked(user, nowOf(deps))) {
      await dummyVerify(body.currentPassword);
      throw unauthorized('REAUTH_FAILED');
    }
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
    await issueSession(deps, res, updated, o.companyId, o.secondFactor);
    res.json({ ok: true });
  });

  /** Смяна на активната фирма. Платформеният админ влиза само с валиден SupportGrant (M2). */
  r.post('/company', session, async (req, res) => {
    const body = parse(CompanyBody, req.body);
    const o = officeOf(res);
    const user = await deps.db.user.findUniqueOrThrow({ where: { id: o.userId } });
    const m = (await officeMemberships(deps, user.id)).find((x) => x.companyId === body.companyId);
    // Роля с TOTP в другата фирма не се отваря от сесия без втори фактор — нов вход (прегледът 05.12.2026).
    if (m && isRole(m.role) && needsSecondFactor(m.role) && !o.secondFactor) {
      throw unauthorized('TOTP_REQUIRED');
    }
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
    await issueSession(deps, res, user, body.companyId, o.secondFactor);
    res.json({ ok: true });
  });

  return r;
}
