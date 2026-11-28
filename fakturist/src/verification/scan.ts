import sharp from 'sharp';
import { analyzePdfSignatures, type PdfSignatureReport } from './pdf-signature.js';
import type { VerificationFileType } from './files.js';
import { inspectPdfObjects, searchablePdfText } from './pdf-objects.js';

/**
 * Файлът от клиента, преди да влезе в базата (SPEC 103–104; Разбивача, Б6 и Н7):
 * - PDF с активно съдържание (JavaScript, стартиране на програма, вградени файлове, мултимедия, XFA,
 *   изпращане на форма, отваряне на друг файл) — отказ: декларация и пълномощно нямат такова, а файлът стига
 *   до мастъра. Търси се и в обектните потоци; PDF, който не може да се провери изцяло (шифрован, непознат
 *   филтър, повреден или над тавана обектен поток), — отказ „нечетим“ (pdf-objects.ts), никога пропуск;
 * - JPEG/PNG — прекодирани със sharp: без EXIF (местоположение) и без полиглоти;
 * - сигналите: подписите (pdf-signature.ts) и дали кодът на проверката е в подписаната част.
 * Никаква мрежа и никакво рендиране на PDF.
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

const ACTIVE =
  /\/(JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|XFA|SubmitForm|ImportData|GoToE|GoToR)(?![A-Za-z0-9])/;

/** Подписаната част на първия подпис (байтовете от ByteRange) — там трябва да е кодът. */
function signedPart(file: Buffer): Buffer | null {
  const match = /\/ByteRange\s*\[\s*(\d{1,12})\s+(\d{1,12})\s+(\d{1,12})\s+(\d{1,12})\s*\]/.exec(
    file.toString('latin1'),
  );
  if (!match) return null;
  const [a, b, c, d] = match.slice(1, 5).map(Number) as [number, number, number, number];
  if (a !== 0 || b <= 0 || c <= b || c + d > file.length) return null;
  return Buffer.concat([file.subarray(0, b), file.subarray(c, c + d)]);
}

export async function scanVerificationFile(
  file: Buffer,
  type: VerificationFileType,
  code: string | null,
): Promise<ScanResult> {
  if (type === 'application/pdf') {
    const inspection = inspectPdfObjects(file);
    if (!inspection.ok) return { ok: false, reason: 'unreadablePdf' };
    if (ACTIVE.test(inspection.text)) return { ok: false, reason: 'activeContent' };
    const signatures = analyzePdfSignatures(file);
    let codeFound: boolean | null = null;
    if (code) {
      const part = signatures.problem ? file : (signedPart(file) ?? file);
      codeFound = searchablePdfText(part).includes(code);
    }
    return { ok: true, content: file, signatures, codeFound };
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
