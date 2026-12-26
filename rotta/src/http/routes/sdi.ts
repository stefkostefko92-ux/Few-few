import { createHash } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { SdiSubmission } from '@prisma/client';
import { requireReauth } from '../../auth/reauth.js';
import { RESENDABLE, renameWithProgressivo, sdiModeOf, withProgressivo } from '../../domain/sdi.js';
import { progressivo } from '../../invoicing/fatturapa.js';
import { audit } from '../../services/audit.js';
import { holdModule, isModuleOn, moduleOn } from '../../services/modules.js';
import { sealSdiKey } from '../../sdi/account.js';
import { checkKey } from '../../sdi/invoicetronic.js';
import {
  HttpError,
  badRequest,
  conflict,
  conflictOnUnique,
  notFound,
  parse,
  uuidParam,
} from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * SdI през Invoicetronic с ключа на фирмата (SPEC инв. 106): ключът (ADMIN+, записът — с повторен вход, махането —
 * без), началото на номерацията на файловете, изпращането (MANAGER+) и опитите. Ключът и XML-ът не излизат.
 */

/** Последният ProgressivoInvio, ползван другаде: следващият трябва да се побере в 5 знака. */
const MAX_SEQ = 36 ** 5 - 2;

const KeyBody = z.strictObject({
  key: z.string().max(256),
  password: z.string().max(256).optional(),
  totpCode: z.string().max(10).optional(),
});
const SequenceBody = z.strictObject({
  lastUsed: z
    .string()
    .regex(/^[0-9A-Za-z]{1,5}$/)
    .transform((v) => parseInt(v.toUpperCase(), 36))
    .refine((n) => n <= MAX_SEQ),
});
const SendBody = z.strictObject({ confirmNotAtSdi: z.literal(true).optional() }).optional();

export const submissionView = (s: SdiSubmission) => ({
  id: s.id,
  attempt: s.attempt,
  mode: s.mode,
  fileName: s.fileName,
  progressivo: s.progressivo,
  status: s.status,
  identifier: s.identifier,
  sdiState: s.sdiState,
  errors: s.errors,
  error: s.error,
  tries: s.tries,
  nextAttemptAt: s.nextAttemptAt?.toISOString() ?? null,
  sentAt: s.sentAt?.toISOString() ?? null,
  outcomeAt: s.outcomeAt?.toISOString() ?? null,
  createdAt: s.createdAt.toISOString(),
});

