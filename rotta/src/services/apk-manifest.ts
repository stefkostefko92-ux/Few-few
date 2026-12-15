import { open } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';

/**
 * Пакетът и версията на APK от неговия двоичен `AndroidManifest.xml` (SPEC инв. 64). Мастърът не въвежда
 * versionCode на ръка: ръчно число, различно от файла, оставя телефоните в безкраен цикъл на обновяване.
 * Чете се само структурата (ZIP → AXML), нищо не се изпълнява; всяко отклонение → null.
 */

export interface ApkManifest {
  package: string;
  versionCode: number;
  versionName: string;
}

/** Компилираният манифест е няколко десетки KB; повече — не е наш, или е zip бомба. */
const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_CD_BYTES = 16 * 1024 * 1024;

const ZIP_LOCAL = 0x04034b50;
const ZIP_CENTRAL = 0x02014b50;
const ZIP_END = 0x06054b50;

const RES_XML = 0x0003;
const RES_STRING_POOL = 0x0001;
const RES_XML_RESOURCE_MAP = 0x0180;
const RES_XML_START_ELEMENT = 0x0102;
const UTF8_FLAG = 0x100;
const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;
/** android:versionCode и android:versionName (android.R.attr). */
const ATTR_VERSION_CODE = 0x0101021b;
const ATTR_VERSION_NAME = 0x0101021c;
const MAX_VERSION_CODE = 2_100_000_000;

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

/** Записите от централната директория на ZIP — само от структурата, не от съдържанието. */
export async function zipEntries(path: string): Promise<ZipEntry[] | null> {
  const fh = await open(path, 'r');
  try {
    const { size } = await fh.stat();
    if (size < 22) return null;
    const head = Buffer.alloc(4);
    await fh.read(head, 0, 4, 0);
    if (head.readUInt32LE(0) !== ZIP_LOCAL) return null;
    const tailLen = Math.min(size, 22 + 0xffff);
    const tail = Buffer.alloc(tailLen);
    await fh.read(tail, 0, tailLen, size - tailLen);
    let at = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === ZIP_END) {
        at = i;
        break;
      }
    }
    if (at < 0) return null;
    const cdSize = tail.readUInt32LE(at + 12);
    const cdOffset = tail.readUInt32LE(at + 16);
    const eocdPos = size - tailLen + at;
    if (cdSize > MAX_CD_BYTES || cdOffset + cdSize > eocdPos) return null;
    const cd = Buffer.alloc(cdSize);
    await fh.read(cd, 0, cdSize, cdOffset);
    const entries: ZipEntry[] = [];
    for (let p = 0; p + 46 <= cd.length;) {
      if (cd.readUInt32LE(p) !== ZIP_CENTRAL) return null;
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      entries.push({
        name: cd.subarray(p + 46, p + 46 + nameLen).toString('utf8'),
        method: cd.readUInt16LE(p + 10),
        compressedSize: cd.readUInt32LE(p + 20),
        size: cd.readUInt32LE(p + 24),
        localOffset: cd.readUInt32LE(p + 42),
      });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  } finally {
    await fh.close();
  }
}

/** Съдържанието на един запис (stored или deflate), най-много `max` байта след разархивиране. */
async function readEntry(path: string, e: ZipEntry, max: number): Promise<Buffer | null> {
  if (e.compressedSize > max || e.size > max) return null;
  if (e.method !== 0 && e.method !== 8) return null;
  const fh = await open(path, 'r');
  try {
    const local = Buffer.alloc(30);
    await fh.read(local, 0, 30, e.localOffset);
    if (local.readUInt32LE(0) !== ZIP_LOCAL) return null;
    const start = e.localOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
    const data = Buffer.alloc(e.compressedSize);
    const { bytesRead } = await fh.read(data, 0, e.compressedSize, start);
    if (bytesRead !== e.compressedSize) return null;
    // Размерът в директорията може да лъже: таванът е и върху самото разархивиране.
    return e.method === 0 ? data : inflateRawSync(data, { maxOutputLength: max });
  } finally {
    await fh.close();
  }
}

