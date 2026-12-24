// Ръчно приключване на предписанията (docs/spec/prescrizioni.md, т. 5) —
// например изпълнени от администратора или от друга фирма. С причина, в
// одита. Свързаният ордин не се пипа: решава диспечерът.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { MIN_TESTO_PRESCRIZIONI } from "@/lib/prescrizioni";
import { ESITI_CON_PRESCRIZIONI } from "@/lib/prescrizioni-db";

const schema = z.object({
  esito: z
    .string()
    .trim()
    .min(MIN_TESTO_PRESCRIZIONI, "Indicare come sono state eseguite")
    .max(500),
});

export const PATCH = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const { esito } = await corpoValidato(req, schema);
  const { id } = await ctx.params;

  const dopo = await prisma.$transaction(async (tx) => {
    const v = await tx.verificaImpianto.findFirst({
      where: {
        id,
        ...filtroTenant(s),
        esito: { in: [...ESITI_CON_PRESCRIZIONI] },
        prescrizioni: { not: null },
      },
      select: { id: true },
    });
    if (!v) throw new ErroreHttp(404, "Prescrizioni non trovate");
    const r = await tx.verificaImpianto.updateMany({
      where: { id, prescrizioniRisolteAt: null },
      data: { prescrizioniRisolteAt: new Date(), prescrizioniEsito: esito },
    });
    if (r.count === 0)
      throw new ErroreHttp(409, "Le prescrizioni risultano già eseguite");
    await scriviAudit(
      {
        azione: "UPDATE",
        entita: "verifiche_impianti",
        entitaId: id,
        dettagli: { prescrizioniEsito: esito },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return tx.verificaImpianto.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        prescrizioniRisolteAt: true,
        prescrizioniEsito: true,
      },
    });
  });
  return ok(dopo);
});
