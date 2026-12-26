import type { Tx } from '../http/deps.js';

/**
 * Заключва реда на курса до края на транзакцията. Две операции от синхронизацията за един курс (чеклист,
 * показания на таблото) така минават една след друга: втората вижда първата и връща CONFLICT, вместо грешка
 * от уникален индекс или CHECK, която би върнала назад целия пакет. Само в собствената фирма.
 */
export async function lockTrip(tx: Tx, tripId: string, companyId: string): Promise<void> {
  await tx.$executeRaw`SELECT 1 FROM "Trip" WHERE "id" = ${tripId}::uuid AND "companyId" = ${companyId}::uuid FOR UPDATE`;
}
