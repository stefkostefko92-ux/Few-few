// Файлът FatturaPA — ЕДИН път за единичното сваляне (`/api/fatture/:id/xml`)
// и за пакета (docs/spec/sdi-ricevute.md): същите проверки, същото
// замразяване на прогресивния код, същият запис в одита.

import { prisma } from "@/lib/prisma";
import type { Sessione } from "@/lib/auth";
import { scriviAudit } from "@/lib/audit";
import { fatturaPerSdi, prossimoProgressivo } from "@/lib/sdi/carica";
import {
  controllaPerSdi,
  xmlFatturaPa,
  nomeFileSdi,
} from "@/lib/sdi/fatturapa";
import { transizioneSdiAmmessa, type StatoSdi } from "@/lib/fiscale/sdi-stato";

export const MSG_STORNATA =
  "Fattura stornata mai trasmessa: la nota di credito (TD04) è un documento a sé, con un proprio numero, da emettere tramite il proprio intermediario.";

/** Фактурата и какво ѝ липсва — без запис. */
export async function verificaFileSdi(s: Sessione, id: string) {
  const f = await fatturaPerSdi(id, s.tenantId ?? null);
  if (!f) return null;
  const stato = await prisma.fattura.findFirst({
    where: { id, tenantId: s.tenantId ?? null },
    select: { stato: true, progressivoInvio: true, numero: true },
  });
  // Сторнирана и НИКОГА неподавана: файлът би бил ново издаване на
  // анулиран документ. Подаденият се тегли пак — „както е издаден" (TD01).
  const stornata = stato?.stato === "STORNATA" && !stato.progressivoInvio;
  const controllo = controllaPerSdi(f);
  // Черновата не се изнася — и проверката го казва, за да изключи бутона,
  // вместо файлът да излезе и номерът да се изразходва.
  const problemi =
    stato?.stato === "BOZZA"
      ? [
          "Fattura in bozza: va emessa prima di generare il file per lo SdI.",
          ...controllo.problemi,
        ]
      : controllo.problemi;
  return {
    f,
    numero: stato?.numero ?? "",
    stornata,
    problemi,
    avvisi: controllo.avvisi,
  };
}

/**
 * Файлът на годна фактура. Прогресивният код се тегли ВЕДНЪЖ и остава върху
 * документа: преиздаването след отказ носи същото име на файл.
 */
export async function generaFileSdi(
  s: Sessione,
  id: string,
  f: NonNullable<Awaited<ReturnType<typeof fatturaPerSdi>>>,
  lotto?: string,
): Promise<{ nomeFile: string; xml: string }> {
  const progressivo =
    f.progressivoInvio ||
    (await prisma.$transaction(async (tx) => {
      const attuale = await tx.fattura.findUniqueOrThrow({
        where: { id },
        select: { progressivoInvio: true, statoSdi: true },
      });
      // Второ четене вътре в транзакцията: между проверката и тук друга
      // заявка може вече да е замразила кода.
      if (attuale.progressivoInvio) return attuale.progressivoInvio;
      const nuovo = await prossimoProgressivo(s.tenantId ?? null, tx);
      const da = attuale.statoSdi as StatoSdi;
      await tx.fattura.update({
        where: { id },
        data: {
          progressivoInvio: nuovo,
          // Само когато преходът е позволен: вече доставен документ не се
          // връща в „генериран" от повторно сваляне на файла.
          ...(transizioneSdiAmmessa(da, "GENERATA")
            ? { statoSdi: "GENERATA" as const }
            : {}),
        },
      });
      return nuovo;
    }));

  const nomeFile = nomeFileSdi(f.azienda.partitaIva ?? "", progressivo);
  // Изнасянето на фискален документ е събитие: то предхожда подаването и е
  // единствената следа, ако после възникне спор кога е изготвен файлът.
  await scriviAudit({
    azione: "STATE_CHANGE",
    entita: "fatture",
    entitaId: id,
    dettagli: {
      esportazione: "SDI",
      file: nomeFile,
      ...(lotto ? { pacchetto: lotto } : {}),
    },
    utenteId: s.sub,
    tenantId: s.tenantId,
  });
  return {
    nomeFile,
    xml: xmlFatturaPa({ ...f, progressivoInvio: progressivo }),
  };
}
