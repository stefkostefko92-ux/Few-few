import type { PrismaClient } from '@prisma/client';
import { randomToken, sameHash, sha256Hex, splitToken } from '../auth/crypto.js';
import { signDevice } from '../auth/tokens.js';
import type { Tx } from '../http/deps.js';
import { audit } from './audit.js';

/** Устройство на шофьора: активиране с код и сменящ се refresh токен (SPEC инв. 8–9). */

export const MAX_ACTIVATION_ATTEMPTS = 5;
export const REFRESH_DAYS = 30;
/**
 * Повтор със същия refresh токен до 60 с след смяната му не е кражба, а изгубен отговор: телефонът е загубил
 * покритие или процесът е умрял, преди да запише новия токен (SPEC инв. 36). Важи само ако наследникът още не е
 * ползван; тогава той умира и се издава нов.
 */
export const REFRESH_RETRY_MS = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  deviceId: string;
}

/** Отписва устройствата на шофьора и затваря отворените му сесии. */
export async function revokeDriverDevices(
  tx: Tx,
  driverId: string,
  now: Date,
  reason: string,
): Promise<void> {
  await tx.device.updateMany({ where: { driverId, revokedAt: null }, data: { revokedAt: now } });
  await closeSessions(tx, { driverId }, now, reason);
}

export async function revokeDevice(
  tx: Tx,
  deviceId: string,
  now: Date,
  reason: string,
): Promise<void> {
  await tx.device.updateMany({
    where: { id: deviceId, revokedAt: null },
    data: { revokedAt: now },
  });
  await closeSessions(tx, { deviceId }, now, reason);
}

/** Затваря отворени сесии (и отворените им почивки) по филтър. Връща колко. */
export async function closeSessions(
  tx: Tx | PrismaClient,
  where: { driverId?: string; deviceId?: string; companyId?: string; id?: { in: string[] } },
  now: Date,
  reason: string,
): Promise<number> {
  const open = await tx.trackingSession.findMany({
    where: { ...where, endedAt: null },
    select: { id: true },
  });
  if (!open.length) return 0;
  const ids = open.map((s) => s.id);
  await tx.trackingBreak.updateMany({
    where: { sessionId: { in: ids }, endedAt: null },
    data: { endedAt: now },
  });
  const done = await tx.trackingSession.updateMany({
    where: { id: { in: ids }, endedAt: null },
    data: { endedAt: now, endReason: reason },
  });
  return done.count;
}

async function issuePair(
  tx: Tx,
  device: { id: string; companyId: string; driverId: string },
  secret: string,
  now: Date,
): Promise<TokenPair> {
  return (await issueRefresh(tx, device, secret, now)).pair;
}

async function issueRefresh(
  tx: Tx,
  device: { id: string; companyId: string; driverId: string },
  secret: string,
  now: Date,
): Promise<{ pair: TokenPair; id: string }> {
  const refresh = randomToken(32);
  const row = await tx.refreshToken.create({
    data: {
      deviceId: device.id,
      tokenHash: sha256Hex(refresh),
      expiresAt: new Date(now.getTime() + REFRESH_DAYS * 86_400_000),
    },
    select: { id: true },
  });
  const accessToken = await signDevice(
    { deviceId: device.id, companyId: device.companyId, driverId: device.driverId },
    secret,
  );
  return { pair: { accessToken, refreshToken: refresh, deviceId: device.id }, id: row.id };
}

/** Вход с имейл и парола (инв. 41): ново устройство, вързано за акаунта, и двойка токени. */
export async function openPasswordDevice(
  tx: Tx,
  owner: { companyId: string; driverId: string; userId: string },
  label: string | null,
  deviceSecret: string,
  now: Date,
): Promise<TokenPair> {
  const device = await tx.device.create({ data: { ...owner, label, lastSeenAt: now } });
  await audit(tx, {
    companyId: owner.companyId,
    action: 'device.login',
    entity: 'Device',
    entityId: device.id,
    actorDeviceId: device.id,
    subjectDriverId: owner.driverId,
  });
  return issuePair(tx, device, deviceSecret, now);
}

/**
 * Излизат устройствата, влезли с този акаунт; QR устройствата остават. След смяна на паролата — без текущото
 * (инв. 43); при махнато членство DRIVER — всички в тази фирма (инв. 44).
 */
export async function revokeAccountDevices(
  tx: Tx,
  userId: string,
  scope: { keepDeviceId?: string; companyId?: string },
  now: Date,
  reason: string,
): Promise<void> {
  const others = await tx.device.findMany({
    where: {
      userId,
      revokedAt: null,
      ...(scope.keepDeviceId ? { id: { not: scope.keepDeviceId } } : {}),
      ...(scope.companyId ? { companyId: scope.companyId } : {}),
    },
    select: { id: true },
  });
  for (const d of others) await revokeDevice(tx, d.id, now, reason);
}

