// Подготовка за периодичната проверка — частта към базата
// (docs/spec/verifica-periodica.md). Чете на пакети за всички импианти в
// списъка (шест заявки, не шест на импиант); решенията са в
// `preparazione-verifica.ts`.

import { prisma } from "@/lib/prisma";
import { problemiConformita } from "@/lib/normativa/verifiche";
import { ESITI_CON_PRESCRIZIONI } from "@/lib/prescrizioni-db";
import {
  CONTROLLI_ART15,
  GIORNI_ORIZZONTE,
  prontezza,
  vociPreparazione,
  type VocePreparazione,
} from "@/lib/preparazione-verifica";

export interface Preparazione {
  impianto: {
    id: string;
    matricola: string;
    indirizzo: string | null;
    comune: string | null;
    organismoNotificato: string | null;
  };
  prossimaVerifica: Date | null;
  voci: VocePreparazione[];
  prontezza: { ok: number; totale: number; pronto: boolean };
}

/** Първият ред на всеки ключ (редовете идват подредени). */
function primoPer<T>(righe: readonly T[], chiave: (r: T) => string | null) {
  const m = new Map<string, T>();
  for (const r of righe) {
    const k = chiave(r);
    if (k && !m.has(k)) m.set(k, r);
  }
  return m;
}

export async function preparazioni(
  filtro: { tenantId: string | null },
  oggi = new Date(),
  impiantoId?: string,
): Promise<Preparazione[]> {
  const orizzonte = new Date(oggi.getTime() + GIORNI_ORIZZONTE * 86_400_000);
  const impianti = await prisma.impianto.findMany({
    where: {
      ...filtro,
      ...(impiantoId
        ? { id: impiantoId }
        : {
            stato: { not: "DISMESSO" },
            prossimaRevisione: { lte: orizzonte },
          }),
    },
    orderBy: { prossimaRevisione: { sort: "asc", nulls: "last" } },
    take: 500,
    select: {
      id: true,
      tipo: true,
      matricola: true,
      indirizzo: true,
      comune: true,
      prossimaRevisione: true,
      matricolaComune: true,
      dataComunicazione: true,
      regime: true,
      organismoNotificato: true,
    },
  });
  if (!impianti.length) return [];
  const ids = impianti.map((i) => i.id);

  const [verifiche, aperte, semestrali, assistenze] = await Promise.all([
    prisma.verificaImpianto.findMany({
      where: { impiantoId: { in: ids } },
      orderBy: { data: "desc" },
      select: { id: true, impiantoId: true, data: true },
    }),
    prisma.verificaImpianto.groupBy({
      by: ["impiantoId"],
      where: {
        impiantoId: { in: ids },
        esito: { in: [...ESITI_CON_PRESCRIZIONI] },
        prescrizioni: { not: null },
        prescrizioniRisolteAt: null,
      },
      _count: true,
    }),
    prisma.rapportino.findMany({
      where: { impiantoId: { in: ids }, tipoIntervento: "VERIFICA_SEMESTRALE" },
      orderBy: { dataOra: "desc" },
      select: {
        impiantoId: true,
        dataOra: true,
        ...Object.fromEntries(CONTROLLI_ART15.map((c) => [c.campo, true])),
      },
    }),
    prisma.ordineLavoro.findMany({
      where: {
        impiantoId: { in: ids },
        scopo: "ASSISTENZA_VERIFICA",
        stato: { not: "ANNULLATO" },
      },
      orderBy: { createdAt: "desc" },
      select: {
        impiantoId: true,
        numero: true,
        dataInizio: true,
        createdAt: true,
      },
    }),
  ]);

  const ultime = primoPer(verifiche, (v) => v.impiantoId);
  const conVerbale = new Set(
    (
      await prisma.allegato.findMany({
        where: {
          entita: "verifiche_impianti",
          entitaId: { in: [...ultime.values()].map((v) => v.id) },
        },
        select: { entitaId: true },
        distinct: ["entitaId"],
      })
    ).map((a) => a.entitaId),
  );
  const perAperte = new Map(aperte.map((a) => [a.impiantoId, a._count]));
  const ultimeSemestrali = primoPer(semestrali, (r) => r.impiantoId);
  const ultimeAssistenze = primoPer(assistenze, (o) => o.impiantoId);

  return impianti.map((i) => {
    const u = ultime.get(i.id);
    const s = ultimeSemestrali.get(i.id) as
      | (Record<string, boolean | null> & { dataOra: Date })
      | undefined;
    const a = ultimeAssistenze.get(i.id);
    // Ординът важи за ПРЕДСТОЯЩАТА проверка: създаден след последната вписана.
    const assistenza = a && (!u || a.createdAt > u.data) ? a : null;
    const voci = vociPreparazione(
      {
        tipoImpianto: i.tipo,
        prossimaVerifica: i.prossimaRevisione,
        conformita: problemiConformita({
          matricolaComune: i.matricolaComune,
          comune: i.comune,
          dataComunicazione: i.dataComunicazione,
          regime: i.regime,
          organismoNotificato: i.organismoNotificato,
        }),
        ultimaVerifica: u
          ? {
              data: u.data,
              conVerbale: conVerbale.has(u.id),
              prescrizioniAperte: perAperte.get(i.id) ?? 0,
            }
          : null,
        ultimaSemestrale: s ? { data: s.dataOra, controlli: s } : null,
        assistenza: assistenza
          ? { numero: assistenza.numero, dataInizio: assistenza.dataInizio }
          : null,
      },
      oggi,
    );
    return {
      impianto: {
        id: i.id,
        matricola: i.matricola,
        indirizzo: i.indirizzo,
        comune: i.comune,
        organismoNotificato: i.organismoNotificato,
      },
      prossimaVerifica: i.prossimaRevisione,
      voci,
      prontezza: prontezza(voci),
    };
  });
}