function readStringPool(b: Buffer, at: number, chunkSize: number): string[] {
  const count = b.readUInt32LE(at + 8);
  const flags = b.readUInt32LE(at + 16);
  const stringsStart = b.readUInt32LE(at + 20);
  const end = at + chunkSize;
  if (count > 100_000 || at + 28 + 4 * count > end) throw new RangeError('pool');
  const utf8 = (flags & UTF8_FLAG) !== 0;
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    let p = at + stringsStart + b.readUInt32LE(at + 28 + 4 * i);
    if (p >= end) throw new RangeError('string');
    if (utf8) {
      // Дължина в знаци, после в байтове: 1 байт или 2 при вдигнат горен бит.
      p += b[p]! & 0x80 ? 2 : 1;
      let len = b[p]!;
      if (len & 0x80) len = ((len & 0x7f) << 8) | b[++p]!;
      p += 1;
      if (p + len > end) throw new RangeError('string');
      out.push(b.toString('utf8', p, p + len));
    } else {
      let len = b.readUInt16LE(p);
      p += 2;
      if (len & 0x8000) {
        len = ((len & 0x7fff) << 16) | b.readUInt16LE(p);
        p += 2;
      }
      if (p + 2 * len > end) throw new RangeError('string');
      out.push(b.toString('utf16le', p, p + 2 * len));
    }
  }
  return out;
}

/** `<manifest package versionCode versionName>` от двоичния XML (формата на aapt2) или null. */
export function parseBinaryManifest(b: Buffer): ApkManifest | null {
  try {
    if (b.length < 8 || b.readUInt16LE(0) !== RES_XML) return null;
    const total = Math.min(b.readUInt32LE(4), b.length);
    let strings: string[] = [];
    let resIds: number[] = [];
    for (let at = b.readUInt16LE(2); at + 8 <= total;) {
      const type = b.readUInt16LE(at);
      const size = b.readUInt32LE(at + 4);
      if (size < 8 || at + size > total) return null;
      if (type === RES_STRING_POOL) strings = readStringPool(b, at, size);
      else if (type === RES_XML_RESOURCE_MAP) {
        const headerSize = b.readUInt16LE(at + 2);
        resIds = [];
        for (let p = at + headerSize; p + 4 <= at + size; p += 4) resIds.push(b.readUInt32LE(p));
      } else if (type === RES_XML_START_ELEMENT) {
        // Първият елемент е <manifest>: само той носи версията.
        const headerSize = b.readUInt16LE(at + 2);
        const ext = at + headerSize;
        if (strings[b.readUInt32LE(ext + 4)] !== 'manifest') return null;
        const attrStart = b.readUInt16LE(ext + 8);
        const attrSize = b.readUInt16LE(ext + 10);
        const attrCount = b.readUInt16LE(ext + 12);
        if (attrSize < 20 || ext + attrStart + attrSize * attrCount > at + size) return null;
        let pkg: string | null = null;
        let code: number | null = null;
        let name: string | null = null;
        for (let i = 0; i < attrCount; i++) {
          const p = ext + attrStart + attrSize * i;
          const nameIdx = b.readUInt32LE(p + 4);
          const raw = b.readInt32LE(p + 8);
          const dataType = b.readUInt8(p + 15);
          const data = b.readUInt32LE(p + 16);
          const text =
            raw >= 0 ? strings[raw] : dataType === TYPE_STRING ? strings[data] : undefined;
          const id = resIds[nameIdx];
          if (id === ATTR_VERSION_CODE) {
            if (dataType === TYPE_INT_DEC || dataType === TYPE_INT_HEX) code = data;
            else if (text !== undefined && /^[0-9]{1,10}$/.test(text)) code = Number(text);
          } else if (id === ATTR_VERSION_NAME) {
            name = text ?? null;
          } else if (!id && strings[nameIdx] === 'package') {
            pkg = text ?? null;
          }
        }
        if (!pkg || code === null || code < 1 || code > MAX_VERSION_CODE) return null;
        return { package: pkg, versionCode: code, versionName: name ?? String(code) };
      }
      at += size;
    }
    return null;
  } catch {
    return null;
  }
}

/** Манифестът на APK на диска или null (не е ZIP, няма манифест, не е двоичен, счупен или твърде голям). */
export async function readApkManifest(path: string): Promise<ApkManifest | null> {
  try {
    const entry = (await zipEntries(path))?.find((e) => e.name === 'AndroidManifest.xml');
    if (!entry) return null;
    const xml = await readEntry(path, entry, MAX_MANIFEST_BYTES);
    return xml ? parseBinaryManifest(xml) : null;
  } catch {
    return null;
  }
}
