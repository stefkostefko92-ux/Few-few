// Едно повикване + предложението за техник (правило 4 — с причината).

import { prisma } from "@/lib/prisma";
import { ok, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { suggerimentoPer } from "@/lib/chiamate-db";

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("OPERATORE");
  const { id } = await ctx.params;
  const c = await prisma.chiamata.findFirst({
    where: { id, ...filtroTenant(s) },
    include: {
      impianto: { select: { id: true, matricola: true, indirizzo: true } },
      ordineLavoro: { select: { id: true, numero: true, stato: true } },
    },
  });
  if (!c) throw new ErroreHttp(404, "Chiamata non trovata");
  // Предложение само докато има какво да се реши.
  const suggerimento = c.stato === "NUOVA" ? await suggerimentoPer(s, c) : null;
  return ok({ ...c, suggerimento });
});