export type ActivateResult =
  { ok: true; pair: TokenPair; driverId: string; companyId: string } | { ok: false };

export async function activate(
  db: PrismaClient,
  code: string,
  label: string | null,
  deviceSecret: string,
  now: Date,
): Promise<ActivateResult> {
  const parts = splitToken(code);
  if (!parts || !UUID.test(parts.id)) return { ok: false };
  return db.$transaction(async (tx) => {
    const ac = await tx.activationCode.findUnique({
      where: { id: parts.id },
      include: { driver: { select: { active: true } } },
    });
    if (
      !ac ||
      ac.usedAt ||
      ac.expiresAt <= now ||
      ac.failedAttempts >= MAX_ACTIVATION_ATTEMPTS ||
      !ac.driver.active
    ) {
      return { ok: false };
    }
    if (!sameHash(sha256Hex(parts.secret), ac.secretHash)) {
      await tx.activationCode.update({
        where: { id: ac.id },
        data: { failedAttempts: { increment: 1 } },
      });
      return { ok: false };
    }
    // Атомарно: кодът се използва точно веднъж.
    const used = await tx.activationCode.updateMany({
      where: { id: ac.id, usedAt: null },
      data: { usedAt: now },
    });
    if (used.count !== 1) return { ok: false };
    const device = await tx.device.create({
      data: { companyId: ac.companyId, driverId: ac.driverId, label, lastSeenAt: now },
    });
    await audit(tx, {
      companyId: ac.companyId,
      action: 'device.activate',
      entity: 'Device',
      entityId: device.id,
      actorDeviceId: device.id,
      subjectDriverId: ac.driverId,
    });
    return {
      ok: true,
      pair: await issuePair(tx, device, deviceSecret, now),
      driverId: ac.driverId,
      companyId: ac.companyId,
    };
  });
}

/**
 * Смяна на refresh токена. Повторна употреба значи, че токенът е откраднат: устройството се отписва (H2).
 * Изключение: повтор в REFRESH_RETRY_MS, докато наследникът не е ползван (инв. 36). Транзакцията се изпълнява
 * дори при отказ — отписването трябва да остане.
 */
export async function refresh(
  db: PrismaClient,
  token: string,
  deviceSecret: string,
  now: Date,
): Promise<TokenPair | null> {
  return db.$transaction(async (tx) => {
    const hash = sha256Hex(token);
    const row = await tx.refreshToken.findUnique({
      where: { tokenHash: hash },
      include: { device: { include: { driver: { select: { active: true } } } } },
    });
    if (!row) return null;
    const d = row.device;
    if (row.expiresAt <= now || d.revokedAt || !d.driver.active) return null;
    if (!row.usedAt) {
      const taken = await tx.refreshToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: now },
      });
      if (taken.count === 1) {
        await tx.device.update({ where: { id: d.id }, data: { lastSeenAt: now } });
        const next = await issueRefresh(tx, d, deviceSecret, now);
        await tx.refreshToken.update({ where: { id: row.id }, data: { replacedById: next.id } });
        return next.pair;
      }
    }
    // Токенът вече е сменен (преди или паралелно с тази заявка): повтор или кражба.
    const used = await tx.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hash },
      select: { id: true, usedAt: true, replacedById: true },
    });
    const successor = used.replacedById
      ? await tx.refreshToken.findUnique({ where: { id: used.replacedById } })
      : null;
    const retry =
      used.usedAt !== null &&
      now.getTime() - used.usedAt.getTime() <= REFRESH_RETRY_MS &&
      successor !== null &&
      successor.usedAt === null;
    if (retry) {
      const dropped = await tx.refreshToken.updateMany({
        where: { id: successor.id, usedAt: null },
        data: { usedAt: now },
      });
      if (dropped.count === 1) {
        const next = await issueRefresh(tx, d, deviceSecret, now);
        await tx.refreshToken.update({ where: { id: used.id }, data: { replacedById: next.id } });
        await audit(tx, {
          companyId: d.companyId,
          action: 'device.token_retry',
          entity: 'Device',
          entityId: d.id,
          subjectDriverId: d.driverId,
        });
        return next.pair;
      }
    }
    await revokeDevice(tx, d.id, now, 'TOKEN_REUSE');
    await audit(tx, {
      companyId: d.companyId,
      action: 'device.token_reuse',
      entity: 'Device',
      entityId: d.id,
      subjectDriverId: d.driverId,
    });
    return null;
  });
}
