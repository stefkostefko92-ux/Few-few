// Артикулът по баркод, после по код (т. 4) — само във фирмата. OPERATORE+.
// Камерата на телефона, скенерът-клавиатура и ръчното въвеждане идват тук.

import { ok, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { articoloPerCodice } from "@/lib/furgone-db";

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("OPERATORE");
  const { codice } = await ctx.params;
  // Code 39 допуска „%“: повторното декодиране на вече декодиран параметър
  // хвърля URIError (500) — тогава остава суровата стойност.
  let valore = codice;
  try {
    valore = decodeURIComponent(codice);
  } catch {
    /* вече декодиран */
  }
  return ok(await articoloPerCodice(s, valore));
});
