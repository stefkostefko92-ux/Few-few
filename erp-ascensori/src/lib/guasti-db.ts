// Чести повреди — частта към базата (docs/spec/guasti-ricorrenti.md). Чете
// само прозореца от 90 дни; решенията са чисти в `guasti.ts`.

import { prisma } from "@/lib/prisma";
import {
  GIORNI_FINESTRA,
  analizzaGuasti,
  eventiDaChiamate,
  eventiDaRapportini,
  type SegnaleGuasti,
} from "@/lib/guasti";

export async function segnaliGuasti(
  filtro: { tenantId: string | null },
  oggi = new Date(),
  impiantoId?: string,
): Promise<SegnaleGuasti[]> {
  const da = new Date(oggi.getTime() - GIORNI_FINESTRA * 86_400_000);
  const [chiamate, rapportini] = await Promise.all([
    prisma.chiamata.findMany({
      where: {
        ...filtro,
        ricevutaAt: { gte: da },
        impiantoId: impiantoId ?? { not: null },
      },
      select: {
        impiantoId: true,
        ricevutaAt: true,
        tipo: true,
        stato: true,
        numero: true,
      },
    }),
    prisma.rapportino.findMany({
      where: {
        ...filtro,
        dataOra: { gte: da },
        tipoIntervento: { in: ["RIPARAZIONE", "EMERGENZA", "SOCCORSO"] },
        ...(impiantoId
          ? {
              OR: [
                { impiantoId },
                { impiantoId: null, ordineLavoro: { is: { impiantoId } } },
              ],
            }
          : {}),
      },
      select: {
        impiantoId: true,
        dataOra: true,
        tipoIntervento: true,
        ordineLavoroId: true,
        ordineLavoro: {
          select: {
            numero: true,
            impiantoId: true,
            chiamata: { select: { id: true } },
          },
        },
      },
    }),
  ]);
  // Ордин, роден от повикване, е броен през повикването — каквато и да е
  // датата му: и повикване отпреди прозореца не прави рапорта нова повреда.
  const daChiamata = new Set(
    rapportini
      .filter((r) => r.ordineLavoro.chiamata)
      .map((r) => r.ordineLavoroId),
  );
  return analizzaGuasti(
    [
      ...eventiDaChiamate(chiamate),
      ...eventiDaRapportini(
        rapportini.map((r) => ({
          impiantoId: r.impiantoId ?? r.ordineLavoro.impiantoId,
          dataOra: r.dataOra,
          tipoIntervento: r.tipoIntervento,
          ordineLavoroId: r.ordineLavoroId,
          numeroOrdine: r.ordineLavoro.numero,
        })),
        daChiamata,
      ),
    ],
    oggi,
  );
}
