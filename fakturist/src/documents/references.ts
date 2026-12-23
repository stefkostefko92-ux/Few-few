import type { Prisma } from '@prisma/client';

/** Началото на текста на реда за приспаднат аванс — по него се познава и шаблонът на повтаряща се фактура. */
export const ADVANCE_LINE_PREFIX = 'Приспадане на аванс по фактура №';

export type Referrer = {
  id: string;
  typeCode: string;
  input: Prisma.JsonValue;
  taxExclusiveCents: bigint;
};

/**
 * Издадените документи на фирмата, които сочат към `target` — с коя да е от препратките си (BG-3) или с ред за
 * приспаднат аванс. `Document.precedingId` пази само първата препратка (ревю, 23.12.2026: известие към две
 * фактури не личеше при втората), затова се гледа и самият документ. Вика се под заключването на фирмата.
 */
export async function referrers(
  tx: Prisma.TransactionClient,
  organizationId: string,
  target: { id: string; number: string },
  exceptId?: string,
): Promise<Referrer[]> {
  return tx.$queryRaw<Referrer[]>`
    SELECT "id", "typeCode", "input", "taxExclusiveCents" FROM "Document"
    WHERE "organizationId" = ${organizationId} AND "status" = 'ISSUED'
      AND "id" <> ${target.id} AND "id" <> ${exceptId ?? ''}
      AND ("precedingId" = ${target.id}
        OR jsonb_path_exists("input", '$.precedingInvoices[*].number ? (@ == $number)',
             jsonb_build_object('number', ${target.number}::text))
        OR jsonb_path_exists("input", '$.lines[*].name ? (@ starts with $line)',
             jsonb_build_object('line', ${`${ADVANCE_LINE_PREFIX} ${target.number}`}::text)))`;
}
