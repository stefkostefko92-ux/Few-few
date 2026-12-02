// Статусът в Rilievi на внесената оферта (docs/spec/rilievi.md, етап 2) —
// при натискане, и сменено ли е нещо от двете страни след внасянето.

import { ok, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { statoPreventivoRilievi } from "@/lib/rilievi-preventivi-db";

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("OPERATORE");
  const { id } = await ctx.params;
  return ok(await statoPreventivoRilievi(s, id));
});
