// Промяна на анализ на рисковете — докато от него не е родена оферта
// (docs/spec/analisi-rischi.md): офертата е родена от ТОВА състояние.

import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { riepilogoAnalisi, vociAnalisiSchema } from "@/lib/analisi-rischi";
import { z } from "zod";

const schema = z.object({
  data: z.coerce.date().nullish(),
  voci: vociAnalisiSchema,
  note: z.string().trim().max(2000).nullish(),
});

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const a = await prisma.analisiRischi.findFirst({
    where: { id, ...filtroTenant(s) },
    include: {
      impianto: { select: { id: true, matricola: true, indirizzo: true } },
      preventivo: { select: { id: true, numero: true, stato: true } },
    },
  });
  if (!a) throw new ErroreHttp(404, "Analisi non trovata");
  const voci = vociAnalisiSchema.safeParse(a.voci);
  return ok({ ...a, voci: voci.success ? voci.data : {} });
});

export const PUT = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const d = await corpoValidato(req, schema);
  const { id } = await ctx.params;
  const dopo = await prisma.$transaction(async (tx) => {
    const a = await tx.analisiRischi.findFirst({
      where: { id, ...filtroTenant(s) },
      select: { id: true },
    });
    if (!a) throw new ErroreHttp(404, "Analisi non trovata");
    const r = await tx.analisiRischi.updateMany({
      where: { id, preventivoId: null },
      data: {
        voci: d.voci,
        note: d.note ?? null,
        ...(d.data ? { data: d.data } : {}),
      },
    });
    if (r.count === 0)
      throw new ErroreHttp(
        409,
        "Dall'analisi è già stato generato un preventivo: crearne una nuova",
      );
    await scriviAudit(
      {
        azione: "UPDATE",
        entita: "analisi_rischi",
        entitaId: id,
        dettagli: { nonConformi: riepilogoAnalisi(d.voci).nonConformi },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return tx.analisiRischi.findUniqueOrThrow({ where: { id } });
  });
  return ok(dopo);
});
