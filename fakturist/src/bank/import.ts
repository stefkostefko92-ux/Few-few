import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { audit } from '../audit.js';
import type { OrgAccess } from '../auth/guards.js';
import { parseXml, XmlError } from '../xml/parse.js';
import { isCamt, readCamt053 } from './camt.js';
import { decodeCsv, readCsv } from './csv.js';
import { BankFormatError, type BankEntry, type BankReadResult } from './entries.js';
import { ReconcileError, requireBankFeature } from './reconcile.js';
import { BANK_RETENTION } from './retention.js';

/**
 * Внасяне на извлечение (SPEC 54): camt.053 или CSV → постъпленията като редове. Повторен импорт и
 * застъпващи се извлечения не дублират — уникален ключ на реда.
 */

/**
 * Ключът на реда: полетата + поредният номер на същите полета в ЕДИН файл — два реални превода с
 * еднакви данни (наем 100 от един наредител в един ден) са два реда, а застъпващото се извлечение пак
 * дава същите ключове и не дублира.
 */
function lineKey(organizationId: string, e: BankEntry, occurrence: number): string {
  return createHash('sha256')
    .update(
      [
        organizationId,
        e.bookingDate,
        e.amountCents.toString(),
        e.currency,
        e.keyRef ?? e.bankRef ?? '',
        e.remittance,
        e.counterpartyIban ?? '',
        String(occurrence),
      ].join('\u0001'),
    )
    .digest('hex');
}

/** Разпознаване по съдържанието: XML → camt.053, иначе CSV. */
export function readStatement(buffer: Buffer): BankReadResult & { format: 'CAMT053' | 'CSV' } {
  const text = decodeCsv(buffer);
  if (text.trimStart().startsWith('<')) {
    let root;
    try {
      root = parseXml(text);
    } catch (error) {
      if (error instanceof XmlError) throw new BankFormatError('xml');
      throw error;
    }
    if (!isCamt(root)) throw new BankFormatError('notCamt');
    return { format: 'CAMT053', ...readCamt053(root) };
  }
  return { format: 'CSV', ...readCsv(text) };
}

export async function importStatement(
  access: OrgAccess,
  actorId: string,
  file: { name: string | null; buffer: Buffer },
): Promise<{ statementId: string; total: number; created: number; skipped: number; old: number }> {
  await requireBankFeature(access);
  const read = readStatement(file.buffer);
  const { format, skipped } = read;
  // Постъпление, по-старо от срока за несвързани редове, не се внася (иначе изтритото би се
  // върнало) — брои се отделно: сумата му е разчетена.
  const oldest = new Date(Date.now() - BANK_RETENTION.unmatchedMs).toISOString().slice(0, 10);
  const entries = read.entries.filter((e) => e.bookingDate >= oldest);
  const old = read.entries.length - entries.length;
  const seen = new Map<string, number>();
  const keyed = entries.map((e) => {
    const base = lineKey(access.organizationId, e, 0);
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    return {
      entry: e,
      key: occurrence === 1 ? base : lineKey(access.organizationId, e, occurrence),
    };
  });
  const sha256 = createHash('sha256').update(file.buffer).digest('hex');
  try {
    return await prisma.$transaction(async (tx) => {
      const statement = await tx.bankStatement.create({
        data: {
          organizationId: access.organizationId,
          format,
          // Името на файла не се пази (минимизация — правен преглед, H1).
          fileName: null,
          sha256,
          lineCount: entries.length,
          newLines: 0,
          createdById: actorId,
        },
        select: { id: true },
      });
      const created = await tx.bankLine.createMany({
        data: keyed.map(({ entry: e, key }) => ({
          organizationId: access.organizationId,
          statementId: statement.id,
          bookingDate: new Date(`${e.bookingDate}T00:00:00Z`),
          amountCents: e.amountCents,
          currency: e.currency,
          counterparty: e.counterparty ?? null,
          counterpartyIban: e.counterpartyIban ?? null,
          remittance: e.remittance,
          bankRef: e.bankRef ?? null,
          uniqueKey: key,
        })),
        skipDuplicates: true,
      });
      await tx.bankStatement.update({
        where: { id: statement.id },
        data: { newLines: created.count },
      });
      await audit(tx, {
        actorId,
        organizationId: access.organizationId,
        action: 'bank.statement.imported',
        targetType: 'BankStatement',
        targetId: statement.id,
        details: { format, total: entries.length, created: created.count, skipped, old },
      });
      return {
        statementId: statement.id,
        total: entries.length,
        created: created.count,
        skipped,
        old,
      };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ReconcileError('duplicate');
    }
    throw error;
  }
}
