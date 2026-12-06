import { Router } from 'express';
import { z } from 'zod';
import { auditVoucher, lockVoucher } from '../../services/pallets.js';
import { holdModule, moduleOn } from '../../services/modules.js';
import { conflict, notFound, parse, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/** Какво остава вместо името на въвелия и причината за анулирането (SPEC инв. 100). */
export const ANONYMIZED = 'anonimizzato';

/**
 * Анонимизиране на затворен ваучер по искане на лицето (чл. 16–17 GDPR, DPA т. 4(e)): данните на лицата падат,
 * номерът, видът, броят и състоянието остават — номерацията на издадените е без дупки.
 */
export function palletVoucherPrivacyRoutes(deps: AppDeps): Router {
  const r = Router();
  const on = moduleOn(deps, 'PALLET_VOUCHERS');

  r.post('/pallets/vouchers/:id/anonymize', requireRole('ADMIN'), on, async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    parse(z.strictObject({}), req.body ?? {});
    const { userId } = officeOf(res);
    await deps.db.$transaction(async (tx) => {
      await holdModule(tx, companyId, 'PALLET_VOUCHERS');
      const v = await lockVoucher(tx, companyId, id);
      if (!v) throw notFound();
      if (v.status === 'OPEN') throw conflict('VOUCHER_OPEN');
      if (v.anonymizedAt) throw conflict('ANONYMIZED');
      const next = await tx.palletVoucher.update({
        where: { id },
        data: {
          obligorName: null,
          obligorTaxId: null,
          obligorEmail: null,
          beneficiaryName: null,
          beneficiaryTaxId: null,
          customerId: null,
          stopId: null,
          createdById: null,
          createdByName: ANONYMIZED,
          cancelReason: v.cancelReason === null ? null : ANONYMIZED,
          anonymizedAt: nowOf(deps),
        },
      });
      await auditVoucher(tx, next, 'anonymize', userId);
    });
    res.json({ ok: true });
  });

  return r;
}
