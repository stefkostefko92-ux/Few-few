import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { finished } from 'node:stream/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { HttpError } from '../http/errors.js';

/**
 * APK от мастър панела (SPEC инв. 64): потокът отива направо на диска (до тавана), SHA-256 се смята в
 * движение. Пакетът и версията се четат от файла — `apk-manifest.ts`.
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

/** `release.json` атомарно: временен файл + rename — телефонът никога не чете половин файл. */
export async function publishReleaseJson(
  dir: string,
  r: { versionCode: number; versionName: string; minSupported: number; file: string },
): Promise<void> {
  const tmp = join(dir, `release.json.${process.pid}.tmp`);
  await writeFile(tmp, JSON.stringify(r, null, 2), { mode: 0o640 });
  await rename(tmp, join(dir, 'release.json'));
}
