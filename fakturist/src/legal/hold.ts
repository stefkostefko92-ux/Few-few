import { prisma } from '../db.js';
import { audit } from '../audit.js';

/**
 * Задържане при започнало производство (политиката за поверителност, „Проверка на фирмата“: „ако дотогава е
 * започнало производство — до приключването му“; Правният Разбирач, 16.12.2026). Включва и маха го само
 * мастърът (2FA и основание — `src/routes/admin-hold.ts`); докато е включено, `purgeVerificationRecords` и
 * `purgeLegalRecords` подминават фирмата. Работи и за изтрита фирма (надгробието остава).
 */
export class LegalHoldError extends Error {
  constructor(public readonly code: 'note' | 'notFound') {
    super(code);
  }
}

const cleanHoldNote = (note: string) => note.replace(/\s+/g, ' ').trim();

/** Основанието: от 10 до 500 знака. */
export function isHoldNote(note: string): boolean {
  const { length } = cleanHoldNote(note);
  return length >= 10 && length <= 500;
}

export async function setLegalHold(input: {
  organizationId: string;
  actorId: string;
  on: boolean;
  note: string;
}): Promise<void> {
  const note = cleanHoldNote(input.note);
  if (!isHoldNote(note)) throw new LegalHoldError('note');
  await prisma.$transaction(async (tx) => {
    const updated = await tx.organization.updateMany({
      where: { id: input.organizationId },
      data: input.on
        ? { legalHoldSince: new Date(), legalHoldNote: note }
        : { legalHoldSince: null, legalHoldNote: null },
    });
    if (updated.count !== 1) throw new LegalHoldError('notFound');
    await audit(tx, {
      actorId: input.actorId,
      organizationId: input.organizationId,
      action: input.on ? 'legal.hold.on' : 'legal.hold.off',
      targetType: 'Organization',
      targetId: input.organizationId,
      details: { note },
    });
  });
}

/** Условието за триенията по 5-годишния срок: изтрита преди `before` и без задържане. */
export const purgeableDeletedOrg = (before: Date) => ({
  deletedAt: { lt: before },
  legalHoldSince: null,
});
