// Публичният статус на сигнал от QR: само етап, номер, вид и часове. Без
// имена на служители, без телефон, без адрес, без вътрешни ключове.

import { prisma } from "@/lib/prisma";
import { ok, gestito } from "@/lib/api";
import { ErroreHttp } from "@/lib/auth";
import { statoPubblico, ETICHETTA_STATO_PUBBLICO } from "@/lib/chiamate";
import { TIPO_CHIAMATA_LABEL, etichetta } from "@/lib/enum-labels";

export const GET = gestito(async (_req, ctx) => {
  const { codice } = await ctx.params;
  const c = /^[A-Za-z0-9_-]{22}$/.test(codice)
    ? await prisma.chiamata.findUnique({
        where: { codicePubblico: codice },
        select: {
          numero: true,
          tipo: true,
          stato: true,
          ricevutaAt: true,
          chiusaAt: true,
          ordineLavoro: {
            select: { stato: true, arrivoAt: true, ripristinoAt: true },
          },
        },
      })
    : null;
  if (!c) throw new ErroreHttp(404, "Segnalazione non trovata");
  const stato = statoPubblico(c.stato, c.ordineLavoro?.stato ?? null);
  return ok({
    numero: c.numero,
    tipo: c.tipo,
    tipoEtichetta: etichetta(TIPO_CHIAMATA_LABEL, c.tipo),
    stato,
    statoEtichetta: ETICHETTA_STATO_PUBBLICO[stato],
    ricevutaAt: c.ricevutaAt,
    tecnicoSulPostoAt: c.ordineLavoro?.arrivoAt ?? null,
    ripristinoAt: c.ordineLavoro?.ripristinoAt ?? null,
    chiusaAt: c.chiusaAt,
  });
});
