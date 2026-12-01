// Актуализация по ISTAT — частта към базата (docs/spec/canoni-istat.md,
// част 2). Смятането е чисто в `istat.ts`; тук — прегледът и прилагането с
// условен запис (CAS): договорът е такъв, какъвто е прочетен, или нищо.

import { prisma } from "@/lib/prisma";
import type { Sessione } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { fromCents, toCents } from "@/lib/totals";
import { CANONE_MASSIMO_CENTS, canoneAdeguato } from "@/lib/istat";

export interface Parametri {
  anno: number;
  variazioneBp: number;
  riferimento: string;
}

const selezione = {
  id: true,
  numero: true,
  oggetto: true,
  stato: true,
  canone: true,
  istatQuota: true,
  istatSoloAumento: true,
  istatUltimoAnno: true,
  istatUltimoRiferimento: true,
} as const;

function calcola(
  c: {
    canone: { toString(): string };
    istatQuota: number | null;
    istatSoloAumento: boolean;
  },
  bp: number,
) {
  const attuale = toCents(c.canone.toString());
  const nuovo = canoneAdeguato(
    attuale,
    bp,
    c.istatQuota ?? 0,
    c.istatSoloAumento,
  );
  return { attuale, nuovo };
}

export async function anteprimaIstat(s: Sessione, p: Parametri) {
  const contratti = await prisma.contratto.findMany({
    where: {
      ...filtroTenant(s),
      istatQuota: { not: null },
      stato: { in: ["ATTIVO", "SOSPESO"] },
    },
    orderBy: { numero: "asc" },
    select: selezione,
  });
  const bozze = await prisma.fattura.groupBy({
    by: ["contrattoId"],
    where: {
      contrattoId: { in: contratti.map((c) => c.id) },
      stato: "BOZZA",
    },
    _count: true,
  });
  const perBozze = new Map(bozze.map((b) => [b.contrattoId, b._count]));
  const righe = contratti
    .filter((c) => c.stato === "ATTIVO")
    .map((c) => {
      const { attuale, nuovo } = calcola(c, p.variazioneBp);
      return {
        id: c.id,
        numero: c.numero,
        oggetto: c.oggetto,
        quota: c.istatQuota,
        soloAumento: c.istatSoloAumento,
        attuale: fromCents(attuale),
        nuovo: fromCents(nuovo),
        differenza: fromCents(nuovo - attuale),
        giaAdeguato: (c.istatUltimoAnno ?? 0) >= p.anno,
        ultimoRiferimento: c.istatUltimoRiferimento,
        oltreMassimo: nuovo > CANONE_MASSIMO_CENTS,
        bozzePrecedenti: perBozze.get(c.id) ?? 0,
      };
    });
  const sospesi = contratti
    .filter((c) => c.stato === "SOSPESO")
    .map((c) => ({ id: c.id, numero: c.numero, oggetto: c.oggetto }));
  return { righe, sospesi };
}

export async function applicaIstat(
  s: Sessione,
  p: Parametri,
  ids: readonly string[],
  lotto: string,
) {
  let aggiornati = 0;
  let invariati = 0;
  const saltati: { id: string; motivo: string }[] = [];
  for (const id of [...new Set(ids)]) {
    const r = await prisma.$transaction(async (tx) => {
      const c = await tx.contratto.findFirst({
        where: { id, ...filtroTenant(s) },
        select: selezione,
      });
      if (!c || c.istatQuota === null) return "senza clausola";
      if (c.stato !== "ATTIVO") return "contratto non attivo";
      if ((c.istatUltimoAnno ?? 0) >= p.anno)
        return `già adeguato per il ${c.istatUltimoAnno}`;
      const { attuale, nuovo } = calcola(c, p.variazioneBp);
      if (nuovo > CANONE_MASSIMO_CENTS) return "canone oltre il massimo";
      // Условен запис: договорът е прочетеният — абонамент, година и клауза —
      // или нищо (клауза, сменена междувременно, не се прилага на сляпо).
      const upd = await tx.contratto.updateMany({
        where: {
          id,
          stato: "ATTIVO",
          canone: c.canone,
          istatUltimoAnno: c.istatUltimoAnno,
          istatQuota: c.istatQuota,
          istatSoloAumento: c.istatSoloAumento,
        },
        data: {
          canone: fromCents(nuovo),
          istatUltimoAnno: p.anno,
          istatUltimoRiferimento: p.riferimento,
          istatUltimoAt: new Date(),
        },
      });
      if (upd.count === 0) return "modificato da un'altra operazione";
      await scriviAudit(
        {
          azione: "UPDATE",
          entita: "contratti",
          entitaId: id,
          dettagli: {
            canone: { da: fromCents(attuale), a: fromCents(nuovo) },
            variazioneBp: p.variazioneBp,
            quota: c.istatQuota,
            soloAumento: c.istatSoloAumento,
            anno: p.anno,
            riferimento: p.riferimento,
            lotto,
          },
          utenteId: s.sub,
          tenantId: s.tenantId,
        },
        tx,
      );
      return nuovo === attuale ? "invariato" : "aggiornato";
    });
    if (r === "aggiornato") aggiornati++;
    else if (r === "invariato") invariati++;
    else saltati.push({ id, motivo: r });
  }
  return { aggiornati, invariati, saltati };
}
