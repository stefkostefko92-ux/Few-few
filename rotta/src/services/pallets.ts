import type { Company, PalletValue, PalletVoucher } from '@prisma/client';
import {
  indicativeCents,
  missingVoucherFields,
  voucherStage,
  type PalletValueRow,
} from '../domain/pallets.js';
import type { Tx } from '../http/deps.js';
import { audit } from './audit.js';

/**
 * Ваучерите за палети (SPEC инв. 100): номерът от брояча, данните на задължения от профила, изгледът с етапа,
 * липсващите данни и ориентировъчната сума.
 */

const day = (d: Date): string => d.toISOString().slice(0, 10);

export const valueRows = (values: readonly PalletValue[]): PalletValueRow[] =>
  values.map((v) => ({
    palletType: v.palletType,
    valueCents: v.valueCents,
    publishedOn: day(v.publishedOn),
  }));

export function voucherView(v: PalletVoucher, values: readonly PalletValueRow[], today: string) {
  const issuedOn = day(v.issuedOn);
  const dueOn = day(v.dueOn);
  const open = v.status === 'OPEN';
  return {
    ...v,
    issuedOn,
    dueOn,
    recoveryRequestedOn: v.recoveryRequestedOn ? day(v.recoveryRequestedOn) : null,
    paidOn: v.paidOn ? day(v.paidOn) : null,
    missing: missingVoucherFields({ ...v, issuedOn }),
    stage: voucherStage(
      {
        direction: v.direction,
        status: v.status,
        dueOn,
        recoveryRequestedAt: v.recoveryRequestedOn ? day(v.recoveryRequestedOn) : null,
      },
      today,
    ),
    indicative: open
      ? indicativeCents(values, v.palletType, v.quantity - v.returnedQty, today)
      : null,
  };
}
export type VoucherView = ReturnType<typeof voucherView>;

/** Следващият номер за годината под заключване на брояча — без дупки и без повторение. */
export async function nextVoucherSeq(tx: Tx, companyId: string, year: number): Promise<number> {
  await tx.$executeRaw`INSERT INTO "PalletVoucherCounter" ("companyId", "year", "last") VALUES (${companyId}::uuid, ${year}, 0) ON CONFLICT DO NOTHING`;
  const [row] = await tx.$queryRaw<{ last: number }[]>`
    SELECT "last" FROM "PalletVoucherCounter" WHERE "companyId" = ${companyId}::uuid AND "year" = ${year} FOR UPDATE`;
  const seq = (row?.last ?? 0) + 1;
  await tx.palletVoucherCounter.update({
    where: { companyId_year: { companyId, year } },
    data: { last: seq },
  });
  return seq;
}

export type ObligorField = 'taxId' | 'email';

/** Задълженият при издаден ваучер е фирмата: наименование, ДДС номер или данъчен код, PEC или имейл. */
export function obligorOf(
  c: Pick<Company, 'name' | 'legalName' | 'vatNumber' | 'taxCode' | 'pec' | 'email'>,
): { name: string; taxId: string; email: string } | { missing: ObligorField[] } {
  const taxId = (c.vatNumber ?? c.taxCode ?? '').trim();
  const email = (c.pec ?? c.email ?? '').trim();
  const missing: ObligorField[] = [];
  if (!taxId) missing.push('taxId');
  if (!email) missing.push('email');
  if (missing.length) return { missing };
  return { name: (c.legalName ?? c.name).trim(), taxId, email };
}

/** Ваучерът под заключване на реда; чужд → null. */
export async function lockVoucher(
  tx: Tx,
  companyId: string,
  id: string,
): Promise<PalletVoucher | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "PalletVoucher" WHERE "id" = ${id}::uuid AND "companyId" = ${companyId}::uuid FOR UPDATE`;
  if (!rows.length) return null;
  return tx.palletVoucher.findUnique({ where: { id } });
}

/** Одит без имейли и данъчни номера: посоката, номерът, видът и броят. */
export async function auditVoucher(
  tx: Tx,
  v: {
    id: string;
    companyId: string;
    direction: string;
    number: string | null;
    palletType: string;
    quantity: number;
    returnedQty: number;
    status: string;
  },
  action: string,
  userId: string,
): Promise<void> {
  await audit(tx, {
    companyId: v.companyId,
    action: `pallet.voucher.${action}`,
    entity: 'PalletVoucher',
    entityId: v.id,
    actorUserId: userId,
    meta: {
      direction: v.direction,
      number: v.number,
      palletType: v.palletType,
      quantity: v.quantity,
      returnedQty: v.returnedQty,
      status: v.status,
    },
  });
}
