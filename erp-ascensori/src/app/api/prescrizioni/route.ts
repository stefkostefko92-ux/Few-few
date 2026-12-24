// Предписанията на органа като работа (docs/spec/prescrizioni.md): отворените
// първи, просрочените най-отгоре. Четене — OPERATORE+, като проверките.

import { prisma } from "@/lib/prisma";
import { ok, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import {
  giorniAllaScadenza,
  puoNuovoOrdine,
  statoPrescrizioni,
} from "@/lib/prescrizioni";
import { ESITI_CON_PRESCRIZIONI } from "@/lib/prescrizioni-db";

/** Таван на реда: при отворени над него списъкът го казва, не мълчи. */
const MASSIMO = 500;

export const GET = gestito(async (req) => {
  const s = await richiedeRuolo("OPERATORE");
  const filtro = new URL(req.url).searchParams.get("stato") ?? "aperte";
  if (filtro !== "aperte" && filtro !== "tutte")
    throw new ErroreHttp(400, "Filtro non valido: usare 'aperte' o 'tutte'");

  const righe = await prisma.verificaImpianto.findMany({
    where: {
      ...filtroTenant(s),
      esito: { in: [...ESITI_CON_PRESCRIZIONI] },
      prescrizioni: { not: null },
      ...(filtro === "aperte" ? { prescrizioniRisolteAt: null } : {}),
    },
    orderBy: [
      { prescrizioniRisolteAt: { sort: "desc", nulls: "first" } },
      { scadenzaPrescrizioni: { sort: "asc", nulls: "last" } },
    ],
    take: MASSIMO + 1,
    select: {
      id: true,
      data: true,
      esito: true,
      numeroVerbale: true,
      organismo: true,
      prescrizioni: true,
      scadenzaPrescrizioni: true,
      prescrizioniRisolteAt: true,
      prescrizioniEsito: true,
      impianto: {
        select: { id: true, matricola: true, indirizzo: true, comune: true },
      },
      ordinePrescrizioni: {
        select: { id: true, numero: true, stato: true },
      },
    },
  });

  const oggi = new Date();
  return ok({
    troncato: righe.length > MASSIMO,
    righe: righe.slice(0, MASSIMO).map((v) => ({
      id: v.id,
      data: v.data,
      esito: v.esito,
      numeroVerbale: v.numeroVerbale,
      organismo: v.organismo,
      prescrizioni: v.prescrizioni,
      scadenza: v.scadenzaPrescrizioni,
      stato: statoPrescrizioni(
        {
          scadenza: v.scadenzaPrescrizioni,
          risolteAt: v.prescrizioniRisolteAt,
        },
        oggi,
      ),
      giorni:
        v.scadenzaPrescrizioni && !v.prescrizioniRisolteAt
          ? giorniAllaScadenza(v.scadenzaPrescrizioni, oggi)
          : null,
      risolteAt: v.prescrizioniRisolteAt,
      esitoChiusura: v.prescrizioniEsito,
      impianto: v.impianto,
      ordine: v.ordinePrescrizioni,
      puoNuovoOrdine: puoNuovoOrdine({
        risolte: Boolean(v.prescrizioniRisolteAt),
        statoOrdine: v.ordinePrescrizioni?.stato ?? null,
      }),
    })),
  });
});
