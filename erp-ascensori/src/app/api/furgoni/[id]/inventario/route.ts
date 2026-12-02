// Инвентаризация на буса (т. 2): преброеното → RETTIFICA с разликата.
// RESPONSABILE+ или TECNICO за своя бус.

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { MIN_MOTIVO_INVENTARIO } from "@/lib/furgone";
import { inventario } from "@/lib/furgone-db";

const schema = z.object({
  articoloId: z.string().uuid(),
  contato: z.number().int().min(0).max(100_000),
  motivo: z
    .string()
    .trim()
    .min(MIN_MOTIVO_INVENTARIO, "Indicare il motivo del conteggio")
    .max(200),
});

export const POST = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const d = await corpoValidato(req, schema);
  return ok(await inventario(s, id, d));
});
