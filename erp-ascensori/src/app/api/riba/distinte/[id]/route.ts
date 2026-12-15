// Ri.Ba. — дистинтата с ефектите (без съдържанието на файла).

import { prisma } from "@/lib/prisma";
import { ok, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("DIREZIONE");
  const { id } = await ctx.params;
  const d = await prisma.distintaRiba.findFirst({
    where: { id, ...filtroTenant(s) },
    select: {
      id: true,
      numero: true,
      nomeSupporto: true,
      dataCreazione: true,
      numeroEffetti: true,
      totale: true,
      effetti: {
        orderBy: { progressivo: "asc" },
        select: {
          id: true,
          progressivo: true,
          scadenza: true,
          importo: true,
          debitore: true,
          abi: true,
          cab: true,
          stato: true,
          esitoAt: true,
          nota: true,
          fattura: { select: { id: true, numero: true, statoPagamento: true } },
        },
      },
    },
  });
  if (!d) throw new ErroreHttp(404, "Distinta non trovata");
  return ok(d);
});
