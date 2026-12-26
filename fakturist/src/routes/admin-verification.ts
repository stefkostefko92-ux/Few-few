import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { tooMany } from '../http/too-many.js';
import type { VerificationRejectReason } from '@prisma/client';
import { prisma } from '../db.js';
import { audit } from '../audit.js';
import { HttpError } from '../auth/guards.js';
import { decryptVerificationFile } from '../auth/keys.js';
import { consumeTotpCode } from '../auth/step-up.js';
import { isId } from '../ids.js';
import { kickOutbox } from '../mail/outbox.js';
import { HOUR } from '../time.js';
import {
  decideVerification,
  deleteVerificationFile,
  releaseEik,
  revokeVerification,
  type Decision,
} from '../verification/decide.js';
import { VerificationError } from '../verification/submit.js';
import { sameCompanyName } from '../verification/vies.js';
import { dueDay, overdueSince } from '../verification/sla.js';

/**
 * „Проверки“ в мастър панела (SPEC 105; под requireMaster с 2FA — src/routes/admin.ts): опашката, картата на
 * заявката със сигналите, изтеглянето на файл (одит), решенията; „Отнеми проверката“ и „Освободи ЕИК“ — с
 * 2FA кода и основание (картата на фирмата).
 */
const limiter = rateLimit({
  windowMs: HOUR,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: tooMany,
  keyGenerator: (req) => req.principal?.user.id ?? 'anonymous',
});

const REJECT_REASONS: readonly VerificationRejectReason[] = [
  'FORGED',
  'NOT_REPRESENTATIVE',
  'WRONG_COMPANY',
  'OTHER',
];

const text = (body: unknown, key: string, max = 600): string => {
  const value = (body as Record<string, unknown> | undefined)?.[key];
  return typeof value === 'string' ? value.slice(0, max) : '';
};

const EXTENSION: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

/** Списъкът показва толкова; има ли още, страницата го казва и сочи към търсенето. */
const LIST_CAP = 200;

