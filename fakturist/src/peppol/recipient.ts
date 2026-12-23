import { prisma } from '../db.js';
import { errorMessage, logger } from '../logger.js';
import { accessPoint, peppolAllowed } from './settings.js';

/** Човек чака отговора: бавен доставчик не държи издаването. */
const CHECK_MS = 5_000;

/**
 * Получателят със сигурност не може да получава през Peppol (SPEC 58) — проверката е преди опашката и
 * преди транзакцията на издаването. Неясен отговор, срив или бавен доставчик не спират изпращането. Без
 * действаща регистрация нищо не се пита — отказът с причината е при опашката.
 */
export async function recipientUnreachable(input: {
  organizationId: string;
  receiverPartyId: string;
}): Promise<boolean> {
  const participant = await prisma.peppolParticipant.findUnique({
    where: { organizationId: input.organizationId },
    select: { partyId: true, status: true },
  });
  if (participant?.status !== 'ACTIVE' || !(await peppolAllowed(input.organizationId)))
    return false;
  const ap = await accessPoint();
  if (!ap) return false;
  let timer: NodeJS.Timeout | undefined;
  try {
    const verdict = await Promise.race([
      ap.canReceive({
        senderPartyId: participant.partyId,
        receiverPartyId: input.receiverPartyId,
      }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), CHECK_MS);
      }),
    ]);
    return verdict === false;
  } catch (error) {
    logger.warn({ err: errorMessage(error) }, 'Peppol: получателят не е проверен — изпраща се');
    return false;
  } finally {
    clearTimeout(timer);
  }
}
