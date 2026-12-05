import sharp, { type Metadata } from 'sharp';

/**
 * Всяко изображение от телефона минава оттук (SPEC инв. 22–23): видът се познава по байтовете, размерът и
 * пикселите са с таван (decompression bomb), изходът е WebP без нито една метаданна — EXIF, GPS, ICC, XMP.
 */

export type ImageRejectCode = 'UNSUPPORTED_MEDIA' | 'TOO_LARGE' | 'CORRUPT';

export class ImageRejected extends Error {
  constructor(readonly code: ImageRejectCode) {
    super(code);
  }
}

export interface NormalizeLimits {
  maxBytes?: number;
  maxPixels?: number;
  /** По-голямата страна се смалява до толкова px (пропорцията остава; по-малките не се уголемяват). */
  maxSide?: number;
}

export const DEFAULT_MAX_BYTES = 15 * 1024 * 1024;
export const DEFAULT_MAX_PIXELS = 50_000_000;

function sniff(buf: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return 'png';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export async function normalizeImage(
  input: Buffer,
  limits: NormalizeLimits = {},
): Promise<{ data: Buffer; mime: 'image/webp'; width: number; height: number }> {
  const maxBytes = limits.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxPixels = limits.maxPixels ?? DEFAULT_MAX_PIXELS;
  if (input.length > maxBytes) throw new ImageRejected('TOO_LARGE');
  if (!sniff(input)) throw new ImageRejected('UNSUPPORTED_MEDIA');

  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: false, failOn: 'error' }).metadata();
  } catch {
    throw new ImageRejected('CORRUPT');
  }
  // Заглавката казва размера, преди да се декодира един пиксел.
  if (!meta.width || !meta.height) throw new ImageRejected('CORRUPT');
  if (meta.width * meta.height > maxPixels) throw new ImageRejected('TOO_LARGE');

  try {
    let img = sharp(input, { limitInputPixels: maxPixels, failOn: 'error' }).rotate();
    if (limits.maxSide) {
      img = img.resize({
        width: limits.maxSide,
        height: limits.maxSide,
        fit: 'inside',
        withoutEnlargement: true,
      });
    }
    const { data, info } = await img
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    return { data, mime: 'image/webp', width: info.width, height: info.height };
  } catch {
    throw new ImageRejected('CORRUPT');
  }
}