export function adminVerificationRouter(): Router {
  const router = Router();

  router.get('/admin/proverki', async (req, res) => {
    const showAll = req.query['vsichki'] === '1';
    const requests = await prisma.verificationRequest.findMany({
      where: showAll ? {} : { status: 'SUBMITTED' },
      orderBy: showAll ? { createdAt: 'desc' } : { createdAt: 'asc' },
      take: LIST_CAP + 1,
      select: {
        id: true,
        status: true,
        applicant: true,
        signing: true,
        createdAt: true,
        organization: { select: { id: true, legalName: true, eik: true, kind: true } },
        viaFirm: { select: { legalName: true } },
        _count: { select: { files: true } },
      },
    });
    const now = new Date();
    res.render('admin/verifications', {
      more: requests.length > LIST_CAP,
      requests: requests.slice(0, LIST_CAP).map((r) => ({
        ...r,
        overdue: overdueSince(r.createdAt, now),
        due: dueDay(r.createdAt),
      })),
      showAll,
    });
  });

  router.get('/admin/proverki/:id', async (req, res) => {
    const id = String(req.params['id']);
    if (!isId(id)) throw new HttpError(404);
    const request = await prisma.verificationRequest.findUnique({
      where: { id },
      include: {
        organization: {
          select: {
            id: true,
            kind: true,
            legalName: true,
            eik: true,
            vatNumber: true,
            addressStreet: true,
            addressCity: true,
            postalCode: true,
            createdAt: true,
            verificationStatus: true,
            verificationCode: true,
            signupSource: true,
          },
        },
        submittedBy: { select: { name: true, email: true, emailVerifiedAt: true } },
        viaFirm: { select: { id: true, legalName: true, eik: true } },
        decidedBy: { select: { email: true } },
        files: {
          orderBy: { position: 'asc' },
          select: {
            id: true,
            position: true,
            fileName: true,
            mimeType: true,
            size: true,
            sha256: true,
            signature: true,
            codeFound: true,
            deletedAt: true,
            deletedReason: true,
          },
        },
      },
    });
    if (!request) throw new HttpError(404);
    const rejections = request.organization.eik
      ? await prisma.verificationRejection.findMany({
          where: { eik: request.organization.eik },
          orderBy: { rejectedAt: 'desc' },
          take: 10,
        })
      : [];
    const vies = request.vies as { status?: string; name?: string; address?: string } | null;
    await prisma.$transaction((tx) =>
      audit(tx, {
        actorId: req.principal!.user.id,
        organizationId: request.organizationId,
        action: 'admin.viewed',
        targetType: 'VerificationRequest',
        targetId: request.id,
      }),
    );
    res.render('admin/verification', {
      request,
      vies,
      viesNameMatches:
        vies?.name !== undefined
          ? sameCompanyName(vies.name, request.organization.legalName)
          : null,
      rejections,
      overdue: request.status === 'SUBMITTED' && overdueSince(request.createdAt, new Date()),
      error: /^[a-zA-Z]{1,30}$/.test(String(req.query['greshka'] ?? ''))
        ? String(req.query['greshka'])
        : null,
      done: /^[a-zA-Z]{1,30}$/.test(String(req.query['gotovo'] ?? ''))
        ? String(req.query['gotovo'])
        : null,
      rejectReasons: REJECT_REASONS,
    });
  });

  // Изтегляне — само мастър, с наше име, видът по сигнатурата, без кеш, в одита (SPEC 103).
  router.get('/admin/proverki/:id/fail/:fileId', limiter, async (req, res) => {
    const id = String(req.params['id']);
    const fileId = String(req.params['fileId']);
    if (!isId(id) || !/^[0-9a-f-]{36}$/.test(fileId)) throw new HttpError(404);
    const file = await prisma.verificationFile.findFirst({
      where: { id: fileId, requestId: id },
      select: { id: true, organizationId: true, mimeType: true, content: true, position: true },
    });
    if (!file?.content) throw new HttpError(404);
    const plain = decryptVerificationFile(Buffer.from(file.content), file.id, file.organizationId);
    await prisma.$transaction((tx) =>
      audit(tx, {
        actorId: req.principal!.user.id,
        organizationId: file.organizationId,
        action: 'verification.file.downloaded',
        targetType: 'VerificationFile',
        targetId: file.id,
      }),
    );
    const extension = EXTENSION[file.mimeType] ?? 'bin';
    res
      .set('Cache-Control', 'no-store')
      .set('X-Content-Type-Options', 'nosniff')
      .set(
        'Content-Disposition',
        `attachment; filename="proverka-${id.slice(0, 12)}-${file.position + 1}.${extension}"`,
      )
      .type(file.mimeType)
      .send(plain);
  });

  router.post('/admin/proverki/:id/reshenie', limiter, async (req, res) => {
    const id = String(req.params['id']);
    if (!isId(id)) throw new HttpError(404);
    const back = `/admin/proverki/${id}`;
    const decision = text(req.body, 'decision') as Decision;
    if (!['approve', 'needsMore', 'reject'].includes(decision)) throw new HttpError(400);
    const reason = text(req.body, 'rejectReason') as VerificationRejectReason;
    try {
      await decideVerification({
        requestId: id,
        actorId: req.principal!.user.id,
        decision,
        note: text(req.body, 'note'),
        rejectReason: REJECT_REASONS.includes(reason) ? reason : undefined,
      });
    } catch (error) {
      if (!(error instanceof VerificationError)) throw error;
      if (error.code === 'notFound') throw new HttpError(404);
      return res.redirect(303, `${back}?greshka=${error.code}`);
    }
    kickOutbox();
    res.redirect(303, `${back}?gotovo=${decision}`);
  });

  router.post('/admin/proverki/:id/fail/:fileId/iztriy', limiter, async (req, res) => {
    const id = String(req.params['id']);
    const fileId = String(req.params['fileId']);
    if (!isId(id) || !/^[0-9a-f-]{36}$/.test(fileId)) throw new HttpError(404);
    const reason =
      text(req.body, 'reason') === 'personalNumber' ? 'personalNumber' : 'identityDocument';
    try {
      await deleteVerificationFile({ fileId, actorId: req.principal!.user.id, reason });
    } catch (error) {
      if (!(error instanceof VerificationError)) throw error;
      return res.redirect(303, `/admin/proverki/${id}?greshka=${error.code}`);
    }
    res.redirect(303, `/admin/proverki/${id}?gotovo=deleted`);
  });

  // Картата на фирмата: „Отнеми проверката“ и „Освободи ЕИК“ — с 2FA кода (SPEC 105, 107).
  router.post('/admin/firmi/:id/proverka/:action', limiter, async (req, res) => {
    const id = String(req.params['id']);
    const action = String(req.params['action']);
    if (!isId(id) || !['otnemi', 'osvobodi'].includes(action)) throw new HttpError(404);
    const back = `/admin/r/organizations/${id}`;
    const actorId = req.principal!.user.id;
    // Първо причината: празна бележка да не изразходва еднократния код.
    if (!text(req.body, 'note').trim()) {
      return res.redirect(303, `${back}?greshka=verification.note`);
    }
    const codeOk = await prisma.$transaction((tx) =>
      consumeTotpCode(tx, actorId, text(req.body, 'code', 10)),
    );
    if (!codeOk) return res.redirect(303, `${back}?greshka=verification.code`);
    try {
      if (action === 'otnemi') {
        await revokeVerification({ organizationId: id, actorId, note: text(req.body, 'note') });
      } else {
        await releaseEik({ organizationId: id, actorId, note: text(req.body, 'note') });
      }
    } catch (error) {
      if (!(error instanceof VerificationError)) throw error;
      if (error.code === 'notFound') throw new HttpError(404);
      return res.redirect(303, `${back}?greshka=verification.${error.code}`);
    }
    kickOutbox();
    res.redirect(303, `${back}?proverkaFirma=${action}`);
  });

  return router;
}
