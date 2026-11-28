import { inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { analyzePdfSignatures, type PdfSignatureReport } from './pdf-signature.js';
import type { VerificationFileType } from './files.js';

/**
 * Файлът от клиента, преди да влезе в базата (SPEC 103–104; Разбивача, Б6 и Н7):
 * - PDF с активно съдържание (JavaScript, стартиране на програма, вградени файлове, мултимедия, XFA) —
 *   отказ: декларация и пълномощно нямат такова, а файлът стига до мастъра. Търси се и в компресираните
 *   потоци (обектните потоци крият речници), с таван на разархивирането (zip-бомба);
 * - JPEG/PNG — прекодирани със sharp: без EXIF (местоположение) и без полиглоти;
 * - сигналите: подписите (pdf-signature.ts) и дали кодът на проверката е в подписаната част.
 * Никаква мрежа и никакво рендиране на PDF.
 */
export type ScanResult =
  | { ok: false; reason: 'activeContent' | 'unreadableImage' }
  | {
      ok: true;
      /** Каквото се пази (за PDF — оригиналът, иначе прекодираното). */
      content: Buffer;
      signatures: PdfSignatureReport | null;
      /** Кодът на проверката в подписаната част (PDF с подпис) / в документа (PDF без подпис); null — снимка. */
      codeFound: boolean | null;
    };

const INFLATE_BUDGET = 32 * 1024 * 1024;
const ACTIVE = /\/(JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|XFA)(?![A-Za-z0-9])/;

/** `/J#61vaScript` е същото като `/JavaScript` — разкодира имената, преди да търси. */
function decodeNames(text: string): string {
  return text.replace(/\/[^\s/<>[\]()%{}]*/g, (name) =>
    name.replace(/#([0-9A-Fa-f]{2})/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16))),
  );
}

/** Текстът на PDF-а за търсене: суровите байтове + разархивираните потоци FlateDecode (до тавана). */
function pdfText(file: Buffer): string {
  const raw = file.toString('latin1');
  const parts = [raw];
  let budget = INFLATE_BUDGET;
  const streams = /\/FlateDecode[\s\S]{0,400}?stream\r?\n/g;
  for (const match of raw.matchAll(streams)) {
    if (budget <= 0) break;
    const start = match.index + match[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) continue;
    try {
      const out = inflateSync(file.subarray(start, end), {
        maxOutputLength: Math.min(budget, 8 * 1024 * 1024),
      });
      budget -= out.length;
      parts.push(out.toString('latin1'));
    } catch {
      // повреден или нарязан поток — само не го търсим
    }
  }
  return parts.join('\n');
}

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
    if (ACTIVE.test(decodeNames(pdfText(file)))) return { ok: false, reason: 'activeContent' };
    const signatures = analyzePdfSignatures(file);
    let codeFound: boolean | null = null;
    if (code) {
      const part = signatures.problem ? file : (signedPart(file) ?? file);
      codeFound = pdfText(part).includes(code);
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
