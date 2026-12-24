// Нов ордин за отворени предписания (docs/spec/prescrizioni.md, т. 4) — само
// ако няма жив: без свързан или свързаният е анулиран. RESPONSABILE+: това е
// правният статус на уредбата, не работа на техника.

import { prisma } from "@/lib/prisma";
import { ok, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { conNumero, PREFISSI } from "@/lib/numerazione";
import { generaOrdinePrescrizioni, puoNuovoOrdine } from "@/lib/prescrizioni";
import { collegaOrdine, creaOrdinePrescrizioni } from "@/lib/prescrizioni-db";

const CONFLITTO =
  "Le prescrizioni hanno già un ordine di lavoro in corso o sono state eseguite";

export const POST = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const { id } = await ctx.params;

  const v = await prisma.verificaImpianto.findFirst({
    where: { id, ...filtroTenant(s) },
    select: {
      id: true,
      impiantoId: true,
      data: true,
      esito: true,
      numeroVerbale: true,
      prescrizioni: true,
      scadenzaPrescrizioni: true,
      prescrizioniRisolteAt: true,
      ordinePrescrizioni: { select: { stato: true } },
    },
  });
  if (!v) throw new ErroreHttp(404, "Verifica non trovata");
  if (!generaOrdinePrescrizioni(v.esito, v.prescrizioni))
    throw new ErroreHttp(409, "La verifica non ha prescrizioni da eseguire");
  // Проверката отпред спестява номер; истинската пазачка е условието в
  // `collegaOrdine`, вътре в транзакцията.
  if (
    !puoNuovoOrdine({
      risolte: Boolean(v.prescrizioniRisolteAt),
      statoOrdine: v.ordinePrescrizioni?.stato ?? null,
    })
  )
    throw new ErroreHttp(409, CONFLITTO);

  const creato = await conNumero(
    "ordineLavoro",
    PREFISSI.ordineLavoro,
    s.tenantId ?? null,
    (numero) =>
      prisma.$transaction(async (tx) => {
        const o = await creaOrdinePrescrizioni(
          tx,
          s,
          {
            impiantoId: v.impiantoId,
            data: v.data,
            esito: v.esito,
            numeroVerbale: v.numeroVerbale,
            prescrizioni: v.prescrizioni ?? "",
            scadenzaPrescrizioni: v.scadenzaPrescrizioni,
          },
          numero,
        );
        await collegaOrdine(tx, v.id, o.id);
        return o;
      }),
  );
  return ok(creato, 201);
});
