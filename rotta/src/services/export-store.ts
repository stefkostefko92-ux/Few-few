import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config.js';
import { decryptFile, encryptFile } from '../auth/crypto.js';
import { buildTarGz, type TarFile } from '../export/tar.js';
import { exportFiles } from './export-files.js';

/** Къде стои шифрованият архив на износа (SPEC инв. 27) и как се чете и трие. */

const UUID = /^[0-9a-f-]{36}$/i;
export function exportPath(mediaDir: string, companyId: string, exportId: string): string {
  if (!UUID.test(companyId) || !UUID.test(exportId)) throw new Error('невалидно id');
  return join(mediaDir, 'exports', companyId, `${exportId}.bin`);
}

export async function readExport(
  config: AppConfig,
  companyId: string,
  exportId: string,
): Promise<Buffer> {
  const box = await readFile(exportPath(config.mediaDir, companyId, exportId));
  return decryptFile(box, config.mediaKey, companyId, exportId);
}

export async function deleteExport(
  config: AppConfig,
  companyId: string,
  exportId: string,
): Promise<void> {
  await rm(exportPath(config.mediaDir, companyId, exportId), { force: true });
}

/** Записва архива шифрован на диска: data.json, марката на фирмата и файловете (SPEC инв. 27). */
export async function writeExportArchive(
  db: PrismaClient,
  config: AppConfig,
  ids: { companyId: string; exportId: string },
  dataJson: string,
  sources: Parameters<typeof exportFiles>[1],
): Promise<void> {
  const { companyId, exportId } = ids;
  const files: TarFile[] = [{ name: 'data.json', data: Buffer.from(dataJson, 'utf8') }];
  const logo = await db.companyLogo.findUnique({ where: { companyId } });
  if (logo) files.push({ name: 'brand/logo.webp', data: Buffer.from(logo.data) });
  files.push(...(await exportFiles(config, sources)));
  const path = exportPath(config.mediaDir, companyId, exportId);
  await mkdir(join(config.mediaDir, 'exports', companyId), { recursive: true, mode: 0o700 });
  await writeFile(
    `${path}.tmp`,
    encryptFile(buildTarGz(files), config.mediaKey, companyId, exportId),
    { mode: 0o600 },
  );
  await rename(`${path}.tmp`, path);
}
