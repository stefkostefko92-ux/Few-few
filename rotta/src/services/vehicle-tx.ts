import type { PrismaClient } from '@prisma/client';
import { romeDate } from '../domain/deadlines.js';
import {
  normPlate,
  txPurgeAt,
  type TxContext,
  type TxKind,
  type TxMapping,
} from '../domain/vehicle-tx.js';
import { dbDate } from '../domain/worktime/time.js';
import { conflict, HttpError, notFound } from '../http/errors.js';
import { audit } from './audit.js';
import { holdModule } from './modules.js';

/**
 * Вносът от картите за гориво и пътните такси (SPEC инв. 103): проверка без запис, записът под съгласието на
 * модула и без повторения (отпечатък, уникален във фирмата), отмяната на цял внос.
 */

const MAX_ERRORS = 200;
/** До 5000 реда в един запис: над подразбиращите се 5 s на Prisma, със заключването на модула отгоре. */
const IMPORT_TX = { timeout: 60_000, maxWait: 10_000 };

export async function txContext(
  db: Pick<PrismaClient, 'vehicle'>,
  companyId: string,
  now: Date,
): Promise<TxContext> {
  const vehicles = await db.vehicle.findMany({
    where: { companyId },
    select: { id: true, plate: true },
  });
  return {
    vehicles: new Map(vehicles.map((v) => [normPlate(v.plate), v])),
    today: romeDate(now),
  };
}

async function knownFingerprints(
  db: Pick<PrismaClient, 'vehicleTx'>,
  companyId: string,
  mapping: TxMapping,
): Promise<Set<string>> {
  if (!mapping.records.length) return new Set();
  const rows = await db.vehicleTx.findMany({
    where: { companyId, fingerprint: { in: mapping.records.map((r) => r.fingerprint) } },
    select: { fingerprint: true },
  });
  return new Set(rows.map((r) => r.fingerprint));
}

/** Сухият пуск: колоните, колко реда ще влязат, колко вече ги има и грешките (до 200). */
export async function checkTxImport(db: PrismaClient, companyId: string, mapping: TxMapping) {
  const known = await knownFingerprints(db, companyId, mapping);
  const fresh = mapping.records.filter((r) => !known.has(r.fingerprint));
  return {
    columns: mapping.columns,
    records: fresh.length,
    duplicates: mapping.records.length - fresh.length,
    netCents: fresh.reduce((n, r) => n + r.netCents, 0),
    ml: fresh.reduce((n, r) => n + (r.ml ?? 0), 0),
    errors: mapping.errors.slice(0, MAX_ERRORS),
  };
}

/** Вносовете, най-новите първи (до 200), със сумата без ДДС на останалите им транзакции. */
export async function listTxImports(db: PrismaClient, companyId: string) {
  const rows = await db.vehicleTxImport.findMany({
    where: { companyId },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: { id: true, kind: true, rows: true, duplicates: true, createdAt: true },
  });
  const sums = await db.vehicleTx.groupBy({
    by: ['importId'],
    where: { companyId, importId: { in: rows.map((r) => r.id) } },
    _sum: { netCents: true },
  });
  const net = new Map(sums.map((s) => [s.importId, s._sum.netCents ?? 0]));
  return rows.map((r) => ({ ...r, netCents: net.get(r.id) ?? 0 }));
}

export async function runTxImport(
  db: PrismaClient,
  companyId: string,
  kind: TxKind,
  mapping: TxMapping,
  userId: string,
) {
  if (mapping.errors.length) {
    throw new HttpError(422, 'IMPORT_ERRORS', { errors: mapping.errors.slice(0, MAX_ERRORS) });
  }
  return db.$transaction(async (tx) => {
    await holdModule(tx, companyId, 'FUEL_TOLL');
    const known = await knownFingerprints(tx, companyId, mapping);
    const fresh = mapping.records.filter((r) => !known.has(r.fingerprint));
    if (!fresh.length) throw conflict('NOTHING_NEW');
    const imp = await tx.vehicleTxImport.create({
      data: {
        companyId,
        kind,
        rows: fresh.length,
        duplicates: mapping.records.length - fresh.length,
        createdById: userId,
      },
    });
    // Паралелен внос на същия файл: уникалният ключ прескача вече записаните, броят се сверява отдолу.
    const made = await tx.vehicleTx.createMany({
      skipDuplicates: true,
      data: fresh.map(({ line: _line, day, ...r }) => ({
        ...r,
        companyId,
        importId: imp.id,
        day: dbDate(day),
        purgeAt: txPurgeAt(day),
      })),
    });
    if (made.count === 0) throw conflict('NOTHING_NEW');
    const duplicates = mapping.records.length - made.count;
    if (made.count !== fresh.length) {
      await tx.vehicleTxImport.update({
        where: { id: imp.id },
        data: { rows: made.count, duplicates },
      });
    }
    await audit(tx, {
      companyId,
      action: 'vehicle_tx.import',
      entity: 'VehicleTxImport',
      entityId: imp.id,
      actorUserId: userId,
      meta: { kind, rows: made.count, duplicates },
    });
    return { id: imp.id, imported: made.count, duplicates };
  }, IMPORT_TX);
}

/** Отмяната: и при изключен модул — изтриването не иска ново приемане на договора (чл. 17 и 28(3)(g) GDPR). */
export async function deleteTxImport(
  db: PrismaClient,
  companyId: string,
  id: string,
  userId: string,
): Promise<void> {
  await db.$transaction(async (tx) => {
    const imp = await tx.vehicleTxImport.findFirst({ where: { id, companyId } });
    if (!imp) throw notFound();
    await tx.vehicleTxImport.delete({ where: { id } });
    await audit(tx, {
      companyId,
      action: 'vehicle_tx.import.delete',
      entity: 'VehicleTxImport',
      entityId: id,
      actorUserId: userId,
      meta: { kind: imp.kind, rows: imp.rows },
    });
  });
}
