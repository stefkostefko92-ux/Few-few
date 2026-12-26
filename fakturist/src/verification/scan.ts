import sharp from 'sharp';
import type { PdfSignatureReport } from './pdf-signature.js';
import type { VerificationFileType } from './files.js';
import { runPdfScan } from './pdf-runner.js';

/**
 * Файлът от клиента, преди да влезе в базата (SPEC 103–104; Разбивача, Б6 и Н7):
 * - PDF с активно съдържание (JavaScript, стартиране на програма, вградени файлове, мултимедия, XFA,
 *   изпращане на форма, отваряне на друг файл) — отказ: декларация и пълномощно нямат такова, а файлът стига
 *   до мастъра. Търси се и в обектните потоци; PDF, който не може да се провери изцяло (шифрован, непознат
 *   филтър, повреден или над тавана обектен поток), — отказ „нечетим“ (pdf-objects.ts), никога пропуск;
 * - JPEG/PNG — прекодирани със sharp: без EXIF (местоположение) и без полиглоти;
 * - сигналите: подписите (pdf-signature.ts) и дали кодът на проверката е в подписаната част.
 * PDF-ът се чете в отделна нишка с таван на времето (pdf-runner.ts). Никаква мрежа и никакво рендиране.
 */
export type ScanResult =
  | { ok: false; reason: 'activeContent' | 'unreadablePdf' | 'unreadableImage' }
  | {
      ok: true;
      /** Каквото се пази (за PDF — оригиналът, иначе прекодираното). */
      content: Buffer;
      signatures: PdfSignatureReport | null;
      /** Кодът на проверката в подписаната част (PDF с подпис) / в документа (PDF без подпис); null — снимка. */
      codeFound: boolean | null;
    };

export async function scanVerificationFile(
  file: Buffer,
  type: VerificationFileType,
  code: string | null,
): Promise<ScanResult> {
  if (type === 'application/pdf') {
    const scan = await runPdfScan(file, code);
    if (!scan.ok) return scan;
    return { ...scan, content: file };
  }
  try {
    const image = sharp(file, { limitInputPixels: 50_000_000 }).rotate();
    const content =
      type === 'image/png'
        ? await image.png({ compressionLevel: 9 }).toBuffer()
        : await image.jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    return { ok: true, content, signatures: null, codeFound: null };
  } catch {
    return { ok: false, reason: 'unreadableImage' };
  }
}
