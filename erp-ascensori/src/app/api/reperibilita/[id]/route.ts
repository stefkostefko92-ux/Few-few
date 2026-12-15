// Изтриване на смяна (RESPONSABILE+). Минала смяна също се трие — дежурството
// не е фискален документ, а одитът пази, че е съществувала.

import { prisma } from "@/lib/prisma";
import { ok, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";

export const DELETE = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const { id } = await ctx.params;
  const { count } = await prisma.turnoReperibilita.deleteMany({
    where: { id, ...filtroTenant(s) },
  });
  if (!count) throw new ErroreHttp(404, "Turno non trovato");
  await scriviAudit({
    azione: "DELETE",
    entita: "turni_reperibilita",
    entitaId: id,
    utenteId: s.sub,
    tenantId: s.tenantId,
  });
  return ok({ eliminato: true });
});
