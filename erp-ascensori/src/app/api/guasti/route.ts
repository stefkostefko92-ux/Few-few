// Чести повреди (docs/spec/guasti-ricorrenti.md): импиантите с ниво, с
// числата, от които идва, и последните събития. OPERATORE+; `?impianto=` —
// за картата на един импиант.

import { prisma } from "@/lib/prisma";
import { ok, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { uuidParam } from "@/lib/query";
import { spiegazioneGuasti } from "@/lib/guasti";
import { segnaliGuasti } from "@/lib/guasti-db";

export const GET = gestito(async (req) => {
  const s = await richiedeRuolo("OPERATORE");
  const impiantoId = uuidParam(new URL(req.url), "impianto");
  const t = filtroTenant(s);
  const segnali = await segnaliGuasti(t, new Date(), impiantoId);
  const impianti = await prisma.impianto.findMany({
    where: { id: { in: segnali.map((x) => x.impiantoId) }, ...t },
    select: { id: true, matricola: true, indirizzo: true, comune: true },
  });
  const perId = new Map(impianti.map((i) => [i.id, i]));
  return ok({
    righe: segnali
      .filter((x) => perId.has(x.impiantoId))
      .map((x) => ({
        impianto: perId.get(x.impiantoId),
        livello: x.livello,
        guasti: x.guasti,
        persone: x.persone,
        ultimo: x.ultimo,
        spiegazione: spiegazioneGuasti(x),
        eventi: x.eventi.slice(0, 10).map((e) => ({
          quando: e.quando,
          tipo: e.tipo,
          personaBloccata: e.personaBloccata,
          riferimento: e.riferimento,
        })),
      })),
  });
});
