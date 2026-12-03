import { Prisma, type PrismaClient } from '@prisma/client';
import { driverCap } from '../billing/cap.js';
import type { ImportError } from '../domain/csv-import.js';
import { CustomerBody, DriverBody, VehicleBody } from '../domain/registry-schemas.js';
import {
  createMatcher,
  previewValues,
  type RegistryKind,
  type RegistryMapping,
  type RegistryRecord,
} from '../domain/registry-import.js';
import type { Tx } from '../http/deps.js';
import { conflict, HttpError } from '../http/errors.js';
import { audit } from './audit.js';

/**
 * Записът на пренесените регистри (SPEC инв. 82): кое вече го има, лимитът на шофьорите и всичко в една
 * транзакция след заключване на реда на фирмата — два паралелни вноса не правят дубликати.
 */
const PREVIEW = 20;
const MAX_ERRORS = 200;

/** Вече записаното на фирмата — само полетата, които правят два записа един и същ. */
async function existingOf(
  db: PrismaClient | Tx,
  companyId: string,
  kind: RegistryKind,
): Promise<Readonly<Record<string, unknown>>[]> {
  const where = { companyId };
  switch (kind) {
    case 'drivers':
      return db.driver.findMany({ where, select: { firstName: true, lastName: true } });
    case 'vehicles':
      return db.vehicle.findMany({ where, select: { plate: true } });
    case 'trailers':
      return db.trailer.findMany({ where, select: { plate: true } });
    case 'customers':
      return db.customer.findMany({
        where,
        select: { name: true, vatNumber: true, taxCode: true },
      });
  }
}

interface Split<K extends RegistryKind> {
  fresh: RegistryRecord<K>[];
  existing: Set<number>;
}

async function split<K extends RegistryKind>(
  db: PrismaClient | Tx,
  companyId: string,
  kind: K,
  records: RegistryRecord<K>[],
): Promise<Split<K>> {
  const matcher = createMatcher(kind, await existingOf(db, companyId, kind));
  const fresh: RegistryRecord<K>[] = [];
  const existing = new Set<number>();
  for (const r of records) {
    if (matcher.has(r)) existing.add(r.line);
    else fresh.push(r);
  }
  return { fresh, existing };
}

interface DriverRoom {
  limit: number;
  active: number;
}

/** Мястото до лимита на плана (инв. 65–66); null — без лимит. */
async function driverRoom(
  db: PrismaClient | Tx,
  companyId: string,
  now: Date,
): Promise<DriverRoom | null> {
  const limit = await driverCap(db, companyId, now);
  if (limit === null) return null;
  return { limit, active: await db.driver.count({ where: { companyId, active: true } }) };
}

export interface RegistryDryRun {
  dryRun: true;
  columns: { header: string; field: string | null }[];
  create: number;
  existing: number;
  errors: ImportError[];
  preview: { line: number; values: Record<string, string | null>; existing: boolean }[];
}

export async function checkRegistryImport<K extends RegistryKind>(
  db: PrismaClient,
  companyId: string,
  kind: K,
  mapping: RegistryMapping<K>,
  now: Date,
): Promise<RegistryDryRun> {
  const { fresh, existing } = await split(db, companyId, kind, mapping.records);
  const errors = [...mapping.errors];
  if (kind === 'drivers' && fresh.length) {
    const room = await driverRoom(db, companyId, now);
    if (room && room.active + fresh.length > room.limit) {
      errors.unshift({ line: 0, field: '', code: 'DRIVER_LIMIT' });
    }
  }
  return {
    dryRun: true,
    columns: mapping.columns,
    create: fresh.length,
    existing: existing.size,
    errors: errors.slice(0, MAX_ERRORS),
    preview: mapping.records.slice(0, PREVIEW).map((r) => ({
      line: r.line,
      values: previewValues(kind, r.data),
      existing: existing.has(r.line),
    })),
  };
}

export interface RegistryImportResult {
  created: number;
  existing: number;
}

export async function runRegistryImport<K extends RegistryKind>(
  db: PrismaClient,
  companyId: string,
  kind: K,
  mapping: RegistryMapping<K>,
  actorUserId: string,
  now: Date,
): Promise<RegistryImportResult> {
  if (mapping.errors.length) {
    throw new HttpError(422, 'IMPORT_ERRORS', { errors: mapping.errors.slice(0, MAX_ERRORS) });
  }
  // Ръчното създаване не чака заключването на вноса: същият номер, записан междувременно, прекъсва целия внос.
  return db
    .$transaction(
      async (tx) => {
        // Редът на фирмата се заключва: проверката „вече има“ и лимитът виждат записаното от паралелен внос.
        await tx.$executeRaw`SELECT 1 FROM "Company" WHERE "id" = ${companyId}::uuid FOR UPDATE`;
        const { fresh, existing } = await split(tx, companyId, kind, mapping.records);
        const created = await insert(tx, companyId, kind, fresh, now);
        await audit(tx, {
          companyId,
          action: `import.${kind}`,
          entity: ENTITY[kind],
          actorUserId,
          meta: { created, existing: existing.size },
        });
        return { created, existing: existing.size };
      },
      { timeout: 60_000 },
    )
    .catch((e: unknown) => {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw conflict('CONFLICT');
      }
      throw e;
    });
}

const ENTITY: { [K in RegistryKind]: string } = {
  drivers: 'Driver',
  vehicles: 'Vehicle',
  trailers: 'Trailer',
  customers: 'Customer',
};

async function insert<K extends RegistryKind>(
  tx: Tx,
  companyId: string,
  kind: K,
  fresh: RegistryRecord<K>[],
  now: Date,
): Promise<number> {
  if (!fresh.length) return 0;
  // Записите вече са минали схемата; повторното минаване е идемпотентно и дава типа по вида без преобразуване.
  const data = fresh.map((r) => r.data);
  const own = <T extends object>(rows: T[]) => rows.map((r) => ({ ...r, companyId }));
  switch (kind) {
    case 'drivers': {
      const room = await driverRoom(tx, companyId, now);
      if (room && room.active + fresh.length > room.limit) {
        throw new HttpError(409, 'DRIVER_LIMIT', { ...room, adding: fresh.length });
      }
      return (await tx.driver.createMany({ data: own(DriverBody.array().parse(data)) })).count;
    }
    case 'vehicles':
      return (await tx.vehicle.createMany({ data: own(VehicleBody.array().parse(data)) })).count;
    case 'trailers':
      return (await tx.trailer.createMany({ data: own(VehicleBody.array().parse(data)) })).count;
    case 'customers':
      return (await tx.customer.createMany({ data: own(CustomerBody.array().parse(data)) })).count;
  }
  return 0;
}
