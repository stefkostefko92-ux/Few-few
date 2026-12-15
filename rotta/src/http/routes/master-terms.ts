import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { CONTRACT_CHANGES } from '../../contract/changes.js';
import { CONTRACT_VERSION } from '../../contract/document.js';
import { addDays, romeDate } from '../../domain/deadlines.js';
import { enqueue, waitingJob } from '../../jobs/queue.js';
import { audit } from '../../services/audit.js';
import {
  archivedVersion,
  NOTICE_MAX_DAYS,
  NOTICE_MIN_DAYS,
  noticeSummaries,
} from '../../services/contract-notice.js';
import { Reauth } from '../../settings/schema.js';
import { badRequest, conflict, notFound, parse, uuidParam } from '../errors.js';
import { officeOf, requirePlatformAdmin } from '../guards.js';
import { nowOf, settingsOf, type AppDeps } from '../deps.js';
import { builtInTerms } from './legal.js';

/**
 * Условията за онлайн приемането и известието за нова версия (условия т. 8.2; SPEC инв. 66, 67, 110). Новата
 * версия става условие за плащане и покана само с известие до титулярите поне 30 дни преди влизането ѝ в сила.
 */

/** Условията и договорът по чл. 28 GDPR — публикувани адреси (https) и версия; приемат се с отметка. */
const TermsBody = z
  .strictObject({
    version: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9._-]{1,40}$/),
    conditionsUrl: z.url({ protocol: /^https$/ }).max(500),
    dpaUrl: z.url({ protocol: /^https$/ }).max(500),
  })
  .extend(Reauth.shape);

/** Версията идва от кода, не от заявката — `strictObject` отказва всяко друго поле. */
const NoticeBody = z.strictObject({ effectiveOn: z.iso.date() }).extend(Reauth.shape);

export function masterTermsRoutes(deps: AppDeps): Router {
  const r = Router();
  r.use('/master/billing/terms', requirePlatformAdmin);
  r.use('/master/contract-notices', requirePlatformAdmin);

  r.put('/master/billing/terms', async (req, res) => {
    const { version, conditionsUrl, dpaUrl, password, totpCode } = parse(TermsBody, req.body);
    const o = officeOf(res);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, password, totpCode, nowOf(deps));
    await deps.db.$transaction(async (tx) => {
      const before = await tx.paymentConfig.findUnique({
        where: { id: 'revolut' },
        select: { termsVersion: true },
      });
      // Смяна на версията без известие по т. 8.2 → отказ; първото въвеждане и новите адреси минават.
      if (before?.termsVersion && before.termsVersion !== version) {
        const noticed = await tx.contractNotice.count({ where: { version } });
        if (!noticed) throw conflict('NOTICE_REQUIRED');
      }
      const data = {
        termsVersion: version,
        termsUrl: conditionsUrl,
        dpaUrl,
        updatedById: o.userId,
      };
      await tx.paymentConfig.upsert({
        where: { id: 'revolut' },
        create: { id: 'revolut', ...data },
        update: data,
      });
      await audit(tx, {
        companyId: null,
        action: 'master.billing.terms',
        entity: 'PaymentConfig',
        entityId: null,
        actorUserId: o.userId,
        meta: { version, conditionsUrl, dpaUrl },
      });
    });
    res.json({ terms: { version, conditionsUrl, dpaUrl } });
  });

  r.get('/master/contract-notices', async (_req, res) => {
    const c = CONTRACT_CHANGES[CONTRACT_VERSION];
    res.json({
      contractVersion: CONTRACT_VERSION,
      changes: c ?? null,
      minDays: NOTICE_MIN_DAYS,
      notices: await noticeSummaries(deps.db),
    });
  });

  r.post('/master/contract-notices', async (req, res) => {
    const { effectiveOn, password, totpCode } = parse(NoticeBody, req.body);
    const o = officeOf(res);
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, password, totpCode, now);
    const today = romeDate(now);
    if (effectiveOn < addDays(today, NOTICE_MIN_DAYS)) throw badRequest('NOTICE_TOO_SOON');
    if (effectiveOn > addDays(today, NOTICE_MAX_DAYS)) throw badRequest('NOTICE_TOO_LATE');
    if (!CONTRACT_CHANGES[CONTRACT_VERSION]) throw conflict('CHANGES_MISSING');
    if (!(await settingsOf(deps).current()).smtp) throw conflict('SMTP_MISSING');
    const terms = builtInTerms(deps.config.publicUrl);
    const notice = await deps.db.$transaction(async (tx) => {
      if (await tx.contractNotice.count({ where: { version: CONTRACT_VERSION } })) {
        throw conflict('NOTICE_EXISTS');
      }
      const before = await tx.paymentConfig.findUnique({
        where: { id: 'revolut' },
        select: { termsVersion: true },
      });
      const created = await tx.contractNotice.create({
        data: {
          version: CONTRACT_VERSION,
          previousVersion: archivedVersion(before?.termsVersion),
          effectiveOn,
          createdById: o.userId,
        },
      });
      // Новото приемане е при първото плащане след известието (т. 8.2), а новите клиенти приемат новата версия.
      const data = {
        termsVersion: terms.version,
        termsUrl: terms.conditionsUrl,
        dpaUrl: terms.dpaUrl,
        updatedById: o.userId,
      };
      await tx.paymentConfig.upsert({
        where: { id: 'revolut' },
        create: { id: 'revolut', ...data },
        update: data,
      });
      await audit(tx, {
        companyId: null,
        action: 'master.contract.notice',
        entity: 'ContractNotice',
        entityId: created.id,
        actorUserId: o.userId,
        meta: { version: CONTRACT_VERSION, effectiveOn },
      });
      await enqueue(tx, 'CONTRACT_NOTICE', { noticeId: created.id });
      return created;
    });
    res.status(201).json({
      notice: {
        id: notice.id,
        version: notice.version,
        previousVersion: notice.previousVersion,
        effectiveOn: notice.effectiveOn,
      },
    });
  });

  r.post('/master/contract-notices/:id/resend', async (req, res) => {
    const id = uuidParam(req);
    const { password, totpCode } = parse(Reauth, req.body);
    const o = officeOf(res);
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, password, totpCode, now);
    const notice = await deps.db.contractNotice.findUnique({ where: { id }, select: { id: true } });
    if (!notice) throw notFound();
    // Чакаща задача (след неуспешен опит) тръгва веднага; иначе нова. Изпратените не се пращат пак.
    const moved = await deps.db.job.updateMany({
      where: waitingJob('CONTRACT_NOTICE', 'noticeId', id),
      data: { runAt: now },
    });
    if (!moved.count) await enqueue(deps.db, 'CONTRACT_NOTICE', { noticeId: id });
    await audit(deps.db, {
      companyId: null,
      action: 'master.contract.notice.resend',
      entity: 'ContractNotice',
      entityId: id,
      actorUserId: o.userId,
    });
    res.status(202).json({ ok: true });
  });

  return r;
}
