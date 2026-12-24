import { decifraChiaveGestionale } from '../auth/chiavi.js';
import { prisma } from '../db.js';

/**
 * Връзката на фирмата с гестионала за „Cerca nel gestionale“ (етап 3, път B): адресът и дешифрираният ключ, или null —
 * без адрес, без ключ или с ключ, който не се дешифрира (сменен INTERVENTI_SEAL_KEY): тогава търсенето го няма.
 */
export async function collegamentoGestionale(
  aziendaId: string,
): Promise<{ url: string; chiave: string } | null> {
  const a = await prisma.azienda.findUnique({
    where: { id: aziendaId },
    select: { urlGestionale: true, chiaveGestionaleEnc: true },
  });
  if (!a?.urlGestionale || !a.chiaveGestionaleEnc) return null;
  const chiave = decifraChiaveGestionale(a.chiaveGestionaleEnc);
  return chiave ? { url: a.urlGestionale, chiave } : null;
}
