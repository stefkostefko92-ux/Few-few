// Обиколки по зони за един месец (docs/spec/giri.md). Четене — TECNICO+:
// техникът вижда своята обиколка и тази на колегите (замества ги при болест).

import { prisma } from "@/lib/prisma";
import { ok, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import {
  raggruppaPerZona,
  indirizzoCompleto,
  percorsiMaps,
  type Visita,
} from "@/lib/giri";

/** Отворени: още има какво да се обиколи. */
const STATI_APERTI = [
  "BOZZA",
  "EMESSO",
  "CONFERMATO",
  "IN_LAVORO",
  "SOSPESO",
] as const;

export const GET = gestito(async (req) => {
  const s = await richiedeRuolo("TECNICO");
  const url = new URL(req.url);
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(
    url.searchParams.get("mese") ?? "",
  );
  const oggi = new Date();
  if (url.searchParams.has("mese") && !m)
    throw new ErroreHttp(400, "Mese non valido (AAAA-MM)");
  const anno = m ? Number(m[1]) : oggi.getFullYear();
  const mese = m ? Number(m[2]) - 1 : oggi.getMonth();
  const da = new Date(anno, mese, 1);
  const a = new Date(anno, mese + 1, 1);

  const righe = await prisma.ordineLavoro.findMany({
    where: {
      ...filtroTenant(s),
      stato: { in: [...STATI_APERTI] },
      impiantoId: { not: null },
      dataInizio: { gte: da, lt: a },
    },
    select: {
      id: true,
      numero: true,
      oggetto: true,
      stato: true,
      priorita: true,
      dataInizio: true,
      tecnicoId: true,
      tecnico: { select: { nome: true, cognome: true } },
      impianto: {
        select: {
          matricola: true,
          comune: true,
          indirizzo: true,
          condominio: { select: { indirizzo: true, citta: true, cap: true } },
        },
      },
    },
    orderBy: { dataInizio: "asc" },
    take: 2000,
  });

  const visite = righe.map((o) => ({
    id: o.id,
    numero: o.numero,
    data: o.dataInizio!,
    tecnicoId: o.tecnicoId,
    matricola: o.impianto?.matricola ?? null,
    comune: o.impianto?.comune ?? null,
    indirizzo: o.impianto?.indirizzo ?? null,
    condominio: o.impianto?.condominio ?? null,
  })) satisfies Visita[];
  const extra = new Map(righe.map((o) => [o.id, o]));

  const zone = raggruppaPerZona(visite).map((z) => ({
    zona: z.zona,
    daAssegnare: z.daAssegnare,
    percorsi: percorsiMaps(
      z.visite.map(indirizzoCompleto).filter((x): x is string => Boolean(x)),
    ),
    visite: z.visite.map((v) => {
      const o = extra.get(v.id)!;
      return {
        id: v.id,
        numero: v.numero,
        oggetto: o.oggetto,
        stato: o.stato,
        priorita: o.priorita,
        data: v.data,
        matricola: v.matricola,
        indirizzo: indirizzoCompleto(v),
        tecnicoId: v.tecnicoId,
        tecnico: o.tecnico ? `${o.tecnico.nome} ${o.tecnico.cognome}` : null,
      };
    }),
  }));
  return ok({ mese: `${anno}-${String(mese + 1).padStart(2, "0")}`, zone });
});
