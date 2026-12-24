// Бусът с наличностите. Четене — OPERATORE+.

import { ok, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { leggiFurgone } from "@/lib/furgone-db";

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("OPERATORE");
  const { id } = await ctx.params;
  return ok(await leggiFurgone(s, id));
});
