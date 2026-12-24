import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config.js';
import { writeExportArchive } from './export-store.js';
import { readExportSnapshot } from './export-snapshot.js';
import { audit } from './audit.js';

/**
 * Пълен износ на фирмата по Data Act (SPEC инв. 27): машинночетим JSON + файловете, без тайни и хешове.
 * Архивът на диска също е шифрован; дешифрира се само при свалянето.
 */

const json = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (typeof x === 'bigint' ? x.toString() : x), 2);

export async function buildExport(
  db: PrismaClient,
  config: AppConfig,
  exportId: string,
): Promise<void> {
  const job = await db.exportJob.findUniqueOrThrow({ where: { id: exportId } });
  const companyId = job.companyId;
  await db.exportJob.update({ where: { id: exportId }, data: { status: 'RUNNING' } });
  try {
    const snapshot = await readExportSnapshot(db, config, companyId);
    const { attachments, invoices, tachoFiles, drivers, positions } = snapshot;
    const data = {
      format: 'rotta-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      ...snapshot,
    };
    await writeExportArchive(db, config, { companyId, exportId }, json(data), {
      attachments,
      invoices,
      tachoFiles,
    });

    await db.$transaction(async (tx) => {
      await tx.exportJob.update({
        where: { id: exportId },
        data: {
          status: 'READY',
          finishedAt: new Date(),
          fileName: `rotta-export-${new Date().toISOString().slice(0, 10)}.tar.gz`,
        },
      });
      // Износът чете позициите на всеки шофьор — одит за всеки (инв. 19, H5).
      for (const d of drivers) {
        await audit(tx, {
          companyId,
          action: 'positions.export',
          entity: 'ExportJob',
          entityId: exportId,
          actorUserId: job.requestedById,
          subjectDriverId: d.id,
          meta: { positions: positions.filter((p) => p.driverId === d.id).length },
        });
      }
    });
  } catch (e) {
    await db.exportJob.update({
      where: { id: exportId },
      data: {
        status: 'FAILED',
        error: e instanceof Error ? e.name : 'Error',
        finishedAt: new Date(),
      },
    });
    throw e;
  }
}
