import { randomUUID } from 'node:crypto';
import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { audit } from '../../services/audit.js';
import { readApkManifest } from '../../services/apk-manifest.js';
import { publishReleaseJson, receiveFile } from '../../services/apk-upload.js';
import { Reauth } from '../../settings/schema.js';
import { badRequest, conflict, HttpError, notFound, parse, uuidParam } from '../errors.js';
import { officeOf, requirePlatformAdmin } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Изданията на приложението от мастър панела (SPEC инв. 64): качване (не публикува), списък, публикуване с
 * повторен вход — и връщане назад към по-старо издание по същия начин. Пакетът и версията идват от
 * манифеста на APK-то, никога от ръчно въведено число.
 */

/** Само минимумът се избира; празен — тази версия. Други полета (стар клиент) се пренебрегват. */
const UploadQuery = z.object({
  minSupported: z.coerce.number().int().min(1).max(2_100_000_000).optional(),
});
const VersionName = z.string().regex(/^[0-9][0-9A-Za-z.+-]{0,30}$/);

const select = {
  id: true,
  versionCode: true,
  versionName: true,
  minSupported: true,
  sha256: true,
  sizeBytes: true,
  active: true,
  createdAt: true,
  publishedAt: true,
} as const;

export function masterReleaseRoutes(deps: AppDeps): Router {
  const r = Router();
  r.use('/master/releases', requirePlatformAdmin);

  const dirOf = (): string => {
    const dir = deps.config.appReleaseDir;
    if (!dir) throw conflict('RELEASES_OFF');
    return dir;
  };

  r.get('/master/releases', async (_req, res) => {
    const releases = await deps.db.appRelease.findMany({
      orderBy: { versionCode: 'desc' },
      select,
    });
    res.json({ releases, enabled: deps.config.appReleaseDir !== null });
  });

  r.post('/master/releases', async (req, res) => {
    const dir = dirOf();
    const q = parse(UploadQuery, req.query);
    const part = join(dir, `${randomUUID()}.part`);
    const got = await receiveFile(req, part, deps.config.maxApkBytes);
    try {
      const m = await readApkManifest(part);
      if (!m || !VersionName.safeParse(m.versionName).success) throw new HttpError(415, 'NOT_APK');
      if (m.package !== deps.config.appPackage) throw new HttpError(422, 'WRONG_APP');
      const minSupported = q.minSupported ?? m.versionCode;
      if (minSupported > m.versionCode) throw badRequest('MIN_SUPPORTED');
      if (await deps.db.appRelease.findUnique({ where: { versionCode: m.versionCode } })) {
        throw conflict('VERSION_EXISTS');
      }
      const name = `rotta-${m.versionCode}.apk`;
      const o = officeOf(res);
      const created = await deps.db.$transaction(async (tx) => {
        const row = await tx.appRelease.create({
          data: {
            versionCode: m.versionCode,
            versionName: m.versionName,
            minSupported,
            file: name,
            sha256: got.sha256,
            sizeBytes: got.sizeBytes,
            createdById: o.userId,
          },
          select,
        });
        await rename(part, join(dir, name));
        await audit(tx, {
          companyId: null,
          action: 'master.release.upload',
          entity: 'AppRelease',
          entityId: row.id,
          actorUserId: o.userId,
          meta: { versionCode: m.versionCode, sha256: got.sha256 },
        });
        return row;
      });
      res.status(201).json({ release: created });
    } catch (e) {
      await rm(part, { force: true });
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw conflict('VERSION_EXISTS');
      }
      throw e;
    }
  });

  r.post('/master/releases/:id/publish', async (req, res) => {
    const dir = dirOf();
    const { password, totpCode } = parse(Reauth, req.body ?? {});
    const o = officeOf(res);
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, password, totpCode, now);
    const id = uuidParam(req);
    const rel = await deps.db.appRelease.findUnique({ where: { id } });
    if (!rel) throw notFound();
    // Издание от времето на ръчния versionCode може да сочи файл с друга версия: такова не стига до
    // телефоните (обновяват се безкрай към себе си).
    const m = await readApkManifest(join(dir, rel.file));
    if (!m || m.package !== deps.config.appPackage || m.versionCode !== rel.versionCode) {
      throw conflict('VERSION_MISMATCH');
    }
    await deps.db.$transaction(async (tx) => {
      await tx.appRelease.updateMany({ where: { active: true }, data: { active: false } });
      await tx.appRelease.update({ where: { id }, data: { active: true, publishedAt: now } });
      await audit(tx, {
        companyId: null,
        action: 'master.release.publish',
        entity: 'AppRelease',
        entityId: id,
        actorUserId: o.userId,
        meta: { versionCode: rel.versionCode },
      });
      // Последно: ако записът падне, транзакцията се връща и телефоните виждат старото издание.
      await publishReleaseJson(dir, {
        versionCode: rel.versionCode,
        versionName: rel.versionName,
        minSupported: rel.minSupported,
        file: rel.file,
      });
    });
    res.json({ release: await deps.db.appRelease.findUnique({ where: { id }, select }) });
  });

  return r;
}
