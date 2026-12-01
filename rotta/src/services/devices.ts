import type { PrismaClient } from '@prisma/client';
import { randomToken, sameHash, sha256Hex, splitToken } from '../auth/crypto.js';
import { signDevice } from '../auth/tokens.js';
import type { Tx } from '../http/deps.js';
import { audit } from './audit.js';

/** Устройство на шофьора: активиране с код и сменящ се refresh токен (SPEC инв. 8–9). */

export const MAX_ACTIVATION_ATTEMPTS = 5;
export const REFRESH_DAYS = 30;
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
  const refresh = randomToken(32);
  await tx.refreshToken.create({
    data: {
      deviceId: device.id,
      tokenHash: sha256Hex(refresh),
      expiresAt: new Date(now.getTime() + REFRESH_DAYS * 86_400_000),
    },
  });
  const accessToken = await signDevice(
    { deviceId: device.id, companyId: device.companyId, driverId: device.driverId },
    secret,
  );
  return { accessToken, refreshToken: refresh, deviceId: device.id };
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
 * Транзакцията се изпълнява дори при отказ — отписването трябва да остане.
 */
export async function refresh(
  db: PrismaClient,
  token: string,
  deviceSecret: string,
  now: Date,
): Promise<TokenPair | null> {
  const outcome = await db.$transaction(async (tx) => {
    const row = await tx.refreshToken.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: { device: { include: { driver: { select: { active: true } } } } },
    });
    if (!row) return null;
    const d = row.device;
    if (row.usedAt) {
      await revokeDevice(tx, d.id, now, 'TOKEN_REUSE');
      await audit(tx, {
        companyId: d.companyId,
        action: 'device.token_reuse',
        entity: 'Device',
        entityId: d.id,
        subjectDriverId: d.driverId,
      });
      return null;
    }
    if (row.expiresAt <= now || d.revokedAt || !d.driver.active) return null;
    const taken = await tx.refreshToken.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: now },
    });
    if (taken.count !== 1) {
      await revokeDevice(tx, d.id, now, 'TOKEN_REUSE');
      return null;
    }
    await tx.device.update({ where: { id: d.id }, data: { lastSeenAt: now } });
    return issuePair(tx, d, deviceSecret, now);
  });
  return outcome;
}
