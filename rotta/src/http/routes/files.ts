import express, { Router, type Response } from 'express';
import { ImageRejected } from '../../media/image.js';
import { loadImage, storeImage } from '../../services/attachments.js';
import { renderPod } from '../../services/pod.js';
import { audit } from '../../services/audit.js';
import { HttpError, notFound, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireExactly, requireRole } from '../guards.js';
import type { AppDeps } from '../deps.js';

export const IMAGE_ERRORS: Record<string, number> = {
  TOO_LARGE: 413,
  UNSUPPORTED_MEDIA: 415,
  CORRUPT: 422,
};

export function imageError(e: unknown): never {
  if (e instanceof ImageRejected) throw new HttpError(IMAGE_ERRORS[e.code] ?? 400, e.code);
  throw e;
}

/** Поддръжката вижда файлове само с изрично разрешение (M2). */
export function assertFiles(res: Response): void {
  const s = officeOf(res).support;
  if (s && !s.includeFiles) throw notFound();
}

/** Дешифрира и праща снимката; подменен файл е 500 `FILE_INTEGRITY` (в лога само id-то). */
export async function sendImage(
  deps: AppDeps,
  res: Response,
  att: { id: string; companyId: string; sha256: string; mime: string },
): Promise<void> {
  let data: Buffer;
  try {
    data = await loadImage(deps.config, att);
  } catch {
    deps.logger.error({ attachmentId: att.id }, 'файлът не се дешифрира');
    throw new HttpError(500, 'FILE_INTEGRITY');
  }
  res.setHeader('Cache-Control', 'private, no-store');
  res.type(att.mime).send(data);
}

export function fileRoutes(deps: AppDeps): Router {
  const r = Router();
  const raw = express.raw({ type: () => true, limit: deps.config.maxImageBytes });

  r.get('/attachments/:id', requireRole('VIEWER'), async (req, res) => {
    assertFiles(res);
    // Снимките от сервиза (инв. 94) имат свой път и роли — тук не излизат.
    const att = await deps.db.attachment.findFirst({
      where: { id: uuidParam(req), companyId: companyOf(res), maintenanceId: null },
    });
    if (!att) throw notFound();
    await sendImage(deps, res, att);
  });

  r.get('/stops/:id/pod.pdf', requireRole('VIEWER'), async (req, res) => {
    assertFiles(res);
    const companyId = companyOf(res);
    const pdf = await renderPod(deps.db, deps.config, companyId, uuidParam(req));
    if (!pdf) throw notFound();
    res.setHeader('Cache-Control', 'private, no-store');
    res.type('application/pdf').send(pdf);
  });

  /** Документът за правното основание (споразумение / разрешение от INL) — снимка или скан. */
  r.post('/compliance-profile/document', requireExactly('OWNER'), raw, async (req, res) => {
    const companyId = companyOf(res);
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'EMPTY_BODY');
    const stored = await storeImage(deps.db, deps.config, {
      companyId,
      stopId: null,
      kind: 'LEGAL_BASIS',
      raw: req.body,
      createdByUserId: officeOf(res).userId,
    }).catch(imageError);
    await audit(deps.db, {
      companyId,
      action: 'compliance.document',
      entity: 'Attachment',
      entityId: stored.id,
      actorUserId: officeOf(res).userId,
    });
    res.status(201).json({ id: stored.id });
  });

  return r;
}
