// Получаване на стоката (т. 4–5) — TECNICO+: техникът приема на склада.
// Складът се движи в СЪЩАТА транзакция (`riceviMerce`).

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { QUANTITA_MASSIMA_RIGA } from "@/lib/ordini-fornitore";
import { riceviMerce } from "@/lib/ordini-fornitore-db";

const schema = z.object({
  righe: z
    .array(
      z.object({
        rigaId: z.string().uuid(),
        quantita: z.number().int().min(0).max(QUANTITA_MASSIMA_RIGA),
      }),
    )
    .min(1)
    .max(200),
});

export const POST = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const { righe } = await corpoValidato(req, schema);
  return ok(await riceviMerce(s, id, righe));
});
