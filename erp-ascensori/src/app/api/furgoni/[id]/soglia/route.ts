// Минимумът ЗА БУСА на артикул (`null` — без минимум). RESPONSABILE+ или
// TECNICO за своя бус.

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { impostaSoglia } from "@/lib/furgone-db";

const schema = z.object({
  articoloId: z.string().uuid(),
  sogliaMinima: z.number().int().min(0).max(100_000).nullable(),
});

export const PATCH = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("TECNICO");
  const { id } = await ctx.params;
  const d = await corpoValidato(req, schema);
  return ok(await impostaSoglia(s, id, d));
});
