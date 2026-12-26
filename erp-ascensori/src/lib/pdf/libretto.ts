// „Libretto d'impianto“ — досието на един асансьор.
//
// Това е документът, който контролният орган иска: цялата история на уредбата
// на едно място. Дотук тя беше разпръсната из четири таблици и се събираше на
// ръка — при проверка това значи часове ровене и пропуснат запис.
//
// Не е задължителен по закон в този вид (D.P.R. 162/1999 не предписва образец),
// но съдържа точно това, което законът иска да е доказуемо: самоличността на
// уредбата, съобщението до Общината, периодичните проверки и извършената
// поддръжка. Затова документът го КАЗВА за себе си — да минава за официален
// образец би било по-лошо от липсата му.

import { prisma } from "@/lib/prisma";
import { datiStampa } from "@/lib/pdf/carica";
import type { DatiLibretto } from "@/lib/pdf/libretto-pdf";
import { CONTROLLI_ART15, problemiConformita } from "@/lib/normativa/verifiche";

// Рисуването е чисто и живее отделно — тества се без база.
export { generaLibretto, type DatiLibretto } from "@/lib/pdf/libretto-pdf";

/** Събира досието от базата. Филтърът по фирма НЕ е по избор. */
export async function caricaLibretto(
  id: string,
  tenantId: string | null,
): Promise<DatiLibretto | null> {
  const i = await prisma.impianto.findFirst({
    where: { id, tenantId },
    include: {
      condominio: true,
      amministratore: true,
      // ВТОРА ЛИНИЯ: и връзките се филтрират по фирмата. Досието отива при
      // контролния орган — чужд отчет в него (вписан през подменен
      // `impiantoId`) е невярна декларация на името на тази фирма.
      verifiche: { where: { tenantId }, orderBy: { data: "desc" } },
      rapportini: {
        where: { tenantId },
        orderBy: { dataOra: "desc" },
        // Досието е за преглед, не архив: последните две години покриват
        // двугодишния цикъл на проверката, а по-старото се вади от списъка.
        take: 100,
        include: { tecnico: { select: { nome: true, cognome: true } } },
      },
    },
  });
  if (!i) return null;

  return {
    ...(await datiStampa(tenantId)),
    impianto: {
      matricola: i.matricola,
      matricolaComune: i.matricolaComune,
      comune: i.comune,
      dataComunicazione: i.dataComunicazione,
      tipo: i.tipo,
      regime: i.regime,
      marca: i.marca,
      modello: i.modello,
      anno: i.anno,
      portata: i.portata,
      persone: i.persone,
      velocita: i.velocita?.toString() ?? null,
      fermate: i.fermate,
      stato: i.stato,
      indirizzo: i.indirizzo,
      piano: i.piano,
      dataInstallazione: i.dataInstallazione,
      organismoNotificato: i.organismoNotificato,
      manutentoreDal: i.manutentoreDal,
      prossimaRevisione: i.prossimaRevisione,
      condominio: i.condominio
        ? {
            nome: i.condominio.nome,
            codiceFiscale: i.condominio.codiceFiscale,
            indirizzo: `${i.condominio.indirizzo}, ${i.condominio.citta}`,
          }
        : null,
      amministratore: i.amministratore
        ? {
            denominazione:
              i.amministratore.ragioneSociale ??
              `${i.amministratore.nome} ${i.amministratore.cognome ?? ""}`.trim(),
            telefono: i.amministratore.telefono,
          }
        : null,
    },
    verifiche: i.verifiche.map((v) => ({
      data: v.data,
      tipo: v.tipo,
      esito: v.esito,
      organismo: v.organismo,
      numeroVerbale: v.numeroVerbale,
      prescrizioni: v.prescrizioni,
    })),
    interventi: i.rapportini.map((r) => ({
      numero: r.numero,
      dataOra: r.dataOra,
      tipoIntervento: r.tipoIntervento,
      descrizione: r.descrizione,
      esito: r.esito,
      tecnico: r.tecnico ? `${r.tecnico.nome} ${r.tecnico.cognome}` : null,
      firmatoAt: r.firmatoAt,
      controlli: Object.fromEntries(
        CONTROLLI_ART15.map((c) => [
          c.campo,
          (r as unknown as Record<string, boolean | null>)[c.campo] ?? null,
        ]),
      ),
    })),
    problemi: problemiConformita({
      matricolaComune: i.matricolaComune,
      comune: i.comune,
      dataComunicazione: i.dataComunicazione,
      regime: i.regime,
      organismoNotificato: i.organismoNotificato,
    }),
    generatoIl: new Date(),
  };
}
