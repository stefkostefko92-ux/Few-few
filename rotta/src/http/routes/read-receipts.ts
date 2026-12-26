import { Router } from 'express';
import { z } from 'zod';
import { requireReauth } from '../../auth/reauth.js';
import { romeDate } from '../../domain/deadlines.js';
import { audit } from '../../services/audit.js';
import { badRequest, parse } from '../errors.js';
import { companyOf, officeOf, requireExactly, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * „Letta“ на фирмата (SPEC инв. 86): изключена по подразбиране. Включва я само OWNER с повторна парола и TOTP и
 * датата, на която шофьорите са получили информацията (т. 4-ter). Изключването трие всички прочитания.
 */
const Body = z.strictObject({
  enabled: z.boolean(),
  noticeDate: z.iso.date().optional(),
  password: z.string().max(256).optional(),
  totpCode: z.string().max(10).optional(),
});

interface ReadReceiptsView {
  enabled: boolean;
  noticeDate: string | null;
  since: string | null;
}

const viewOf = (c: {
  readReceiptsSince: Date | null;
  readReceiptsNoticeDate: Date | null;
}): ReadReceiptsView => ({
  enabled: c.readReceiptsSince !== null,
  noticeDate: c.readReceiptsNoticeDate?.toISOString().slice(0, 10) ?? null,
  since: c.readReceiptsSince?.toISOString() ?? null,
});

const select = { readReceiptsSince: true, readReceiptsNoticeDate: true } as const;

export function readReceiptRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/read-receipts', requireRole('MANAGER'), async (_req, res) => {
    const c = await deps.db.company.findUniqueOrThrow({ where: { id: companyOf(res) }, select });
    res.json({ readReceipts: viewOf(c) });
  });

  r.put('/read-receipts', requireExactly('OWNER'), async (req, res) => {
    const companyId = companyOf(res);
    const o = officeOf(res);
    const body = parse(Body, req.body);
    const now = nowOf(deps);
    // Правилата на съдържанието — преди повторния вход, за да не се хаби TOTP код.
    if (body.enabled) {
      if (!body.noticeDate) throw badRequest('NOTICE_DATE_REQUIRED');
      if (body.noticeDate > romeDate(now)) throw badRequest('NOTICE_DATE_FUTURE');
    }
    await requireReauth(deps.db, deps.config.totpKey, o.userId, body.password, body.totpCode, now);

    const saved = await deps.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "Company" WHERE "id" = ${companyId}::uuid FOR UPDATE`;
      const before = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select });
      // Повторен запис не мести началото; изключването го маха заедно с прочитанията.
      const data = body.enabled
        ? {
            readReceiptsSince: before.readReceiptsSince ?? now,
            readReceiptsNoticeDate: new Date(`${body.noticeDate}T00:00:00Z`),
          }
        : { readReceiptsSince: null, readReceiptsNoticeDate: null };
      const after = await tx.company.update({ where: { id: companyId }, data, select });
      const cleared = body.enabled
        ? 0
        : (
            await tx.stop.updateMany({
              where: { companyId, readVersion: { not: null } },
              data: { readVersion: null },
            })
          ).count;
      await audit(tx, {
        companyId,
        action: 'readreceipts.update',
        entity: 'Company',
        entityId: companyId,
        actorUserId: o.userId,
        meta: {
          before: { ...viewOf(before) },
          after: { ...viewOf(after) },
          cleared,
        },
      });
      return after;
    });
    res.json({ readReceipts: viewOf(saved) });
  });

  return r;
}
