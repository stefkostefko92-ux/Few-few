// Импорт на квитанциите от SDI (docs/spec/sdi-ricevute.md): разпознаване
// (`ricevute.ts`, чисто), фактурата по името на файла — само във фирмата,
// записът — през ЕДНАТА функция с ръчното вписване. Идемпотентно.

import { prisma } from "@/lib/prisma";
import { ErroreHttp, type Sessione } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { leggiRicevutaSdi, progressivoDaNomeFile } from "@/lib/sdi/ricevute";
import { registraNotificaSdi } from "@/lib/sdi/notifiche-db";

export type EsitoImport =
  | { file: string; esito: "importata"; numero: string; statoSdi: string }
  | { file: string; esito: "gia_importata"; numero: string }
  | { file: string; esito: "scartata"; motivo: string };

export async function importaRicevute(
  s: Sessione,
  files: readonly { nome: string; contenuto: string }[],
): Promise<EsitoImport[]> {
  const az = await prisma.datiAzienda.findFirst({
    where: { tenantId: s.tenantId ?? null },
    select: { partitaIva: true },
  });
  const piva = az?.partitaIva ?? "";
  const esiti: EsitoImport[] = [];
  for (const file of files) {
    const l = leggiRicevutaSdi(file.contenuto);
    if (!l.ok) {
      esiti.push({ file: file.nome, esito: "scartata", motivo: l.motivo });
      continue;
    }
    const r = l.ricevuta;
    const prog = piva ? progressivoDaNomeFile(r.nomeFile, piva) : null;
    const f = prog
      ? await prisma.fattura.findFirst({
          where: { progressivoInvio: prog, ...filtroTenant(s) },
          select: { id: true, numero: true },
        })
      : null;
    if (!f) {
      esiti.push({
        file: file.nome,
        esito: "scartata",
        motivo: `Fattura non trovata per ${r.nomeFile}`,
      });
      continue;
    }
    try {
      const fatto = await prisma.$transaction(async (tx) => {
        // Една и съща квитанция два пъти едновременно: втората чака и вижда
        // първата.
        await tx.$executeRaw`SELECT 1 FROM "fatture" WHERE "id" = ${f.id}::uuid FOR UPDATE`;
        const gia = await tx.notificaSdi.findFirst({
          where: {
            fatturaId: f.id,
            tipo: r.tipo,
            identificativoSdi: r.identificativoSdi,
            nomeFile: file.nome,
          },
          select: { id: true },
        });
        if (gia) return null;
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
            nomeFile: file.nome,
          },
          "importazione ricevute",
        );
      });
      esiti.push(
        fatto
          ? {
              file: file.nome,
              esito: "importata",
              numero: f.numero,
              statoSdi: fatto.statoSdi,
            }
          : { file: file.nome, esito: "gia_importata", numero: f.numero },
      );
    } catch (e) {
      if (e instanceof ErroreHttp && e.status < 500)
        esiti.push({ file: file.nome, esito: "scartata", motivo: e.message });
      else throw e;
    }
  }
  return esiti;
}
