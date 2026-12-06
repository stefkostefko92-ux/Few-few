import { Router } from 'express';
import { vatCode } from '../../domain/sdi.js';
import { audit } from '../../services/audit.js';
import { isModuleOn } from '../../services/modules.js';
import { clientOf } from '../../sdi/account.js';
import { SdiNetworkError, SdiResponseError, getReceived } from '../../sdi/invoicetronic.js';
import { HttpError, conflict, forbidden, notFound, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import type { AppDeps } from '../deps.js';

/**
 * Получените фактури (SPEC инв. 106): списъкът е от данните, които работникът пази; файлът се сваля от
 * Invoicetronic при поискване и не се пази. Поддръжката на платформата не сваля файлове (Приложение A, чл. 5.1).
 */

const INBOX_LIMIT = 200;

const safeName = (raw: string | null, fallback: string): string => {
  const name = (raw ?? '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 100);
  return name || fallback;
};

export function sdiInboxRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/sdi/inbox', requireRole('MANAGER'), async (_req, res) => {
    const companyId = companyOf(res);
    const rows = await deps.db.sdiInbox.findMany({
      where: { companyId },
      orderBy: [{ dateSent: 'desc' }, { createdAt: 'desc' }],
      take: INBOX_LIMIT,
    });
    // Подизпълнителят по ДДС номера (инв. 95) — сравнение без кода на държавата.
    const carriers = await deps.db.carrier.findMany({
      where: { companyId, vatNumber: { not: null } },
      select: { id: true, vatNumber: true },
    });
    const byVat = new Map(carriers.map((c) => [vatCode(c.vatNumber ?? ''), c.id]));
    res.json({
      invoices: rows.map((x) => ({
        id: x.id,
        mode: x.mode,
        supplierName: x.supplierName,
        supplierVat: x.supplierVat,
        carrierId: x.supplierVat ? (byVat.get(vatCode(x.supplierVat)) ?? null) : null,
        documents: x.documents,
        fileName: x.fileName,
        identifier: x.identifier,
        dateSent: x.dateSent?.toISOString() ?? null,
        downloadedAt: x.downloadedAt?.toISOString() ?? null,
      })),
    });
  });

  r.get(
    '/sdi/inbox/:id/xml',
    requireRole('MANAGER'),
    (_req, res, next) => {
      if (officeOf(res).support) throw forbidden();
      next();
    },
    async (req, res) => {
      const companyId = companyOf(res);
      const o = officeOf(res);
      const row = await deps.db.sdiInbox.findFirst({ where: { id: uuidParam(req), companyId } });
      if (!row) throw notFound();
      if (!(await isModuleOn(deps.db, companyId, 'SDI'))) throw conflict('MODULE_OFF');
      const account = await deps.db.sdiAccount.findUnique({ where: { companyId } });
      if (!account) throw conflict('SDI_NO_KEY');
      if (account.mode !== row.mode) throw conflict('SDI_KEY_CHANGED');
      const c = clientOf(deps.config, account);
      if (!c) throw conflict('SDI_NO_KEY');
      const company = await deps.db.company.findUniqueOrThrow({
        where: { id: companyId },
        select: { vatNumber: true },
      });
      let file;
      try {
        file = await getReceived(c, row.remoteId);
      } catch (e) {
        if (e instanceof SdiResponseError && e.status === 404) throw notFound();
        if (e instanceof SdiResponseError && (e.status === 401 || e.status === 403))
          throw new HttpError(422, 'SDI_KEY_INVALID');
        if (e instanceof SdiResponseError || e instanceof SdiNetworkError)
          throw new HttpError(502, 'SDI_UNREACHABLE');
        throw e;
      }
      // Пак проверка: файлът е за тази фирма (ключът може да е на счетоводител с много фирми).
      if (vatCode(file.committente ?? '') !== vatCode(company.vatNumber ?? '-')) throw notFound();
      const name = safeName(file.file_name ?? row.fileName, `${row.remoteId}.xml`);
      const signed = file.encoding === 'Base64';
      const body = signed ? Buffer.from(file.payload, 'base64') : Buffer.from(file.payload, 'utf8');
      await deps.db.$transaction(async (tx) => {
        await tx.sdiInbox.update({
          where: { id: row.id },
          data: { downloadedAt: new Date(), downloadedById: o.userId },
        });
        await audit(tx, {
          companyId,
          action: 'sdi.inbox.download',
          entity: 'SdiInbox',
          entityId: row.id,
          actorUserId: o.userId,
        });
      });
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
      res.type(
        signed && name.toLowerCase().endsWith('.p7m')
          ? 'application/pkcs7-mime'
          : 'application/xml; charset=utf-8',
      );
      res.send(body);
    },
  );

  return r;
}
