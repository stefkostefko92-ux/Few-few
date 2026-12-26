// Техникът на поддържащата фирма за деня на периодичната проверка
// (docs/spec/verifica-periodica.md; чл. 13, ал. 3–4 D.P.R. 162/1999):
// ордин EMESSO със `scopo = ASSISTENZA_VERIFICA`. Един жив на проверка —
// двете натискания се сериализират по импиант.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { verificaRiferimenti } from "@/lib/riferimenti";
import { scriviAudit } from "@/lib/audit";
import { emettiEvento } from "@/lib/webhook/emetti";
import { conNumero, PREFISSI } from "@/lib/numerazione";
import { dataAssistenzaPredefinita } from "@/lib/preparazione-verifica";

const schema = z.object({
  data: z.coerce.date().nullish(),
  tecnicoId: z.string().uuid().nullish(),
});

export const POST = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const { id } = await ctx.params;
  const { data, tecnicoId } = await corpoValidato(req, schema);
  await verificaRiferimenti(s, { tecnicoId });

  const imp = await prisma.impianto.findFirst({
    where: { id, ...filtroTenant(s) },
    select: { id: true, matricola: true, prossimaRevisione: true },
  });
  if (!imp) throw new ErroreHttp(404, "Impianto non trovato");

  const creato = await conNumero(
    "ordineLavoro",
    PREFISSI.ordineLavoro,
    s.tenantId ?? null,
    (numero) =>
      prisma.$transaction(async (tx) => {
        // Сериализация по импиант: две натискания — проверката „има ли вече"
        // и записът не бива да се разминат.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`assistenza-verifica:${id}`}, 0))`;
        const ultima = await tx.verificaImpianto.findFirst({
          where: { impiantoId: id },
          orderBy: { data: "desc" },
          select: { data: true },
        });
        const esistente = await tx.ordineLavoro.findFirst({
          where: {
            impiantoId: id,
            scopo: "ASSISTENZA_VERIFICA",
            stato: { not: "ANNULLATO" },
            ...(ultima ? { createdAt: { gt: ultima.data } } : {}),
          },
          select: { numero: true },
        });
        if (esistente)
          throw new ErroreHttp(
            409,
            `Tecnico già pianificato per la verifica: ordine ${esistente.numero}`,
          );
        const assegnato = tecnicoId
          ? null
          : await tx.assegnazioneTecnico.findFirst({
              where: { impiantoId: id, attiva: true },
              orderBy: { dataInizio: "asc" },
              select: { dipendenteId: true },
            });
        const o = await tx.ordineLavoro.create({
          data: {
            numero,
            stato: "EMESSO",
            scopo: "ASSISTENZA_VERIFICA",
            oggetto:
              "Assistenza alla verifica periodica (art. 13 D.P.R. 162/1999)",
            descrizione:
              "Presenza del tecnico durante la verifica dell'organismo: le operazioni le esegue la ditta di manutenzione su indicazione del verificatore. Portare il libretto dell'impianto.",
            dataInizio:
              data ??
              dataAssistenzaPredefinita(imp.prossimaRevisione, new Date()),
            impiantoId: id,
            tecnicoId: tecnicoId ?? assegnato?.dipendenteId ?? undefined,
            ...tenantDiCreazione(s),
          },
          select: { id: true, numero: true },
        });
        await tx.storicoStato.create({
          data: { ordineLavoroId: o.id, statoNuovo: "BOZZA", utente: s.nome },
        });
        await tx.storicoStato.create({
          data: {
            ordineLavoroId: o.id,
            statoPrecedente: "BOZZA",
            statoNuovo: "EMESSO",
            nota: "Assistenza alla verifica periodica",
            utente: s.nome,
          },
        });
        await scriviAudit(
          {
            azione: "CREATE",
            entita: "ordini_lavoro",
            entitaId: o.id,
            dettagli: { numero: o.numero, scopo: "ASSISTENZA_VERIFICA" },
            utenteId: s.sub,
            tenantId: s.tenantId,
          },
          tx,
        );
        await emettiEvento(
          "ordine.creato",
          { id: o.id, numero: o.numero },
          s.tenantId ?? null,
          tx,
        );
        return o;
      }),
  );
  return ok(creato, 201);
});
