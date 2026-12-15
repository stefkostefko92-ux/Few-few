// Предписанията от проверката — частта към базата (docs/spec/prescrizioni.md).
// Решенията са чисти в `prescrizioni.ts`; тук — само записите, винаги в
// подадената транзакция.

import type { Prisma } from "@prisma/client";
import { scriviAudit } from "@/lib/audit";
import { emettiEvento } from "@/lib/webhook/emetti";
import { ErroreHttp } from "@/lib/auth";
import {
  descrizioneOrdinePrescrizioni,
  esitoSuperate,
  oggettoOrdinePrescrizioni,
  prioritaOrdinePrescrizioni,
  type EsitoVerifica,
} from "@/lib/prescrizioni";

type Tx = Prisma.TransactionClient;

interface Autore {
  sub: string;
  nome: string;
  tenantId?: string | null;
}

export interface DatiVerifica {
  impiantoId: string;
  data: Date;
  esito: EsitoVerifica;
  numeroVerbale?: string | null;
  prescrizioni: string;
  scadenzaPrescrizioni?: Date | null;
}

/** Изходите, при които предписанията се следят (т. 2). */
export const ESITI_CON_PRESCRIZIONI = ["CON_PRESCRIZIONI", "NEGATIVO"] as const;

/**
 * Т. 2: ордин `EMESSO` за предписанията — със срока като план, с първия
 * активно назначен техник, две редици в хронологията и събитие за webhook.
 * Свързването с проверката е работа на извикващия: при запис тя още не
 * съществува, при нов ордин — връзката се сменя с условие.
 */
export async function creaOrdinePrescrizioni(
  tx: Tx,
  autore: Autore,
  v: DatiVerifica,
  numero: string,
  oggi = new Date(),
): Promise<{ id: string; numero: string }> {
  const assegnato = await tx.assegnazioneTecnico.findFirst({
    where: { impiantoId: v.impiantoId, attiva: true },
    orderBy: { dataInizio: "asc" },
    select: { dipendenteId: true },
  });
  const scadenza = v.scadenzaPrescrizioni ?? null;
  const o = await tx.ordineLavoro.create({
    data: {
      numero,
      stato: "EMESSO",
      priorita: prioritaOrdinePrescrizioni(v.esito, scadenza, oggi),
      oggetto: oggettoOrdinePrescrizioni(v.data, v.numeroVerbale),
      descrizione: descrizioneOrdinePrescrizioni(v.prescrizioni, scadenza),
      dataFine: scadenza ?? undefined,
      impiantoId: v.impiantoId,
      tecnicoId: assegnato?.dipendenteId ?? undefined,
      tenantId: autore.tenantId ?? null,
    },
    select: { id: true, numero: true },
  });
  await tx.storicoStato.create({
    data: { ordineLavoroId: o.id, statoNuovo: "BOZZA", utente: autore.nome },
  });
  await tx.storicoStato.create({
    data: {
      ordineLavoroId: o.id,
      statoPrecedente: "BOZZA",
      statoNuovo: "EMESSO",
      nota: "Prescrizioni dell'organismo",
      utente: autore.nome,
    },
  });
  await scriviAudit(
    {
      azione: "CREATE",
      entita: "ordini_lavoro",
      entitaId: o.id,
      dettagli: { numero: o.numero, origine: "prescrizioni" },
      utenteId: autore.sub,
      tenantId: autore.tenantId ?? null,
    },
    tx,
  );
  await emettiEvento(
    "ordine.creato",
    { id: o.id, numero: o.numero },
    autore.tenantId ?? null,
    tx,
  );
  return o;
}

/**
 * Т. 6: новата проверка покрива отворените предписания на по-старите за
 * същия импиант. Свързаните ордини НЕ се пипат — решава диспечерът.
 */
export async function chiudiSuperate(
  tx: Tx,
  impiantoId: string,
  dataNuova: Date,
): Promise<number> {
  const r = await tx.verificaImpianto.updateMany({
    where: {
      impiantoId,
      data: { lt: dataNuova },
      esito: { in: [...ESITI_CON_PRESCRIZIONI] },
      prescrizioni: { not: null },
      prescrizioniRisolteAt: null,
    },
    data: {
      prescrizioniRisolteAt: dataNuova,
      prescrizioniEsito: esitoSuperate(dataNuova),
    },
  });
  return r.count;
}

/**
 * Свързва нов ордин с проверката — САМО ако предписанията още са отворени и
 * няма жив ордин. Условието е в UPDATE-а: две едновременни натискания дават
 * един ордин, а загубилата транзакция се връща цялата (409).
 */
export async function collegaOrdine(
  tx: Tx,
  verificaId: string,
  ordineId: string,
): Promise<void> {
  const r = await tx.verificaImpianto.updateMany({
    where: {
      id: verificaId,
      prescrizioniRisolteAt: null,
      OR: [
        { ordinePrescrizioniId: null },
        { ordinePrescrizioni: { is: { stato: "ANNULLATO" } } },
      ],
    },
    data: { ordinePrescrizioniId: ordineId },
  });
  if (r.count === 0)
    throw new ErroreHttp(
      409,
      "Le prescrizioni hanno già un ordine di lavoro in corso o sono state eseguite",
    );
}
