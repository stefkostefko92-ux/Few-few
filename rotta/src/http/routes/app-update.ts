import { createReadStream } from 'node:fs';
import { Router } from 'express';
import { currentRelease } from '../../services/app-release.js';
import { notFound } from '../errors.js';
import { deviceSession } from '../guards.js';
import type { AppDeps } from '../deps.js';

/** Обновяване от приложението — само за активирани устройства (SPEC инв. 61). */
export function appUpdateRoutes(deps: AppDeps): Router {
  const r = Router();
  const auth = deviceSession(deps);

  r.get('/app/latest', auth, async (_req, res) => {
    const rel = await currentRelease(deps.config.appReleaseDir);
    res.json({
      latest: rel
        ? {
            versionCode: rel.versionCode,
            versionName: rel.versionName,
            minSupported: rel.minSupported,
            sha256: rel.sha256,
            sizeBytes: rel.sizeBytes,
          }
        : null,
    });
  });

  r.get('/app/apk', auth, async (_req, res) => {
    const rel = await currentRelease(deps.config.appReleaseDir);
    if (!rel) throw notFound();
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Length', String(rel.sizeBytes));
    res.setHeader('Content-Disposition', `attachment; filename="rotta-${rel.versionName}.apk"`);
    res.setHeader('Cache-Control', 'no-store');
    await new Promise<void>((resolve, reject) => {
      const stream = createReadStream(rel.path);
      stream.on('error', reject);
      res.on('close', () => {
        stream.destroy();
        resolve();
      });
      stream.pipe(res);
    });
  });

  return r;
}
