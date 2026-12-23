import type { Prisma } from '@prisma/client';

/** Началото на текста на реда за приспаднат аванс, както го пише `deductAdvance`. */
export const ADVANCE_LINE_PREFIX = 'Приспадане на аванс по фактура №';

/**
 * Същият ред, написан на ръка: без значение от главни букви, интервали, знака „№“ и водещите нули. Един израз
 * за кода и за PostgreSQL — затова буквите и интервалите са изброени, а не с флаг и `\s` (там зависят от
 * базата). „№ 45/2025“ и „№ 45-345“ са номера от друга програма, не нашият № 45; „№ 45/23.12.2026“ е с дата.
 */
const SPACE = `[ \t\n\v\f\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u200b\u2028\u2029\u202f\u205f\u3000\ufeff]`;
const WORDS = 'приспадане на аванс по фактура'
  .split(' ')
  .map((word) => [...word].map((c) => `[${c}${c.toUpperCase()}]`).join(''))
  .join(`${SPACE}+`);
const ADVANCE_LINE = `^${SPACE}*${WORDS}${SPACE}*(?:№|#|[Nn][Oo]?\\.?)?${SPACE}*0*`;
const END = '(?!\\d|[-/]\\d(?!\\d?\\.\\d))';
const NUMBERED = new RegExp(`${ADVANCE_LINE}(\\d{1,10})${END}`);

/** Номерът на авансовата фактура (десет цифри) от текста на ред за приспадане; друг ред — null. */
export function advanceLineNumber(name: string): string | null {
  return NUMBERED.exec(name)?.[1]?.padStart(10, '0') ?? null;
}

/** Кои от номерата са приспаднати като аванс в издаден документ — с едно обхождане, колкото и да са те. */
export async function deductedNumbers(
  tx: Prisma.TransactionClient,
  organizationId: string,
  numbers: string[],
): Promise<Set<string>> {
  if (numbers.length === 0) return new Set();
  const any = numbers.map((number) => number.replace(/^0+(?=\d)/, '')).join('|');
  const deduction = `${ADVANCE_LINE}(${any})${END}`;
  const rows = await tx.$queryRaw<Array<{ name: string }>>`
    SELECT DISTINCT line->>'name' AS "name"
    FROM "Document", jsonb_array_elements("input"->'lines') AS line
    WHERE "organizationId" = ${organizationId} AND "status" = 'ISSUED'
      AND line->>'name' ~ ${deduction}`;
  return new Set(rows.flatMap(({ name }) => advanceLineNumber(name) ?? []));
}

export type Referrer = {
  id: string;
  number: string;
  typeCode: string;
  input: Prisma.JsonValue;
};

/**
 * Издадените документи на фирмата, които сочат към `target` — с коя да е от препратките си (BG-3) или с ред за
 * приспаднат аванс. `Document.precedingId` пази само първата препратка (ревю, 23.12.2026: известие към две
 * фактури не личеше при втората), затова се гледа и самият документ. По номер важат само по-късните: по-ранен
 * документ с този номер сочи фактура от предишна програма. Вика се под заключването на фирмата.
 */
export async function referrers(
  tx: Prisma.TransactionClient,
  organizationId: string,
  target: { id: string; number: string },
  exceptId?: string,
): Promise<Referrer[]> {
  const deduction = `${ADVANCE_LINE}${target.number.replace(/^0+(?=\d)/, '')}${END}`;
  return tx.$queryRaw<Referrer[]>`
    SELECT "id", "number", "typeCode", "input" FROM "Document"
    WHERE "organizationId" = ${organizationId} AND "status" = 'ISSUED'
      AND "id" <> ${target.id} AND "id" <> ${exceptId ?? ''}
      AND ("precedingId" = ${target.id}
        OR ("chainIndex" > (SELECT "chainIndex" FROM "Document" WHERE "id" = ${target.id})
          AND (jsonb_path_exists("input", '$.precedingInvoices[*].number ? (@ == $number)',
                 jsonb_build_object('number', ${target.number}::text))
            OR EXISTS (SELECT 1 FROM jsonb_array_elements("input"->'lines') AS line
                 WHERE line->>'name' ~ ${deduction}))))`;
}