export function sdiRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/sdi', requireRole('MANAGER'), async (_req, res) => {
    const companyId = companyOf(res);
    const enabled = await isModuleOn(deps.db, companyId, 'SDI');
    const a = await deps.db.sdiAccount.findUnique({ where: { companyId } });
    const account = a ? { mode: a.mode, last4: a.keyLast4, setAt: a.setAt.toISOString() } : null;
    if (!enabled) {
      res.json({ enabled, account });
      return;
    }
    const { sdiSeq } = await deps.db.company.findUniqueOrThrow({
      where: { id: companyId },
      select: { sdiSeq: true },
    });
    res.json({ enabled, account, nextProgressivo: progressivo(sdiSeq + 1) });
  });

  r.put('/sdi/key', requireRole('ADMIN'), moduleOn(deps, 'SDI'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(KeyBody, req.body);
    const mode = sdiModeOf(body.key);
    if (!mode) throw badRequest('SDI_KEY_FORMAT');
    const now = nowOf(deps);
    await requireReauth(deps.db, deps.config.totpKey, o.userId, body.password, body.totpCode, now);
    const check = await checkKey({ base: deps.config.invoicetronicUrl, key: body.key });
    if (check === 'invalid') throw new HttpError(422, 'SDI_KEY_INVALID');
    if (check === 'unreachable') throw new HttpError(502, 'SDI_UNREACHABLE');
    const data = {
      keyEnc: sealSdiKey(body.key, deps.config.settingsKey, companyId),
      mode,
      keyLast4: body.key.slice(-4),
      setById: o.userId,
      setAt: now,
      // Нов ключ — може да е друг акаунт: получените се четат отначало (дубликатите се пропускат).
      inboxSyncedTo: null,
    };
    const a = await deps.db.$transaction(async (tx) => {
      await holdModule(tx, companyId, 'SDI');
      const row = await tx.sdiAccount.upsert({
        where: { companyId },
        create: { companyId, ...data },
        update: data,
      });
      // Проверката, спряна от стария ключ (401/404, друга среда), тръгва пак за опитите от тази среда.
      await tx.sdiSubmission.updateMany({
        where: { companyId, mode, status: 'SENT', nextAttemptAt: null },
        data: { nextAttemptAt: now, error: null },
      });
      await audit(tx, {
        companyId,
        action: 'sdi.key.set',
        entity: 'SdiAccount',
        entityId: companyId,
        actorUserId: o.userId,
        meta: { mode, last4: data.keyLast4 },
      });
      return row;
    });
    res.json({ account: { mode: a.mode, last4: a.keyLast4, setAt: a.setAt.toISOString() } });
  });

  // Махането е посоката на сигурността: без повторен вход и при изключен модул (като отмяната на API ключ).
  r.delete('/sdi/key', requireRole('ADMIN'), async (_req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    await deps.db.$transaction(async (tx) => {
      const a = await tx.sdiAccount.findUnique({ where: { companyId } });
      if (!a) throw notFound();
      await tx.sdiAccount.delete({ where: { companyId } });
      await tx.sdiSubmission.updateMany({
        where: { companyId, status: 'QUEUED' },
        data: { status: 'FAILED', error: 'NO_KEY', nextAttemptAt: null },
      });
      await audit(tx, {
        companyId,
        action: 'sdi.key.remove',
        entity: 'SdiAccount',
        entityId: companyId,
        actorUserId: o.userId,
        meta: { mode: a.mode, last4: a.keyLast4 },
      });
    });
    res.json({ account: null });
  });

  // Името на файла е уникално за целия SdI, по всички канали (00002): след друг софтуер номерацията тръгва напред.
  r.put('/sdi/sequence', requireRole('ADMIN'), moduleOn(deps, 'SDI'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const { lastUsed } = parse(SequenceBody, req.body);
    const next = await deps.db.$transaction(async (tx) => {
      const [c] = await tx.$queryRaw<{ sdiSeq: number }[]>`
        SELECT "sdiSeq" FROM "Company" WHERE "id" = ${companyId}::uuid FOR UPDATE`;
      if (!c) throw notFound();
      if (lastUsed < c.sdiSeq) throw conflict('SEQ_BACKWARDS');
      await tx.company.update({ where: { id: companyId }, data: { sdiSeq: lastUsed } });
      await audit(tx, {
        companyId,
        action: 'sdi.sequence.set',
        entity: 'Company',
        entityId: companyId,
        actorUserId: o.userId,
        meta: { from: c.sdiSeq, to: lastUsed },
      });
      return progressivo(lastUsed + 1);
    });
    res.json({ nextProgressivo: next });
  });

  r.post('/invoices/:id/sdi', requireRole('MANAGER'), moduleOn(deps, 'SDI'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const id = uuidParam(req);
    const body = parse(SendBody, req.body) ?? {};
    const now = nowOf(deps);
    const sub = await deps.db.$transaction(async (tx) => {
      const [inv] = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Invoice" WHERE "id" = ${id}::uuid AND "companyId" = ${companyId}::uuid FOR UPDATE`;
      if (!inv) throw notFound();
      await holdModule(tx, companyId, 'SDI');
      const invoice = await tx.invoice.findUniqueOrThrow({ where: { id } });
      if (invoice.status !== 'ISSUED' || !invoice.xml || !invoice.fileName || !invoice.progressivo)
        throw conflict('NOT_ISSUED');
      const account = await tx.sdiAccount.findUnique({ where: { companyId } });
      if (!account) throw conflict('SDI_NO_KEY');
      const last = await tx.sdiSubmission.findFirst({
        where: { invoiceId: id },
        orderBy: { attempt: 'desc' },
      });
      if (last && !RESENDABLE.has(last.status)) throw conflict('SDI_ALREADY_SENT');
      // Отметната ръчно: може да е пратена по друг канал — само с изрично потвърждение (SdI пази с 00404).
      if (invoice.sentAt && !body.confirmNotAtSdi) throw conflict('MARKED_SENT');
      const attempt = (last?.attempt ?? 0) + 1;
      let file = { xml: invoice.xml, fileName: invoice.fileName, prog: invoice.progressivo };
      if (attempt > 1) {
        // Нов опит: ново име и нов ProgressivoInvio от брояча; номерът, датата и останалото са същите.
        const c = await tx.company.update({
          where: { id: companyId },
          data: { sdiSeq: { increment: 1 } },
          select: { sdiSeq: true },
        });
        const prog = progressivo(c.sdiSeq);
        file = {
          xml: withProgressivo(invoice.xml, prog),
          fileName: renameWithProgressivo(invoice.fileName, prog),
          prog,
        };
      }
      const created = await tx.sdiSubmission
        .create({
          data: {
            companyId,
            invoiceId: id,
            attempt,
            mode: account.mode,
            fileName: file.fileName,
            progressivo: file.prog,
            xml: file.xml,
            xmlSha256: createHash('sha256').update(file.xml).digest('hex'),
            nextAttemptAt: now,
            createdById: o.userId,
          },
        })
        .catch(conflictOnUnique('SDI_FILE_NAME_TAKEN'));
      await audit(tx, {
        companyId,
        action: 'sdi.send',
        entity: 'Invoice',
        entityId: id,
        actorUserId: o.userId,
        meta: {
          attempt,
          fileName: file.fileName,
          mode: account.mode,
          ...(body.confirmNotAtSdi ? { confirmNotAtSdi: true } : {}),
        },
      });
      return created;
    });
    res.status(202).json({ submission: submissionView(sub) });
  });

  r.get('/invoices/:id/sdi', requireRole('MANAGER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const inv = await deps.db.invoice.findFirst({ where: { id, companyId }, select: { id: true } });
    if (!inv) throw notFound();
    const rows = await deps.db.sdiSubmission.findMany({
      where: { invoiceId: id, companyId },
      orderBy: { attempt: 'asc' },
    });
    res.json({ submissions: rows.map(submissionView) });
  });

  return r;
}
