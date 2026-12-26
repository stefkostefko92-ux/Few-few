import type { AppConfig } from '../config.js';
import type { TarFile } from '../export/tar.js';
import { readTachoFile } from '../tacho/store.js';
import { loadImage } from './attachments.js';

/** Файловете в архива на износа по Data Act (SPEC инв. 27): снимките, издадените фактури, тахографът. */
export async function exportFiles(
  config: AppConfig,
  rows: {
    attachments: Parameters<typeof loadImage>[1][];
    invoices: { xml: string | null; fileName: string | null }[];
    tachoFiles: Parameters<typeof readTachoFile>[1][];
  },
): Promise<TarFile[]> {
  const files: TarFile[] = [];
  for (const a of rows.attachments) {
    files.push({ name: `files/${a.id}.webp`, data: await loadImage(config, a) });
  }
  // Издадените фактури и като файлове за SdI/съхранението (SPEC инв. 71).
  for (const inv of rows.invoices) {
    if (inv.xml && inv.fileName) {
      files.push({ name: `fatture/${inv.fileName}`, data: Buffer.from(inv.xml, 'utf8') });
    }
  }
  // Оригиналните файлове от тахографа — дешифрирани, байт по байт (SPEC инв. 69).
  for (const f of rows.tachoFiles) {
    files.push({ name: `tacho/${f.id}.ddd`, data: await readTachoFile(config, f) });
  }
  return files;
}
