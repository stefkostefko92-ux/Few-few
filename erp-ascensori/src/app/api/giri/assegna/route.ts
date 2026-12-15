// Разпределяне на цяла зона на един техник (docs/spec/giri.md, т. 4).
// RESPONSABILE+. По подразбиране — само неразпределените: вече даденото на
// колега не се взима мълчаливо.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { verificaRiferimenti } from "@/lib/riferimenti";
import { scriviAudit } from "@/lib/audit";

const schema = z.object({
  ordineIds: z.array(z.string().uuid()).min(1).max(500),
  tecnicoId: z.string().uuid(),
  ancheAssegnati: z.boolean().optional(),
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const { ordineIds, tecnicoId, ancheAssegnati } = await corpoValidato(
    req,
    schema,
  );
  await verificaRiferimenti(s, { tecnicoId });
  const { count } = await prisma.ordineLavoro.updateMany({
    where: {
      id: { in: ordineIds },
      ...filtroTenant(s),
      // Завършеното не се преразпределя — то вече е история.
      stato: { notIn: ["COMPLETATO", "CHIUSO", "ANNULLATO"] },
      ...(ancheAssegnati ? {} : { tecnicoId: null }),
    },
    data: { tecnicoId },
  });
  await scriviAudit({
    azione: "UPDATE",
    entita: "ordini_lavoro",
    dettagli: {
      campi: ["tecnicoId"],
      valori: { giro: { a: tecnicoId } },
      conteggio: count,
    },
    utenteId: s.sub,
    tenantId: s.tenantId,
  });
  return ok({ aggiornati: count });
});
