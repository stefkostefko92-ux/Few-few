// Връзка за одобрение онлайн (docs/spec/approvazione-preventivo.md).
// RESPONSABILE+, само при изпратена оферта. Ключът се показва ВЕДНЪЖ; в
// базата отива отпечатъкът му. Нова връзка обезсилва старата.

import { prisma } from "@/lib/prisma";
import { ok, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { basePubblica } from "@/lib/qr";
import {
  generaChiaveApprovazione,
  hashChiave,
  scadenzaLink,
} from "@/lib/approvazione";

export const POST = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const { id } = await ctx.params;
  const chiave = generaChiaveApprovazione();
  const scadeAt = await prisma.$transaction(async (tx) => {
    const p = await tx.preventivo.findFirst({
      where: { id, ...filtroTenant(s) },
      select: { id: true, stato: true, validitaGiorni: true, rilieviId: true },
    });
    if (!p) throw new ErroreHttp(404, "Preventivo non trovato");
    // Внесената от Rilievi се приема ТАМ; тук само се потвърждава (етап 2).
    if (p.rilieviId)
      throw new ErroreHttp(
        409,
        "Preventivo importato da Rilievi: l'accettazione del cliente si raccoglie in Rilievi, poi qui «Conferma approvazione»",
      );
    if (p.stato !== "INVIATO")
      throw new ErroreHttp(
        409,
        "Il link di approvazione si crea per un preventivo inviato",
      );
    const scade = scadenzaLink(new Date(), p.validitaGiorni);
    const r = await tx.preventivo.updateMany({
      where: { id, stato: "INVIATO" },
      data: {
        approvazioneTokenHash: hashChiave(chiave),
        approvazioneScadeAt: scade,
      },
    });
    if (r.count === 0)
      throw new ErroreHttp(409, "Stato modificato da un'altra operazione");
    // Одитът пази ФАКТА и срока — никога ключа.
    await scriviAudit(
      {
        azione: "UPDATE",
        entita: "preventivi",
        entitaId: id,
        dettagli: { linkApprovazione: true, scadeAt: scade.toISOString() },
        utenteId: s.sub,
        tenantId: s.tenantId,
      },
      tx,
    );
    return scade;
  });
  return ok({ url: `${basePubblica()}/approva/${chiave}`, scadeAt }, 201);
});
