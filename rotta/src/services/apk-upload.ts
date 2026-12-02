import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { open, rename, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { finished } from 'node:stream/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { HttpError } from '../http/errors.js';

/**
 * APK от мастър панела (SPEC инв. 64): потокът отива направо на диска (до тавана), SHA-256 се смята в
 * движение; файлът е APK само ако е ZIP, чиято централна директория има `AndroidManifest.xml`.
 */

export interface Received {
  sha256: string;
  sizeBytes: number;
}

/** Записва тялото в `path`; над `max` байта — 413 и нищо на диска. */
export async function receiveFile(req: Readable, path: string, max: number): Promise<Received> {
  const hash = createHash('sha256');
  const out = createWriteStream(path, { mode: 0o640, flags: 'wx' });
  let size = 0;
  try {
    for await (const chunk of req) {
      const b = chunk as Buffer;
      size += b.length;
      if (size > max) {
        // Остатъкът се изчита и хвърля, за да стигне отговорът 413 до клиента.
        req.resume();
        throw new HttpError(413, 'TOO_LARGE');
      }
      hash.update(b);
      if (!out.write(b)) await once(out, 'drain');
    }
    out.end();
    await finished(out);
  } catch (e) {
    out.destroy();
    await rm(path, { force: true });
    throw e;
  }
  return { sha256: hash.digest('hex'), sizeBytes: size };
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const MAX_CD_BYTES = 16 * 1024 * 1024;

/** Имената в централната директория на ZIP — само от структурата, не от съдържанието на файловете. */
export async function zipEntryNames(path: string): Promise<string[] | null> {
  const fh = await open(path, 'r');
  try {
    const { size } = await fh.stat();
    if (size < 22) return null;
    const head = Buffer.alloc(4);
    await fh.read(head, 0, 4, 0);
    if (head.readUInt32LE(0) !== 0x04034b50) return null;
    const tailLen = Math.min(size, 22 + 0xffff);
    const tail = Buffer.alloc(tailLen);
    await fh.read(tail, 0, tailLen, size - tailLen);
    let at = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === EOCD) {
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
    const names: string[] = [];
    for (let p = 0; p + 46 <= cd.length;) {
      if (cd.readUInt32LE(p) !== CENTRAL) return null;
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      names.push(cd.subarray(p + 46, p + 46 + nameLen).toString('utf8'));
      p += 46 + nameLen + extraLen + commentLen;
    }
    return names;
  } finally {
    await fh.close();
  }
}

export async function isApk(path: string): Promise<boolean> {
  try {
    return (await zipEntryNames(path))?.includes('AndroidManifest.xml') ?? false;
  } catch {
    return false;
  }
}

/** `release.json` атомарно: временен файл + rename — телефонът никога не чете половин файл. */
export async function publishReleaseJson(
  dir: string,
  r: { versionCode: number; versionName: string; minSupported: number; file: string },
): Promise<void> {
  const tmp = join(dir, `release.json.${process.pid}.tmp`);
  await writeFile(tmp, JSON.stringify(r, null, 2), { mode: 0o640 });
  await rename(tmp, join(dir, 'release.json'));
}
