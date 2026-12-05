// Затваряне или анулиране на повикване. `IN_GESTIONE` не се влиза оттук —
// само през създаване на ордин (правило 2).

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { transizioneChiamataAmmessa } from "@/lib/chiamate";
import { STATO_LABEL, etichetta } from "@/lib/enum-labels";

const schema = z.object({
  stato: z.enum(["CHIUSA", "ANNULLATA"]),
  // Причината е задължителна: затворено повикване без ордин трябва да казва
  // ЗАЩО — иначе „не дойдоха" и „беше дубликат" изглеждат еднакво.
  esito: z.string().trim().min(3).max(500),
});

export const PATCH = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("OPERATORE");
  const { id } = await ctx.params;
  const { stato, esito } = await corpoValidato(req, schema);
  const dopo = await prisma.$transaction(async (tx) => {
    const c = await tx.chiamata.findFirst({
      where: { id, ...filtroTenant(s) },
    });
    if (!c) throw new ErroreHttp(404, "Chiamata non trovata");
    if (!transizioneChiamataAmmessa(c.stato, stato))
      throw new ErroreHttp(
        409,
        `Transizione non ammessa: da «${etichetta(STATO_LABEL, c.stato)}» a «${etichetta(STATO_LABEL, stato)}»`,
      );
    const upd = await tx.chiamata.updateMany({
      where: { id, stato: c.stato },
      data: { stato, esito, chiusaAt: new Date() },
    });
    if (upd.count === 0)
      throw new ErroreHttp(409, "Chiamata modificata da un'altra operazione");
    await scriviAudit(
      {
        azione: "STATE_CHANGE",
        entita: "chiamate",
        entitaId: id,
        dettagli: { da: c.stato, dopo: stato },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return tx.chiamata.findUniqueOrThrow({ where: { id } });
  });
  return ok(dopo);
});
