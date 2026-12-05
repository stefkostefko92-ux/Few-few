// Трансфер централен ↔ бус (т. 1). RESPONSABILE+ или TECNICO за своя бус —
// проверката е в `furgone-db.ts` (`puoMovimentareFurgone`).

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { trasferisci } from "@/lib/furgone-db";

const schema = z.object({
  articoloId: z.string().uuid(),
  quantita: z.number().int().positive().max(100_000),
  verso: z.enum(["CARICO", "SCARICO"]),
  nota: z.string().trim().max(200).nullish(),
});

export const POST = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const d = await corpoValidato(req, schema);
  return ok(await trasferisci(s, id, d), 201);
});
