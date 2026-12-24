import type { Prisma, PrismaClient } from '@prisma/client';
import type { Tx } from '../http/deps.js';

export interface AuditEntry {
  companyId: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  actorUserId?: string | null;
  actorDeviceId?: string | null;
  subjectDriverId?: string | null;
  /** Без лични данни и без тайни: id-та, кодове, полетата преди и след. */
  meta?: Prisma.InputJsonValue;
}

/** Одит — само за добавяне (тригер в базата). Пише се в същата транзакция като промяната. */
export async function audit(db: PrismaClient | Tx, e: AuditEntry): Promise<void> {
  await db.auditLog.create({
    data: {
      companyId: e.companyId,
      action: e.action,
      entity: e.entity,
      entityId: e.entityId ?? null,
      actorUserId: e.actorUserId ?? null,
      actorDeviceId: e.actorDeviceId ?? null,
      subjectDriverId: e.subjectDriverId ?? null,
      ...(e.meta === undefined ? {} : { meta: e.meta }),
    },
  });
}

/** Няколко реда наведнъж (напр. четене на решетката — по ред за всеки шофьор, инв. 91). */
export async function auditMany(
  db: PrismaClient | Tx,
  entries: readonly AuditEntry[],
): Promise<void> {
  if (!entries.length) return;
  await db.auditLog.createMany({
    data: entries.map((e) => ({
      companyId: e.companyId,
      action: e.action,
      entity: e.entity,
      entityId: e.entityId ?? null,
      actorUserId: e.actorUserId ?? null,
      actorDeviceId: e.actorDeviceId ?? null,
      subjectDriverId: e.subjectDriverId ?? null,
      ...(e.meta === undefined ? {} : { meta: e.meta }),
    })),
  });
}

/** Само променените полета: { before, after } за одита. */
export function diff<T extends Record<string, unknown>>(
  before: T,
  patch: Partial<T>,
): { before: Prisma.InputJsonObject; after: Prisma.InputJsonObject } | null {
  const b: Record<string, Prisma.InputJsonValue | null> = {};
  const a: Record<string, Prisma.InputJsonValue | null> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    const old = before[k];
    const norm = (x: unknown): Prisma.InputJsonValue | null =>
      x instanceof Date ? x.toISOString() : ((x ?? null) as Prisma.InputJsonValue | null);
    if (JSON.stringify(norm(old)) === JSON.stringify(norm(v))) continue;
    b[k] = norm(old);
    a[k] = norm(v);
  }
  return Object.keys(a).length ? { before: b, after: a } : null;
}
