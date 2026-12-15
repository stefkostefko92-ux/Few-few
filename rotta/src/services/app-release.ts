import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { z } from 'zod';

/**
 * Изданието на приложението (SPEC инв. 61): `release.json` и APK-то в APP_RELEASE_DIR, сложени от деплоя.
 * SHA-256 и размерът се смятат тук (не се вярва на файла) и се пазят, докато APK-то не се смени.
 */

const Release = z.strictObject({
  versionCode: z.number().int().min(1),
  versionName: z.string().regex(/^[0-9][0-9A-Za-z.+-]{0,30}$/),
  minSupported: z.number().int().min(1),
  file: z.string().regex(/^[A-Za-z0-9._-]{1,100}\.apk$/),
});

export interface AppRelease {
  versionCode: number;
  versionName: string;
  minSupported: number;
  sha256: string;
  sizeBytes: number;
  path: string;
}

let cache: { path: string; mtimeMs: number; size: number; sha256: string } | null = null;

async function digest(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/** Текущото издание или null: без папка, без файл, със счупен release.json. */
export async function currentRelease(dir: string | null): Promise<AppRelease | null> {
  if (!dir) return null;
  try {
    const raw: unknown = JSON.parse(await readFile(join(dir, 'release.json'), 'utf8'));
    const r = Release.parse(raw);
    if (basename(r.file) !== r.file) return null;
    const path = join(dir, r.file);
    const st = await stat(path);
    if (!st.isFile()) return null;
    if (!cache || cache.path !== path || cache.mtimeMs !== st.mtimeMs || cache.size !== st.size) {
      cache = { path, mtimeMs: st.mtimeMs, size: st.size, sha256: await digest(path) };
    }
    return {
      versionCode: r.versionCode,
      versionName: r.versionName,
      minSupported: Math.min(r.minSupported, r.versionCode),
      sha256: cache.sha256,
      sizeBytes: st.size,
      path,
    };
  } catch {
    return null;
  }
}
