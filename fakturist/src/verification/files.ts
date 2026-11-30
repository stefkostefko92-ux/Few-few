/**
 * Файловете за проверка на фирмата (SPEC 102–103): само PDF, JPEG и PNG — по сигнатурата, не по името
 * или по заявения тип; до 10 MB всеки, до 3 файла и общо до 11 MB в заявка (nginx пуска 12 MB). Името се чисти за показване
 * (никога не става път на диска — файловете са в базата, шифровани).
 */
export const VERIFICATION_FILE_MAX = 10 * 1024 * 1024;
export const VERIFICATION_TOTAL_MAX = 11 * 1024 * 1024;
export const VERIFICATION_MAX_FILES = 3;

export type VerificationFileType = 'application/pdf' | 'image/jpeg' | 'image/png';

const EXTENSION: Record<VerificationFileType, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

export function sniffVerificationType(file: Buffer): VerificationFileType | null {
  if (file.length >= 5 && file.subarray(0, 5).toString('latin1') === '%PDF-')
    return 'application/pdf';
  if (file.length >= 3 && file[0] === 0xff && file[1] === 0xd8 && file[2] === 0xff)
    return 'image/jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (file.length >= 8 && png.every((byte, index) => file[index] === byte)) return 'image/png';
  return null;
}

/** Името за показване: без път, управляващи знаци и знаците на HTML; разширението — според вида. */
export function safeFileName(name: string, type: VerificationFileType): string {
  const extension = EXTENSION[type];
  const base =
    name
      .split(/[\\/]/)
      .pop()!
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f<>"'&`]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'dokument';
  const withoutDots = base.replace(/^\.+/, '').trim() || 'dokument';
  const lower = withoutDots.toLowerCase();
  const stem = lower.endsWith(`.${extension}`)
    ? withoutDots.slice(0, -(extension.length + 1))
    : withoutDots;
  return `${stem.trim().slice(0, 100).trim() || 'dokument'}.${extension}`;
}
