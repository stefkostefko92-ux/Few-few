import type { Harness, SeedCompany } from './harness.js';
import { call } from './harness.js';

/** Общото за тестовете на палетите (SPEC инв. 100): ваучерът в отговора, тялото на издаването, профилът. */

export interface Voucher {
  id: string;
  direction: string;
  number: string | null;
  status: string;
  dueOn: string;
  quantity: number;
  returnedQty: number;
  obligorName: string | null;
  obligorTaxId: string | null;
  obligorEmail: string | null;
  missing: string[];
  stage: { stage: string; daysLeft: number } | null;
  indicative: { cents: number } | null;
}

export const issued = (over: Record<string, unknown> = {}) => ({
  direction: 'ISSUED',
  issuedOn: '2026-12-05',
  beneficiaryName: 'Logistica Bianchi Spa',
  beneficiaryTaxId: '09876543210',
  palletType: 'EPAL',
  quantity: 12,
  ...over,
});

/** Данните на задължения в профила на фирмата: наименование, ДДС номер и PEC. */
export const fillProfile = (h: Harness, A: SeedCompany) =>
  h.db.company.update({
    where: { id: A.id },
    data: { legalName: 'Trasporti Alfa S.r.l.', vatNumber: 'IT01234567890', pec: 'alfa@pec.it' },
  });

export const postVoucher = (h: Harness, cookie: string, body: Record<string, unknown>) =>
  call(h, 'POST', '/api/v1/pallets/vouchers', { cookie, body });

/** Модулът „Buoni pallet“ (SPEC инв. 102) — включен направо в базата; потокът с TOTP е в `modules.test.ts`. */
export const enablePallets = (h: Harness, companyId: string) =>
  h.db.moduleConsent.create({
    data: {
      companyId,
      module: 'PALLET_VOUCHERS',
      contractVersion: 'test',
      enabledAt: new Date(),
    },
  });
