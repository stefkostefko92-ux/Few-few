// Техническите данни от огледа в Rilievi (docs/spec/rilievi.md, етап 1):
// GET — сравнение (нищо не се записва), POST — само избраните полета, с
// версията на видяното. Достъп — като четенето/промяната на импианта.

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { CAMPI_RILIEVO } from "@/lib/rilievi";
import { applicaRilievo, confrontaRilievo } from "@/lib/rilievi-db";

const CAMPI = CAMPI_RILIEVO.map((c) => c.campo) as [string, ...string[]];

const schema = z.object({
  schedaId: z.string().regex(/^[a-z0-9]{8,40}$/, "Scheda non valida"),
  campi: z.array(z.enum(CAMPI)).min(1).max(CAMPI.length),
  versione: z.string().datetime(),
  // `aggiornataIl` на картата, каквато е била при сравнението.
  versioneScheda: z.string().max(40).nullable(),
});

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("OPERATORE");
  const { id } = await ctx.params;
  return ok(await confrontaRilievo(s, id));
});

export const POST = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("OPERATORE");
  const { id } = await ctx.params;
  const d = await corpoValidato(req, schema);
  return ok(await applicaRilievo(s, id, d));
});
