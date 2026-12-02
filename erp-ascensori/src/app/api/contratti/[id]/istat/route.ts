// Клаузата ISTAT на договора (docs/spec/canoni-istat.md, част 2) — САМО
// DIREZIONE+: икономическо условие. Не е в общата схема на договора, която
// пише RESPONSABILE+; полетата „ultimo" никога не идват отвън.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { quotaIstatSchema } from "@/lib/istat";

const schema = z.object({
  quota: quotaIstatSchema.nullable(),
  soloAumento: z.boolean(),
});

export const PATCH = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("DIREZIONE");
  const d = await corpoValidato(req, schema);
  const { id } = await ctx.params;
  const dopo = await prisma.$transaction(async (tx) => {
    const c = await tx.contratto.findFirst({
      where: { id, ...filtroTenant(s) },
      select: { id: true, istatQuota: true, istatSoloAumento: true },
    });
    if (!c) throw new ErroreHttp(404, "Contratto non trovato");
    const r = await tx.contratto.update({
      where: { id },
      data: { istatQuota: d.quota, istatSoloAumento: d.soloAumento },
      select: { id: true, istatQuota: true, istatSoloAumento: true },
    });
    await scriviAudit(
      {
        azione: "UPDATE",
        entita: "contratti",
        entitaId: id,
        dettagli: {
          clausolaIstat: {
            da: { quota: c.istatQuota, soloAumento: c.istatSoloAumento },
            a: { quota: d.quota, soloAumento: d.soloAumento },
          },
        },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return r;
  });
  return ok(dopo);
});
