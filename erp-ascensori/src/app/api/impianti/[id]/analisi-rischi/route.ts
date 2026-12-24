// Анализите на рисковете на импианта (docs/spec/analisi-rischi.md). Четене и
// запис — TECNICO+ (огледът е на място); офертата — отделен маршрут.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp, type Sessione } from "@/lib/auth";
import { filtroTenant, tenantDiCreazione } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { riepilogoAnalisi, vociAnalisiSchema } from "@/lib/analisi-rischi";

const schemaAnalisi = z.object({
  data: z.coerce.date().nullish(),
  voci: vociAnalisiSchema,
  note: z.string().trim().max(2000).nullish(),
});

async function impiantoDi(id: string, s: Sessione) {
  const i = await prisma.impianto.findFirst({
    where: { id, ...filtroTenant(s) },
    select: { id: true },
  });
  if (!i) throw new ErroreHttp(404, "Impianto non trovato");
}

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  await impiantoDi(id, s);
  const righe = await prisma.analisiRischi.findMany({
    where: { impiantoId: id, ...filtroTenant(s) },
    orderBy: { data: "desc" },
    include: {
      preventivo: { select: { id: true, numero: true, stato: true } },
    },
  });
  return ok({
    righe: righe.map((a) => {
      const voci = vociAnalisiSchema.safeParse(a.voci);
      return {
        ...a,
        voci: voci.success ? voci.data : {},
        riepilogo: riepilogoAnalisi(voci.success ? voci.data : {}),
      };
    }),
  });
});

export const POST = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const d = await corpoValidato(req, schemaAnalisi);
  await impiantoDi(id, s);
  const a = await prisma.$transaction(async (tx) => {
    const creata = await tx.analisiRischi.create({
      data: {
        impiantoId: id,
        data: d.data ?? new Date(),
        voci: d.voci,
        note: d.note ?? undefined,
        utenteId: s.sub,
        ...tenantDiCreazione(s),
      },
      select: { id: true },
    });
    // Одитът пази ФАКТА и броя несъответствия, не бележките на техника.
    await scriviAudit(
      {
        azione: "CREATE",
        entita: "analisi_rischi",
        entitaId: creata.id,
        dettagli: {
          impiantoId: id,
          nonConformi: riepilogoAnalisi(d.voci).nonConformi,
        },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return creata;
  });
  return ok(a, 201);
});
