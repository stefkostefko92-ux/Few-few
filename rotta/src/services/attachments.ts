import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AttachmentKind, PrismaClient } from '@prisma/client';
import { decryptFile, encryptFile, sha256Hex } from '../auth/crypto.js';
import { normalizeImage } from '../media/image.js';
import type { AppConfig } from '../config.js';

/**
 * Файловете на диска: <MEDIA_DIR>/<companyId>/<id>.bin, шифровани с ключ по фирма и AAD = id (SPEC инв. 24).
 * Пътят се строи само от сървърни id-та — никога от входа.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function filePath(mediaDir: string, companyId: string, id: string): string {
  if (!UUID.test(companyId) || !UUID.test(id)) throw new Error('невалидно id');
  return join(mediaDir, companyId, `${id}.bin`);
}

export interface StoreInput {
  companyId: string;
  stopId: string | null;
  kind: AttachmentKind;
  raw: Buffer;
  createdByDeviceId?: string | null;
  createdByUserId?: string | null;
  /** Снимка към запис за сервиз (SPEC инв. 94) — тогава `stopId` е null. */
  maintenanceId?: string | null;
  /** Идентификаторът от телефона (инв. 23): уникален по устройство. */
  clientId?: string | null;
}

export async function storeImage(
  db: Pick<PrismaClient, 'attachment'>,
  config: AppConfig,
  input: StoreInput,
): Promise<{ id: string }> {
  const img = await normalizeImage(input.raw, {
    maxBytes: config.maxImageBytes,
    maxPixels: config.maxImagePixels,
  });
  const id = randomUUID();
  const path = filePath(config.mediaDir, input.companyId, id);
  await mkdir(join(config.mediaDir, input.companyId), { recursive: true, mode: 0o700 });
  const tmp = `${path}.tmp`;
  await writeFile(tmp, encryptFile(img.data, config.mediaKey, input.companyId, id), {
    mode: 0o600,
  });
  await rename(tmp, path);
  try {
    await db.attachment.create({
      data: {
        id,
        companyId: input.companyId,
        stopId: input.stopId,
        maintenanceId: input.maintenanceId ?? null,
        kind: input.kind,
        mime: img.mime,
        sizeBytes: img.data.length,
        sha256: sha256Hex(img.data),
        createdByDeviceId: input.createdByDeviceId ?? null,
        createdByUserId: input.createdByUserId ?? null,
        clientId: input.clientId ?? null,
      },
    });
  } catch (e) {
    // Без ред в базата файлът е сирак — трие се веднага (GDPR: нищо, което никой не може да намери и изтрие).
    await rm(path, { force: true });
    throw e;
  }
  return { id };
}

/** Трие файловете на диска след изтриването на редовете им. Липсващ файл не е грешка. */
export async function removeFiles(
  config: AppConfig,
  companyId: string,
  ids: string[],
): Promise<void> {
  for (const id of ids) await rm(filePath(config.mediaDir, companyId, id), { force: true });
}

/** Чете и дешифрира. Подменен или повреден файл хвърля — GCM не прощава. */
export async function loadImage(
  config: AppConfig,
  att: { id: string; companyId: string; sha256: string },
): Promise<Buffer> {
  const box = await readFile(filePath(config.mediaDir, att.companyId, att.id));
  const plain = decryptFile(box, config.mediaKey, att.companyId, att.id);
  if (sha256Hex(plain) !== att.sha256) throw new Error('несъответствие на хеша');
  return plain;
}
