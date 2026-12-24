// Импорт на квитанциите от SDI (docs/spec/sdi-ricevute.md): разпознаване
// (`ricevute.ts`, чисто), фактурата по името на файла — само във фирмата,
// записът — през ЕДНАТА функция с ръчното вписване. Идемпотентно.

import { prisma } from "@/lib/prisma";
import { ErroreHttp, type Sessione } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { log, descriviErrore } from "@/lib/log";
import {
  leggiRicevutaSdi,
  ordinaPerImport,
  progressivoDaNomeFile,
  riguardaInvioPrecedente,
  type RicevutaSdi,
} from "@/lib/sdi/ricevute";
import { registraNotificaSdi } from "@/lib/sdi/notifiche-db";

export type EsitoImport =
  | { file: string; esito: "importata"; numero: string; statoSdi: string }
  | { file: string; esito: "gia_importata"; numero: string }
  | { file: string; esito: "scartata"; motivo: string };

/** Квитанциите, които доказват, че файлът е стигнал до SDI. */
const PROVA_DI_INVIO = new Set(["RC", "NS", "MC", "AT"]);

/**
 * Една квитанция в своя транзакция, под ключалката на фактурата.
 *
 * - Дубликат = същата фактура + вид + `IdentificativoSdI` (не името на
 *   качения файл: „…_NS_001 (1).xml“ от браузъра е същата квитанция).
 * - Фактура в `GENERATA`: квитанцията от SDI Е доказателството за подаването
 *   — `INVIATA` с датата, на която SDI е получила файла, после известието.
 *   Иначе квитанцията се вписваше без смяна и блокираше повторния импорт.
 * - Квитанция за подаване, отхвърлено преди преиздаването → само факт.
 * - Известие „в аванс“ (NE преди RC) → 409, транзакцията се отменя.
 */
async function importaUna(
  s: Sessione,
  f: { id: string; numero: string },
  r: RicevutaSdi,
  nomeFile: string,
): Promise<EsitoImport> {
  const fatto = await prisma.$transaction(async (tx) => {
    // Една и съща квитанция два пъти едновременно: втората чака и вижда
    // първата.
    await tx.$executeRaw`SELECT 1 FROM "fatture" WHERE "id" = ${f.id}::uuid FOR UPDATE`;
    const gia = await tx.notificaSdi.findFirst({
      where: {
        fatturaId: f.id,
        tipo: r.tipo,
        identificativoSdi: r.identificativoSdi,
      },
      select: { id: true },
    });
    if (gia) return null;
    const ora = await tx.fattura.findUniqueOrThrow({
      where: { id: f.id },
      select: { statoSdi: true },
    });
    const scarto = await tx.notificaSdi.findFirst({
      where: { fatturaId: f.id, tipo: "NS" },
      orderBy: { dataOra: "desc" },
      select: { dataOra: true },
    });
    const precedente = riguardaInvioPrecedente(
      r,
      scarto?.dataOra ?? null,
      ora.statoSdi,
    );
    if (
      !precedente &&
      ora.statoSdi === "GENERATA" &&
      PROVA_DI_INVIO.has(r.tipo)
    ) {
      const quando = r.ricezione ?? r.dataOra ?? new Date();
      await tx.fattura.update({
        where: { id: f.id },
        data: { statoSdi: "INVIATA", dataInvioSdi: quando },
      });
      await scriviAudit(
        {
          azione: "STATE_CHANGE",
          entita: "fatture",
          entitaId: f.id,
          dettagli: {
            valori: { statoSdi: { da: "GENERATA", a: "INVIATA" } },
            origine: "importazione ricevute",
            prova: r.tipo,
            identificativoSdi: r.identificativoSdi,
          },
          utenteId: s.sub,
          tenantId: s.tenantId,
        },
        tx,
      );
    }
    return registraNotificaSdi(
      tx,
      s,
      f.id,
      {
        tipo: r.tipo,
        identificativoSdi: r.identificativoSdi,
        dataOra: r.dataOra,
        descrizione: r.descrizione,
        esito: r.esito,
        errori: r.errori,
        nomeFile,
      },
      {
        origine: "importazione ricevute",
        rifiutaInAnticipo: true,
        soloFatto: precedente,
      },
    );
  });
  return fatto
    ? {
        file: nomeFile,
        esito: "importata",
        numero: f.numero,
        statoSdi: fatto.statoSdi,
      }
    : { file: nomeFile, esito: "gia_importata", numero: f.numero };
}

export async function importaRicevute(
  s: Sessione,
  files: readonly { nome: string; contenuto: string }[],
): Promise<EsitoImport[]> {
  const az = await prisma.datiAzienda.findFirst({
    where: { tenantId: s.tenantId ?? null },
    select: { partitaIva: true },
  });
  const piva = az?.partitaIva ?? "";
  const esiti: EsitoImport[] = new Array(files.length);
  const lette: { i: number; r: RicevutaSdi }[] = [];
  files.forEach((file, i) => {
    const l = leggiRicevutaSdi(file.contenuto);
    if (l.ok) lette.push({ i, r: l.ricevuta });
    else esiti[i] = { file: file.nome, esito: "scartata", motivo: l.motivo };
  });
  // Редът: подаването преди изхода от получателя (RC преди NE), по дата.
  // Отговорът остава по реда на файловете.
  for (const { i, r } of ordinaPerImport(lette)) {
    const nome = files[i].nome;
    const prog = piva ? progressivoDaNomeFile(r.nomeFile, piva) : null;
    const f = prog
      ? await prisma.fattura.findFirst({
          where: { progressivoInvio: prog, ...filtroTenant(s) },
          select: { id: true, numero: true },
        })
      : null;
    if (!f) {
      esiti[i] = {
        file: nome,
        esito: "scartata",
        motivo: `Fattura non trovata per ${r.nomeFile}`,
      };
      continue;
    }
    try {
      esiti[i] = await importaUna(s, f, r, nome);
    } catch (e) {
      if (e instanceof ErroreHttp && e.status < 500)
        esiti[i] = { file: nome, esito: "scartata", motivo: e.message };
      else {
        // Неочаквано (напр. deadlock): записаните дотук остават и се казват;
        // повторът е безопасен — импортът е идемпотентен.
        log.error("importazione ricevute SdI", descriviErrore(e));
        esiti[i] = {
          file: nome,
          esito: "scartata",
          motivo: "Errore interno: riprovare l'importazione",
        };
      }
    }
  }
  return esiti;
}
