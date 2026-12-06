import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { AppConfig } from '../config.js';
import { decryptFile } from '../auth/crypto.js';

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
