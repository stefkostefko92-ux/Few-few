// Повикване → ордин (правило 5): направо EMESSO, приоритетът по вида,
// `segnalatoAt = ricevutaAt` — часовникът за отзив тръгва от СИГНАЛА.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { verificaRiferimenti } from "@/lib/riferimenti";
import { scriviAudit } from "@/lib/audit";
import { emettiEvento } from "@/lib/webhook/emetti";
import { conNumero, PREFISSI } from "@/lib/numerazione";
import { prioritaPerTipo } from "@/lib/chiamate";
import { avvisaTecnico } from "@/lib/chiamate-db";
import { TIPO_CHIAMATA_LABEL, etichetta } from "@/lib/enum-labels";
import { log, descriviErrore } from "@/lib/log";

const schema = z.object({
  tecnicoId: z.string().uuid().nullish(),
});

export const POST = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("OPERATORE");
  const { id } = await ctx.params;
  const { tecnicoId } = await corpoValidato(req, schema);
  await verificaRiferimenti(s, { tecnicoId });

  const c = await prisma.chiamata.findFirst({
    where: { id, ...filtroTenant(s) },
    include: { impianto: { select: { matricola: true } } },
  });
  if (!c) throw new ErroreHttp(404, "Chiamata non trovata");
  if (c.ordineLavoroId)
    throw new ErroreHttp(
      409,
      "Ordine di lavoro già creato per questa chiamata",
    );
  if (c.stato !== "NUOVA")
    throw new ErroreHttp(409, "La chiamata è già chiusa");

  const tipo = etichetta(TIPO_CHIAMATA_LABEL, c.tipo);
  const creato = await conNumero(
    "ordineLavoro",
    PREFISSI.ordineLavoro,
    s.tenantId ?? null,
    (numero) =>
      prisma.$transaction(async (tx) => {
        const o = await tx.ordineLavoro.create({
          data: {
            numero,
            stato: "EMESSO",
            priorita: prioritaPerTipo(c.tipo),
            oggetto: `${tipo} — chiamata ${c.numero}`,
            descrizione: c.descrizione ?? undefined,
            impiantoId: c.impiantoId ?? undefined,
            tecnicoId: tecnicoId ?? undefined,
            segnalatoAt: c.ricevutaAt,
            ...tenantDiCreazione(s),
          },
          select: { id: true, numero: true },
        });
        // Две редици: ординът минава през черновата за миг, но хронологията
        // казва истината за пътя си — като всеки друг ордин.
        await tx.storicoStato.create({
          data: { ordineLavoroId: o.id, statoNuovo: "BOZZA", utente: s.nome },
        });
        await tx.storicoStato.create({
          data: {
            ordineLavoroId: o.id,
            statoPrecedente: "BOZZA",
            statoNuovo: "EMESSO",
            nota: `Da chiamata ${c.numero}`,
            utente: s.nome,
          },
        });
        // Условието е в UPDATE-а: две едновременни натискания — един ордин.
        const upd = await tx.chiamata.updateMany({
          where: { id: c.id, stato: "NUOVA", ordineLavoroId: null },
          data: { stato: "IN_GESTIONE", ordineLavoroId: o.id },
        });
        if (upd.count === 0)
          throw new ErroreHttp(
            409,
            "Ordine di lavoro già creato per questa chiamata",
          );
        await scriviAudit(
          {
            azione: "STATE_CHANGE",
            entita: "chiamate",
            entitaId: c.id,
            dettagli: { da: "NUOVA", dopo: "IN_GESTIONE", ordine: o.numero },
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

  // Пощата след транзакцията и без да проваля отговора: ординът съществува,
  // а опашката е пълна от автоматизма, не от SMTP.
  if (tecnicoId)
    await avvisaTecnico(s.tenantId ?? null, tecnicoId, creato, {
      tipo: c.tipo,
      matricola: c.impianto?.matricola ?? null,
    }).catch((e) => log.warn("avviso tecnico non accodato", descriviErrore(e)));
  return ok(creato, 201);
});
