import { inspectPdfObjects, pdfContains } from './pdf-objects.js';
import { analyzePdfSignatures, type PdfSignatureReport } from './pdf-signature.js';

/**
 * Цялата проверка на един PDF (SPEC 103–104), синхронно: активното съдържание, подписите, кодът на проверката.
 * Вика се само от работника (pdf-worker.ts) — файлът е недоверен и не бива да държи главната нишка.
 */
export type PdfScan =
  | { ok: false; reason: 'activeContent' | 'unreadablePdf' }
  | { ok: true; signatures: PdfSignatureReport; codeFound: boolean | null };

/**
 * Скрипт, пускане, форма, външен документ, вграден файл и мултимедия. Вграденият файл се познава по `/EF` —
 * без него няма вграждане, а `/Type/EmbeddedFile` е по избор (Разбивача, 23.12.2026). Връзките (`/URI`) остават:
 * четецът пита, преди да отвори, а в почти всеки истински документ има поне една.
 */
const ACTIVE =
  /\/(JavaScript|JS|Launch|EmbeddedFiles?|EF|FileAttachment|RichMedia|Rendition|Movie|Sound|3D|XFA|SubmitForm|ImportData|GoToE|GoToR)(?![A-Za-z0-9])/;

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

export function scanPdf(file: Buffer, code: string | null): PdfScan {
  let active = false;
  const readable = inspectPdfObjects(file, (text) => {
    active ||= ACTIVE.test(text);
  });
  if (!readable) return { ok: false, reason: 'unreadablePdf' };
  if (active) return { ok: false, reason: 'activeContent' };
  const signatures = analyzePdfSignatures(file);
  let codeFound: boolean | null = null;
  if (code) {
    const part = signatures.problem ? file : (signedPart(file) ?? file);
    codeFound = pdfContains(part, code);
  }
  return { ok: true, signatures, codeFound };
}
