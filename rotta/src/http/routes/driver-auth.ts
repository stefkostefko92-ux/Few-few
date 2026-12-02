import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { dummyVerify, hashPassword, passwordSchema, verifyPassword } from '../../auth/password.js';
import {
  activate,
  openPasswordDevice,
  refresh,
  revokeAccountDevices,
  revokeDevice,
} from '../../services/devices.js';
import { recordFailedLogin } from '../../services/accounts.js';
import { audit } from '../../services/audit.js';
import { HttpError, badRequest, parse, unauthorized } from '../errors.js';
import { deviceOf, deviceSession } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Входът на телефона: QR активиране (инв. 8), имейл и парола (инв. 41), смяна на временната парола (инв. 43),
 * refresh (инв. 9, 36) и изход (инв. 37). Bearer, без бисквитки — CSRF не важи.
 */

const ActivateBody = z.strictObject({
  code: z.string().max(200),
  label: z.string().trim().max(80).optional(),
});
const LoginBody = z.strictObject({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(256),
  label: z.string().trim().max(80).optional(),
});
const PasswordBody = z.strictObject({
  currentPassword: z.string().min(1).max(256),
  newPassword: passwordSchema,
});
const RefreshBody = z.strictObject({ refreshToken: z.string().max(200) });

const INVALID = (): HttpError => new HttpError(401, 'INVALID_CREDENTIALS');

