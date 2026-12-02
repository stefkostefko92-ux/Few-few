// Отчети за намесата по един ордин: списък + създаване.
//
// Създава го ТЕХНИКЪТ на място, затова прагът е TECNICO, а не OPERATORE:
// това е неговият документ и неговите часове.

import { prisma } from "@/lib/prisma";
import { verificaRiferimenti } from "@/lib/riferimenti";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { dettagliCreazione } from "@/lib/audit-dettagli";
import { conNumero } from "@/lib/numerazione";
import { z } from "zod";
import { rapportinoSchema } from "@/lib/entities";
import {
  CONTROLLI_ART15,
  richiedeFermo,
  valutaControlli,
  problemiRapportino,
} from "@/lib/normativa/verifiche";

const include = {
  tecnico: { select: { nome: true, cognome: true } },
};

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const righe = await prisma.rapportino.findMany({
    where: { ordineLavoroId: id, ...filtroTenant(s) },
    include,
    orderBy: { dataOra: "desc" },
  });
  return ok({ righe, totale: righe.length });
});

/**
 * Ключът от телефона (docs/spec/rapportino-offline.md) — само при създаване:
 * в `rapportinoSchema` нямаше да има място, защото с него се и ПРОМЕНЯ.
 */
const schemaCreazione = rapportinoSchema.extend({
  chiaveClient: z.string().uuid("Chiave del dispositivo non valida").nullish(),
});

/** Вече записан рапорт със същия ключ: 200 със същия, или 409 при чужда фирма. */
async function giaRicevuto(chiaveClient: string, tenantId: string | null) {
  const r = await prisma.rapportino.findUnique({
    where: { chiaveClient },
    include,
  });
  if (!r) return null;
  if ((r.tenantId ?? null) !== tenantId)
    throw new ErroreHttp(409, "Chiave del dispositivo già usata");
  return ok({ ...r, replay: true }, 200);
}

export const POST = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const { chiaveClient, lavori, ...data } = await corpoValidato(
    req,
    schemaCreazione,
  );
  await verificaRiferimenti(s, data);

  // Повторното подаване от опашката: отговорът на първото се е загубил по
  // пътя, записът — не. Връщаме записания, не правим втори.
  if (chiaveClient) {
    const gia = await giaRicevuto(chiaveClient, s.tenantId ?? null);
    if (gia) return gia;
  }

  // Ордин на друга фирма не приема отчети.
  const ordine = await prisma.ordineLavoro.findFirst({
    where: { id, ...filtroTenant(s) },
    select: { id: true, impiantoId: true },
  });
  if (!ordine) throw new ErroreHttp(404, "Ordine non trovato");

  let creato;
  try {
    creato = await conNumero("rapportino", "RAP", s.tenantId, (numero) =>
      prisma.rapportino.create({
        data: {
          ...data,
          ...(lavori ? { lavori } : {}),
          numero,
          chiaveClient: chiaveClient ?? undefined,
          ordineLavoroId: id,
          // Уредбата се записва ПРЯКО. Историята на един асансьор е негова, не на
          // поръчката: при проверка се иска всичко правено по ТАЗИ уредба.
          impiantoId: ordine.impiantoId ?? undefined,
          materiali: data.materiali ?? undefined,
          noteInterne: data.noteInterne ?? undefined,
          tecnicoId: data.tecnicoId ?? undefined,
          ...tenantDiCreazione(s),
        },
        include,
      }),
    );
  } catch (e) {
    // Два опита в една и съща секунда (опашката и ръчно натискане): вторият
    // удря уникалния ключ. `conNumero` опитва пак при P2002 на НОМЕРА — тук
    // стигаме, когато сблъсъкът е на ключа и повторът не помага.
    const target = (e as { meta?: { target?: unknown } }).meta?.target;
    if (
      chiaveClient &&
      (e as { code?: string }).code === "P2002" &&
      JSON.stringify(target ?? "").includes("chiaveClient")
    ) {
      const gia = await giaRicevuto(chiaveClient, s.tenantId ?? null);
      if (gia) return gia;
    }
    throw e;
  }

  // Открита критична неизправност значи спиране на уредбата, не забележка в
  // текста. Спирането е в СЪЩАТА транзакция би било по-добре, но записът вече е
  // минал: затова тук се прави веднага след него и се вписва в одита отделно.
  const controlli = Object.fromEntries(
    CONTROLLI_ART15.map((c) => [
      c.campo,
      (data as Record<string, unknown>)[c.campo],
    ]),
  );
  let fermato = false;
  if (ordine.impiantoId && richiedeFermo(controlli)) {
    const agg = await prisma.impianto.updateMany({
      // Изведена от служба или вече спряна по закон уредба не се пипа: първото
      // би скрило истинската ѝ съдба, второто е без ефект.
      where: {
        id: ordine.impiantoId,
        ...filtroTenant(s),
        stato: { notIn: ["DISMESSO", "FERMO_AMMINISTRATIVO"] },
      },
      data: { stato: "FERMO" },
    });
    fermato = agg.count > 0;
    if (fermato)
      await scriviAudit({
        azione: "STATE_CHANGE",
        entita: "impianti",
        entitaId: ordine.impiantoId,
        dettagli: {
          motivo: "controlli critici non conformi",
          controlli: valutaControlli(controlli).difformiCritici,
        },
        utenteId: s.sub,
        tenantId: s.tenantId,
      });
  }

  await scriviAudit({
    azione: "CREATE",
    entita: "rapportini",
    entitaId: creato.id,
    dettagli: dettagliCreazione({ ...data, lavori }),
    utenteId: s.sub,
    tenantId: s.tenantId,
  });
  // Забележките не блокират — техникът трябва да може да запише каквото е
  // заварил. Връщат се, за да ги ВИДИ, вместо да ги научи от контрола.
  return ok(
    {
      ...creato,
      impiantoFermato: fermato,
      avvisi: problemiRapportino({
        tipoIntervento: data.tipoIntervento ?? "MANUTENZIONE_ORDINARIA",
        esito: data.esito ?? "RISOLTO",
        controlli,
      }),
    },
    201,
  );
});
