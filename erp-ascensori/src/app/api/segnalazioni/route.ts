// Сигнал за повреда от QR стикера в кабината — ПУБЛИЧЕН, без вход
// (docs/spec/chiamate.md, „Сигнал от QR"). Решението на собственика:
// анонимно, телефон по избор.
//
// Какво пази тази врата: капан за ботове (скрито поле, на което ботът не
// научава, че е хванат), лимит по импиант и по източник, никакъв IP в базата,
// никакви вътрешни данни в отговора — само номер и ключ за статуса.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { ErroreHttp } from "@/lib/auth";
import { consenti } from "@/lib/rate-limit";
import { ipClient } from "@/lib/ip-client";
import {
  TIPI_CHIAMATA,
  LIMITI_SEGNALAZIONE,
  chiaviLimiteSegnalazione,
  generaCodicePubblico,
} from "@/lib/chiamate";
import { creaChiamata, avvisaUfficio } from "@/lib/chiamate-db";
import { log, descriviErrore } from "@/lib/log";

const schema = z
  .object({
    matricola: z.string().trim().min(1).max(60),
    tipo: z.enum(TIPI_CHIAMATA),
    descrizione: z.string().trim().max(1000).nullish(),
    telefono: z
      .string()
      .trim()
      .regex(/^\+?[0-9 ()./-]{6,25}$/, "Numero di telefono non valido")
      .nullish()
      .or(z.literal("").transform(() => null)),
    nome: z.string().trim().max(80).nullish(),
    consensoRichiamata: z.boolean().optional(),
    /** Капанът: невидим за човек, попълнен от бот. */
    sito: z.string().max(500).optional(),
  })
  .superRefine((d, ctx) => {
    // При блокиран човек всяка секунда в писане е секунда в кабината.
    if (d.tipo !== "PERSONA_BLOCCATA" && (d.descrizione ?? "").length < 5)
      ctx.addIssue({
        code: "custom",
        path: ["descrizione"],
        message: "Descrivere il problema (almeno 5 caratteri)",
      });
  });

export const POST = gestito(async (req) => {
  const d = await corpoValidato(req, schema);

  // Ботът получава същия отговор като човек — и код, който води до нищо.
  if (d.sito)
    return ok(
      {
        codice: generaCodicePubblico(),
        numero: `CH-${new Date().getFullYear()}-0000`,
      },
      201,
    );

  const trovati = await prisma.impianto.findMany({
    where: { matricola: d.matricola },
    select: { id: true, matricola: true, tenantId: true },
    take: 2,
  });
  // Две фирми на една инсталация с една матрикола: не гадаем чий е сигналът.
  const impianto = trovati.length === 1 ? trovati[0] : null;

  for (const [chiave, limite] of chiaviLimiteSegnalazione(
    ipClient(req.headers),
    impianto?.id ?? null,
  )) {
    if (consenti(chiave, limite, LIMITI_SEGNALAZIONE.finestraMs)) continue;
    // Квотата на АСАНСЬОРА е пълна: живущият не се отказва — вижда отворения
    // сигнал за същия асансьор, а нищо ново не се записва. Иначе спам от
    // няколко места спираше сигналите за асансьора точно когато е спрял.
    if (impianto && chiave.startsWith("segn:imp:")) {
      const aperta = await prisma.chiamata.findFirst({
        where: {
          impiantoId: impianto.id,
          canale: "QR",
          stato: { in: ["NUOVA", "IN_GESTIONE"] },
          codicePubblico: { not: null },
        },
        orderBy: { ricevutaAt: "desc" },
        select: { codicePubblico: true, numero: true },
      });
      if (aperta?.codicePubblico)
        return ok(
          {
            codice: aperta.codicePubblico,
            numero: aperta.numero,
            giaSegnalato: true,
          },
          200,
        );
    }
    throw new ErroreHttp(
      429,
      "Troppe segnalazioni in poco tempo: riprovare più tardi o chiamare l'azienda di manutenzione",
    );
  }

  if (!impianto)
    throw new ErroreHttp(
      404,
      "Impianto non riconosciuto: contattare l'azienda di manutenzione indicata in cabina",
    );

  const codice = generaCodicePubblico();
  // Телефонът и името се пазят САМО със съгласие за обратно обаждане —
  // иначе няма за какво да ни трябват (чл. 5(1)(в) ОРЗД).
  const richiamata = d.consensoRichiamata === true;
  const c = await creaChiamata(impianto.tenantId, {
    canale: "QR",
    tipo: d.tipo,
    impiantoId: impianto.id,
    descrizione: d.descrizione ?? null,
    telefonoChiamante: richiamata ? (d.telefono ?? null) : null,
    nomeChiamante: richiamata ? (d.nome ?? null) : null,
    codicePubblico: codice,
  });
  await avvisaUfficio(
    impianto.tenantId,
    { ...c, tipo: d.tipo },
    impianto.matricola,
  ).catch((e) =>
    log.warn("avviso segnalazione non accodato", descriviErrore(e)),
  );
  return ok({ codice, numero: c.numero }, 201);
});
