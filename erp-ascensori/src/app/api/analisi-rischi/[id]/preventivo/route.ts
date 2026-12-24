// Анализ на рисковете → оферта за модернизация (docs/spec/analisi-rischi.md,
// т. 4). Чернова: цените (нула) и ДДС ставките ги проверява офисът —
// продуктът не измисля нито сума, нито ставка. Един анализ — една оферта:
// условието е в UPDATE-а, двете натискания дават една.

import { prisma } from "@/lib/prisma";
import { ok, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { conNumero, PREFISSI } from "@/lib/numerazione";
import { ricalcolaPreventivo } from "@/lib/totali-db";
import {
  NOTA_PREVENTIVO_ANALISI,
  oggettoPreventivoAnalisi,
  righePreventivoAnalisi,
  vociAnalisiSchema,
} from "@/lib/analisi-rischi";

export const POST = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const { id } = await ctx.params;
  const a = await prisma.analisiRischi.findFirst({
    where: { id, ...filtroTenant(s) },
    include: {
      impianto: { select: { matricola: true, amministratoreId: true } },
    },
  });
  if (!a) throw new ErroreHttp(404, "Analisi non trovata");
  if (a.preventivoId)
    throw new ErroreHttp(409, "Preventivo già generato da questa analisi");
  const voci = vociAnalisiSchema.parse(a.voci);
  const righe = righePreventivoAnalisi(voci);
  if (!righe.length)
    throw new ErroreHttp(
      409,
      "Nessun rischio non conforme: non c'è niente da proporre",
    );

  const creato = await conNumero(
    "preventivo",
    PREFISSI.preventivo,
    s.tenantId ?? null,
    (numero) =>
      prisma.$transaction(async (tx) => {
        const p = await tx.preventivo.create({
          data: {
            numero,
            stato: "BOZZA",
            oggetto: oggettoPreventivoAnalisi(a.impianto.matricola, a.data),
            impiantoId: a.impiantoId,
            amministratoreId: a.impianto.amministratoreId ?? undefined,
            note: NOTA_PREVENTIVO_ANALISI,
            utenteId: s.sub,
            ...tenantDiCreazione(s),
          },
          select: { id: true, numero: true },
        });
        await tx.vocePreventivo.createMany({
          data: righe.map((r, i) => ({
            preventivoId: p.id,
            descrizione: r.descrizione,
            quantita: r.quantita,
            prezzoUnitario: r.prezzoUnitario,
            ordine: i,
          })),
        });
        await ricalcolaPreventivo(p.id, tx);
        const upd = await tx.analisiRischi.updateMany({
          where: { id: a.id, preventivoId: null },
          data: { preventivoId: p.id },
        });
        if (upd.count === 0)
          throw new ErroreHttp(
            409,
            "Preventivo già generato da questa analisi",
          );
        await scriviAudit(
          {
            azione: "CREATE",
            entita: "preventivi",
            entitaId: p.id,
            dettagli: {
              numero: p.numero,
              origine: "analisi_rischi",
              righe: righe.length,
            },
            utenteId: s.sub,
            tenantId: s.tenantId,
          },
          tx,
        );
        return p;
      }),
  );
  return ok(creato, 201);
});
