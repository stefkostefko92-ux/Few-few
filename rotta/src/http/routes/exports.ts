import { Router } from 'express';
import { z } from 'zod';
import { randomToken, sameHash, sha256Hex } from '../../auth/crypto.js';
import { enqueue } from '../../jobs/queue.js';
import { audit } from '../../services/audit.js';
import { deleteExport, readExport } from '../../services/export-store.js';
import { notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireExactly } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Износ по Data Act (SPEC инв. 27): пуска го OWNER; токенът за сваляне се показва веднъж, изтича след 24 ч и
 * важи веднъж; свалянето иска и сесия на OWNER от същата фирма (H5). Токенът е в тялото, не в URL.
 */
const DownloadBody = z.strictObject({ token: z.string().min(16).max(64) });

export function exportRoutes(deps: AppDeps): Router {
  const r = Router();
  const owner = requireExactly('OWNER');

  r.post('/exports', owner, async (_req, res) => {
    const companyId = companyOf(res);
    const job = await deps.db.$transaction(async (tx) => {
      const j = await tx.exportJob.create({
        data: { companyId, requestedById: officeOf(res).userId },
      });
      await enqueue(tx, 'EXPORT', { exportId: j.id });
      await audit(tx, {
        companyId,
        action: 'export.request',
        entity: 'ExportJob',
        entityId: j.id,
        actorUserId: officeOf(res).userId,
      });
      return j;
    });
    res.status(202).json({ id: job.id, status: job.status });
  });

  r.get('/exports/:id', owner, async (req, res) => {
    const companyId = companyOf(res);
    const job = await deps.db.exportJob.findFirst({ where: { id: uuidParam(req), companyId } });
    if (!job) throw notFound();
    let downloadToken: string | undefined;
    if (job.status === 'READY' && !job.downloadTokenHash && !job.downloadedAt) {
      const token = randomToken(24);
      const issued = await deps.db.exportJob.updateMany({
        where: { id: job.id, downloadTokenHash: null },
        data: {
          downloadTokenHash: sha256Hex(token),
          downloadExpiresAt: new Date(nowOf(deps).getTime() + 86_400_000),
        },
      });
      if (issued.count === 1) downloadToken = token;
    }
    res.json({
      id: job.id,
      status: job.status,
      createdAt: job.createdAt,
      finishedAt: job.finishedAt,
      fileName: job.fileName,
      ...(downloadToken ? { downloadToken } : {}),
    });
  });

  r.post('/exports/:id/download', owner, async (req, res) => {
    const companyId = companyOf(res);
    const body = parse(DownloadBody, req.body);
    const id = uuidParam(req);
    const job = await deps.db.exportJob.findFirst({ where: { id, companyId, status: 'READY' } });
    const now = nowOf(deps);
    if (
      !job ||
      !job.downloadTokenHash ||
      job.downloadedAt ||
      !job.downloadExpiresAt ||
      job.downloadExpiresAt <= now ||
      !sameHash(sha256Hex(body.token), job.downloadTokenHash)
    ) {
      throw notFound();
    }
    const taken = await deps.db.exportJob.updateMany({
      where: { id, companyId, downloadedAt: null },
      data: { downloadedAt: now },
    });
    if (taken.count !== 1) throw notFound();
    const data = await readExport(deps.config, companyId, id);
    await audit(deps.db, {
      companyId,
      action: 'export.download',
      entity: 'ExportJob',
      entityId: id,
      actorUserId: officeOf(res).userId,
    });
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${job.fileName ?? 'rotta-export.tar.gz'}"`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.type('application/gzip').send(data);
    res.on('finish', () => {
      void deleteExport(deps.config, companyId, id).catch(() => undefined);
    });
  });

  return r;
}