export function driverAuthRoutes(deps: AppDeps): Router {
  const r = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: deps.config.authRateLimit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'RATE_LIMITED' },
  });
  // Отделен бюджет: пробване на пароли от общ IP (CGNAT) не спира refresh-а на шофьорите (инв. 46).
  const refreshLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: deps.config.refreshRateLimit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'RATE_LIMITED' },
  });
  const json = express.json({ limit: '64kb' });
  /** Пуска и устройство, което още чака смяната на временната парола (инв. 42). */
  const pending = deviceSession(deps, { passwordPending: true });

  const profile = async (driverId: string, companyId: string) => {
    const [driver, company] = await Promise.all([
      deps.db.driver.findUniqueOrThrow({
        where: { id: driverId },
        select: { id: true, firstName: true, lastName: true, locale: true },
      }),
      deps.db.company.findUniqueOrThrow({
        where: { id: companyId },
        select: { id: true, name: true },
      }),
    ]);
    return { driver, company };
  };

  r.post('/activate', limiter, json, async (req, res) => {
    const body = parse(ActivateBody, req.body);
    const out = await activate(
      deps.db,
      body.code,
      body.label ?? null,
      deps.config.deviceJwtSecret,
      nowOf(deps),
    );
    if (!out.ok) throw unauthorized('INVALID_CODE');
    res.json({ ...out.pair, ...(await profile(out.driverId, out.companyId)) });
  });

  r.post('/login', limiter, json, async (req, res) => {
    const body = parse(LoginBody, req.body);
    const now = nowOf(deps);
    const user = await deps.db.user.findUnique({
      where: { email: body.email },
      include: { driver: { select: { id: true, companyId: true, active: true } } },
    });
    // Една и съща грешка и едно и също време за всеки отказ преди паролата (инв. 5).
    if (!user || !user.active || (user.lockedUntil && user.lockedUntil > now)) {
      await dummyVerify(body.password);
      throw INVALID();
    }
    if (!(await verifyPassword(user.passwordHash, body.password))) {
      await recordFailedLogin(deps.db, user.id, now);
      throw INVALID();
    }
    const d = user.driver;
    const pair = await deps.db.$transaction(async (tx) => {
      // Само ако акаунтът е същият като прочетения преди argon2: нулиране между двете печели (инв. 46).
      const same = await tx.user.updateMany({
        where: {
          id: user.id,
          active: true,
          sessionVersion: user.sessionVersion,
          passwordHash: user.passwordHash,
        },
        data: { failedLogins: 0, lockouts: 0, lockedUntil: null },
      });
      if (same.count !== 1) throw INVALID();
      const member =
        d?.active &&
        (await tx.membership.findUnique({
          where: { userId_companyId: { userId: user.id, companyId: d.companyId } },
          select: { id: true },
        }));
      if (!d || !member) throw new HttpError(403, 'NO_DRIVER_ACCESS');
      const tokens = await openPasswordDevice(
        tx,
        { companyId: d.companyId, driverId: d.id, userId: user.id },
        body.label ?? null,
        deps.config.deviceJwtSecret,
        now,
      );
      return { tokens, driverId: d.id, companyId: d.companyId };
    });
    res.json({
      ...pair.tokens,
      mustChangePassword: user.mustChangePassword,
      ...(await profile(pair.driverId, pair.companyId)),
    });
  });

  r.post('/password', limiter, pending, json, async (req, res) => {
    const body = parse(PasswordBody, req.body);
    const dev = deviceOf(res);
    const now = nowOf(deps);
    const userId =
      dev.userId ??
      (
        await deps.db.driver.findUnique({
          where: { id: dev.driverId },
          select: { userId: true },
        })
      )?.userId ??
      null;
    if (!userId) throw new HttpError(404, 'NO_ACCOUNT');
    const user = await deps.db.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.lockedUntil && user.lockedUntil > now) throw new HttpError(403, 'REAUTH_FAILED');
    // 403, не 401: за телефона 401 значи „токенът не важи“ и би го изписало.
    if (!(await verifyPassword(user.passwordHash, body.currentPassword))) {
      await recordFailedLogin(deps.db, user.id, now);
      throw new HttpError(403, 'REAUTH_FAILED');
    }
    if (body.newPassword === body.currentPassword) throw badRequest('SAME_PASSWORD');
    const passwordHash = await hashPassword(body.newPassword);
    await deps.db.$transaction(async (tx) => {
      const alive = await tx.device.count({ where: { id: dev.deviceId, revokedAt: null } });
      if (!alive) throw unauthorized();
      // Записва само ако никой не е сменил акаунта, докато argon2 работеше (нулиране от офиса — инв. 46).
      const changed = await tx.user.updateMany({
        where: { id: userId, sessionVersion: user.sessionVersion, passwordHash: user.passwordHash },
        data: {
          passwordHash,
          mustChangePassword: false,
          failedLogins: 0,
          lockouts: 0,
          lockedUntil: null,
          sessionVersion: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new HttpError(409, 'ACCOUNT_CHANGED');
      await revokeAccountDevices(
        tx,
        userId,
        { keepDeviceId: dev.deviceId },
        now,
        'PASSWORD_CHANGED',
      );
      await audit(tx, {
        companyId: dev.companyId,
        action: 'user.password',
        entity: 'User',
        entityId: userId,
        actorDeviceId: dev.deviceId,
        subjectDriverId: dev.driverId,
      });
    });
    res.json({ ok: true });
  });

  r.post('/token/refresh', refreshLimiter, json, async (req, res) => {
    const body = parse(RefreshBody, req.body);
    const pair = await refresh(
      deps.db,
      body.refreshToken,
      deps.config.deviceJwtSecret,
      nowOf(deps),
    );
    if (!pair) throw unauthorized('INVALID_TOKEN');
    res.json(pair);
  });

  /** „Отвържи телефона“: отписва само това устройство и затваря сесията му (SPEC инв. 37). */
  r.post('/logout', pending, async (_req, res) => {
    const dev = deviceOf(res);
    const now = nowOf(deps);
    await deps.db.$transaction(async (tx) => {
      await revokeDevice(tx, dev.deviceId, now, 'LOGOUT');
      await audit(tx, {
        companyId: dev.companyId,
        action: 'device.logout',
        entity: 'Device',
        entityId: dev.deviceId,
        actorDeviceId: dev.deviceId,
        subjectDriverId: dev.driverId,
      });
    });
    res.json({ ok: true });
  });

  return r;
}
