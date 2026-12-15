// Записът на известие от SDI — ЕДНА функция за ръчното вписване
// (`/api/fatture/:id/notifiche`) и за импорта на квитанциите
// (docs/spec/sdi-ricevute.md). Статусът на фактурата се ИЗВЕЖДА от
// известието; одитът е в СЪЩАТА транзакция.

import type { Prisma } from "@prisma/client";
import { ErroreHttp, type Sessione } from "@/lib/auth";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { emettiEvento } from "@/lib/webhook/emetti";
import {
  statoDaNotifica,
  scadenzaRinvio,
  transizioneSdiAmmessa,
  notificaInAnticipo,
  type StatoSdi,
} from "@/lib/fiscale/sdi-stato";

export interface DatiNotificaSdi {
  tipo: "RC" | "NS" | "MC" | "NE" | "DT" | "AT";
  identificativoSdi?: string | null;
  dataOra?: Date | null;
  descrizione?: string | null;
  esito?: string | null;
  errori?: { codice?: string | null; descrizione?: string | null }[] | null;
  nomeFile?: string | null;
}

export interface OpzioniNotifica {
  /** Записва се в одита (напр. „importazione ricevute“). */
  origine?: string;
  /** Импорт: известие „в аванс“ → 409, нищо не се записва (чака реда си). */
  rifiutaInAnticipo?: boolean;
  /** Квитанция за предишно, вече отхвърлено подаване: само факт. */
  soloFatto?: boolean;
}

export async function registraNotificaSdi(
  tx: Prisma.TransactionClient,
  s: Sessione,
  id: string,
  data: DatiNotificaSdi,
  opz: OpzioniNotifica = {},
) {
  const { origine } = opz;
  const nuovo = statoDaNotifica(data.tipo, data.esito ?? undefined);
  const f = await tx.fattura.findFirst({
    where: { id, ...filtroTenant(s) },
    select: {
      id: true,
      numero: true,
      statoSdi: true,
      progressivoInvio: true,
    },
  });
  if (!f) throw new ErroreHttp(404, "Fattura non trovata");

  const da = f.statoSdi as StatoSdi;
  // Известието се вписва ВИНАГИ — то е факт, дошъл отвън. Отхвърляме само
  // безсмислените случаи, в които документът още не е тръгвал.
  if (da === "NON_INVIATA" && data.tipo !== "AT")
    throw new ErroreHttp(
      409,
      "La fattura non risulta trasmessa: registrare prima la trasmissione allo SdI",
    );

  if (opz.rifiutaInAnticipo && !opz.soloFatto && notificaInAnticipo(da, nuovo))
    throw new ErroreHttp(
      409,
      `Ricevuta ${data.tipo} non ancora applicabile alla fattura ${f.numero} (stato SdI: ${da}): importare prima le ricevute precedenti`,
    );

  const dataOra = data.dataOra ?? new Date();
  const notifica = await tx.notificaSdi.create({
    data: {
      fatturaId: id,
      tipo: data.tipo,
      identificativoSdi: data.identificativoSdi ?? undefined,
      dataOra,
      descrizione: data.descrizione ?? undefined,
      errori: data.errori ?? undefined,
      nomeFile: data.nomeFile ?? undefined,
      ...tenantDiCreazione(s),
    },
  });

  // Известие, което не мени съдбата на документа (напр. второ RC), не бива
  // да го връща назад по машината на състоянията.
  const cambia =
    !opz.soloFatto && nuovo !== da && transizioneSdiAmmessa(da, nuovo);
  if (cambia)
    await tx.fattura.update({
      where: { id },
      data: {
        statoSdi: nuovo,
        identificativoSdi:
          data.identificativoSdi ?? f.progressivoInvio ?? undefined,
        // Часовникът тръгва от известието, не от днес.
        scadenzaRinvioSdi:
          nuovo === "SCARTATA" ? scadenzaRinvio(dataOra) : null,
      },
    });

  if (cambia && (nuovo === "SCARTATA" || nuovo === "CONSEGNATA"))
    await emettiEvento(
      nuovo === "SCARTATA" ? "fattura.scartata" : "fattura.consegnata",
      {
        id,
        numero: f.numero,
        statoSdi: nuovo,
        // Кодовете на грешките влизат в известието към счетоводството: без
        // тях получателят знае само че е отказана, но не и защо.
        errori: (data.errori ?? []).map((e) => ({
          codice: e.codice ?? "",
          descrizione: e.descrizione ?? "",
        })),
      },
      s.tenantId ?? null,
      tx,
    );
  const statoSdi = cambia ? nuovo : da;
  await scriviAudit(
    {
      azione: "STATE_CHANGE",
      entita: "fatture",
      entitaId: id,
      dettagli: {
        notificaSdi: data.tipo,
        esito: data.esito ?? null,
        statoSdi,
        ...(origine ? { origine } : {}),
        ...(opz.soloFatto ? { invioPrecedente: true } : {}),
      },
      utenteId: s.sub,
      tenantId: s.tenantId,
    },
    tx,
  );
  return { notifica, statoSdi, cambia, numero: f.numero };
}
