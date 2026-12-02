// Картичката на поръчката; редовете се сменят само в чернова (т. 2).

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { righeOrdineSchema } from "@/lib/ordini-fornitore";
import { aggiornaBozza, leggiOrdineFornitore } from "@/lib/ordini-fornitore-db";

const schema = z.object({
  fornitoreId: z.string().uuid(),
  dataPrevista: z.coerce.date().nullish(),
  note: z.string().trim().max(2000).nullish(),
  righe: righeOrdineSchema,
});

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("OPERATORE");
  const { id } = await ctx.params;
  const o = await leggiOrdineFornitore(s, id);
  if (!o) throw new ErroreHttp(404, "Ordine non trovato");
  return ok(o);
});

export const PUT = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const { id } = await ctx.params;
  const d = await corpoValidato(req, schema);
  await aggiornaBozza(s, id, d, d.righe);
  return ok(await leggiOrdineFornitore(s, id));
});
