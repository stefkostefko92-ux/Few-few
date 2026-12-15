import type { Tx } from '../http/deps.js';

/**
 * Курсът приключва, когато в него няма чакаща спирка (инв. 54): след последното приключване от телефона и след
 * махането на чакащата „Rientro in sede“, ако тя е била последната (инв. 89). Курс без спирки не приключва.
 * Без версия: това не е промяна, която телефонът трябва да изтегли.
 */
export async function completeIfDone(tx: Tx, tripId: string): Promise<void> {
  const [total, pending] = [
    await tx.stop.count({ where: { tripId } }),
    await tx.stop.count({ where: { tripId, status: 'PENDING' } }),
  ];
  if (total === 0 || pending > 0) return;
  await tx.trip.updateMany({
    where: { id: tripId, status: { in: ['PLANNED', 'IN_PROGRESS'] } },
    data: { status: 'COMPLETED' },
  });
}
