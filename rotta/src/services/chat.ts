import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { Tx } from '../http/deps.js';
import { audit } from './audit.js';
import { syncDriver } from './driver-events.js';

/**
 * Чатът офис ↔ шофьор (SPEC инв. 51–53). Текстът се пази 90 дни и никога не влиза в логовете и одита — одитът
 * пише само кой, на кого и кога.
 */

export const CHAT_DAYS = 90;
export const MessageText = z.string().trim().min(1).max(2000);

export const messageSelect = {
  id: true,
  body: true,
  fromDriver: true,
  createdAt: true,
  readByDriverAt: true,
  readByOfficeAt: true,
} as const;

const purgeAt = (now: Date): Date => new Date(now.getTime() + CHAT_DAYS * 86_400_000);

/**
 * От офиса към шофьора: съобщение, одит и сигнал за push в една транзакция; шофьорът влиза в `drivers` за
 * сигнала на живо след нея (инв. 79).
 */
export async function postFromOffice(
  tx: Tx,
  input: { companyId: string; driverId: string; userId: string; body: string },
  now: Date,
  drivers: Set<string>,
): Promise<{ id: string }> {
  const m = await tx.message.create({
    data: {
      companyId: input.companyId,
      driverId: input.driverId,
      fromDriver: false,
      authorUserId: input.userId,
      body: input.body,
      createdAt: now,
      purgeAt: purgeAt(now),
    },
    select: { id: true },
  });
  await audit(tx, {
    companyId: input.companyId,
    action: 'chat.send',
    entity: 'Message',
    entityId: m.id,
    actorUserId: input.userId,
    subjectDriverId: input.driverId,
  });
  // Съобщението от офиса телефонът го известява: спешен сигнал (инв. 87).
  await syncDriver(tx, input.driverId, drivers, true);
  return m;
}

/** От телефона (операция CHAT_SEND в /sync — идемпотентността е на синхронизацията). */
export async function postFromDriver(
  tx: Tx,
  input: { companyId: string; driverId: string; deviceId: string; body: string },
  now: Date,
): Promise<string> {
  const m = await tx.message.create({
    data: {
      companyId: input.companyId,
      driverId: input.driverId,
      fromDriver: true,
      authorDeviceId: input.deviceId,
      body: input.body,
      createdAt: now,
      purgeAt: purgeAt(now),
    },
    select: { id: true },
  });
  await audit(tx, {
    companyId: input.companyId,
    action: 'chat.send',
    entity: 'Message',
    entityId: m.id,
    actorDeviceId: input.deviceId,
    subjectDriverId: input.driverId,
  });
  return m.id;
}

/** Списъкът за офиса: шофьорите с последното съобщение и непрочетените от тях. */
export async function chatList(db: PrismaClient, companyId: string) {
  const [drivers, last, unread] = await Promise.all([
    db.driver.findMany({
      where: { companyId },
      select: { id: true, firstName: true, lastName: true, active: true },
    }),
    db.message.groupBy({ by: ['driverId'], where: { companyId }, _max: { createdAt: true } }),
    db.message.groupBy({
      by: ['driverId'],
      where: { companyId, fromDriver: true, readByOfficeAt: null },
      _count: { _all: true },
    }),
  ]);
  const lastAt = new Map(last.map((l) => [l.driverId, l._max.createdAt]));
  const unreadBy = new Map(unread.map((u) => [u.driverId, u._count._all]));
  return drivers
    .filter((d) => d.active || lastAt.has(d.id))
    .map((d) => ({
      driverId: d.id,
      name: `${d.firstName} ${d.lastName}`,
      active: d.active,
      lastAt: lastAt.get(d.id) ?? null,
      unread: unreadBy.get(d.id) ?? 0,
    }))
    .sort(
      (a, b) =>
        (b.lastAt?.getTime() ?? 0) - (a.lastAt?.getTime() ?? 0) || a.name.localeCompare(b.name),
    );
}
