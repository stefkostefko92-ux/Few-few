import type { MaintenanceRecord, Prisma, PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config.js';
import { MAX_PHOTOS } from '../domain/maintenance.js';
import { HttpError, conflict, notFound } from '../http/errors.js';
import { audit } from './audit.js';
import { removeFiles, storeImage } from './attachments.js';

/**
 * Записите за сервиз (SPEC инв. 94): изгледът за офиса, снимките под заключване на записа (до 5) и триенето,
 * което маха и файловете от диска. Обхватът е винаги фирмата от сесията.
 */

export const maintenanceInclude = {
  vehicle: { select: { id: true, plate: true } },
  trailer: { select: { id: true, plate: true } },
  photos: { select: { id: true }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.MaintenanceRecordInclude;

type Row = Prisma.MaintenanceRecordGetPayload<{ include: typeof maintenanceInclude }>;

export function maintenanceView(r: Row) {
  const subject = r.vehicle
    ? { type: 'VEHICLE' as const, id: r.vehicle.id, plate: r.vehicle.plate }
    : { type: 'TRAILER' as const, id: r.trailer!.id, plate: r.trailer!.plate };
  return {
    id: r.id,
    kind: r.kind,
    performedOn: r.performedOn.toISOString().slice(0, 10),
    description: r.description,
    workshop: r.workshop,
    costCents: r.costCents,
    odometerKm: r.odometerKm,
    reportId: r.reportId,
    subject,
    photos: r.photos.map((p) => p.id),
    createdAt: r.createdAt.toISOString(),
  };
}

export async function ownedRecord(
  db: PrismaClient,
  companyId: string,
  id: string,
): Promise<MaintenanceRecord> {
  const r = await db.maintenanceRecord.findFirst({ where: { id, companyId } });
  if (!r) throw notFound();
  return r;
}

/** Сигналът, от който е записът: от фирмата (иначе 404), само проверката преди тръгване (иначе 400). */
export async function assertLinkableReport(
  db: PrismaClient,
  companyId: string,
  reportId: string,
): Promise<void> {
  const report = await db.report.findFirst({
    where: { id: reportId, companyId },
    select: { kind: true, maintenance: { select: { id: true } } },
  });
  if (!report) throw notFound();
  if (report.kind !== 'CHECKLIST') throw new HttpError(400, 'REPORT_KIND');
  if (report.maintenance) throw conflict('REPORT_LINKED');
}

/** Заключва реда на записа на фирмата до края на транзакцията; чужд или изтрит → 404. */
async function lockRecord(
  tx: Prisma.TransactionClient,
  companyId: string,
  id: string,
): Promise<void> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "MaintenanceRecord"
    WHERE "id" = ${id}::uuid AND "companyId" = ${companyId}::uuid
    FOR UPDATE`;
  if (!locked.length) throw notFound();
}

/**
 * Снимка към записа. Редът на записа се заключва, докато се брои и пише, затова две едновременни качвания не
 * минават тавана. Файлът без ред в базата се трие: при грешка на реда — в storeImage, при грешка по-късно в
 * транзакцията (одит, commit, таймаут) — тук, защото редът се връща назад, а файлът вече е на диска.
 */
export async function addMaintenancePhoto(
  db: PrismaClient,
  config: AppConfig,
  input: { companyId: string; recordId: string; userId: string; raw: Buffer },
): Promise<{ id: string }> {
  let written: string | null = null;
  try {
    return await db.$transaction(
      async (tx) => {
        await lockRecord(tx, input.companyId, input.recordId);
        const count = await tx.attachment.count({ where: { maintenanceId: input.recordId } });
        if (count >= MAX_PHOTOS) throw conflict('TOO_MANY_PHOTOS');
        const stored = await storeImage(tx, config, {
          companyId: input.companyId,
          stopId: null,
          maintenanceId: input.recordId,
          kind: 'PHOTO',
          raw: input.raw,
          createdByUserId: input.userId,
        });
        written = stored.id;
        await audit(tx, {
          companyId: input.companyId,
          action: 'maintenance.photo.add',
          entity: 'MaintenanceRecord',
          entityId: input.recordId,
          actorUserId: input.userId,
          meta: { photoId: stored.id },
        });
        return stored;
      },
      // Прекодирането на голяма снимка може да мине стандартните 5 s.
      { timeout: 30_000 },
    );
  } catch (e) {
    if (written) await removeFiles(config, input.companyId, [written]);
    throw e;
  }
}

export async function deleteMaintenancePhoto(
  db: PrismaClient,
  config: AppConfig,
  input: { companyId: string; recordId: string; photoId: string; userId: string },
): Promise<void> {
  await db.$transaction(async (tx) => {
    const photo = await tx.attachment.findFirst({
      where: { id: input.photoId, companyId: input.companyId, maintenanceId: input.recordId },
      select: { id: true },
    });
    if (!photo) throw notFound();
    await tx.attachment.delete({ where: { id: photo.id } });
    await audit(tx, {
      companyId: input.companyId,
      action: 'maintenance.photo.delete',
      entity: 'MaintenanceRecord',
      entityId: input.recordId,
      actorUserId: input.userId,
      meta: { photoId: photo.id },
    });
  });
  await removeFiles(config, input.companyId, [input.photoId]);
}

/**
 * Записът със снимките (каскада в базата), после файловете им от диска. Редът се заключва преди да се прочетат
 * снимките: качване, което тече в момента, приключва първо и снимката му влиза в списъка за триене от диска.
 */
export async function deleteMaintenanceRecord(
  db: PrismaClient,
  config: AppConfig,
  input: { companyId: string; recordId: string; userId: string },
): Promise<void> {
  const photoIds = await db.$transaction(async (tx) => {
    await lockRecord(tx, input.companyId, input.recordId);
    const r = await tx.maintenanceRecord.findFirstOrThrow({
      where: { id: input.recordId, companyId: input.companyId },
      select: { kind: true, photos: { select: { id: true } } },
    });
    await tx.maintenanceRecord.deleteMany({
      where: { id: input.recordId, companyId: input.companyId },
    });
    await audit(tx, {
      companyId: input.companyId,
      action: 'maintenance.delete',
      entity: 'MaintenanceRecord',
      entityId: input.recordId,
      actorUserId: input.userId,
      meta: { kind: r.kind, photos: r.photos.length },
    });
    return r.photos.map((p) => p.id);
  });
  await removeFiles(config, input.companyId, photoIds);
}
