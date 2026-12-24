// Къде е артикулът: централният склад и по бусове. OPERATORE+.

import { ok, gestito, errore } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { uuidParam } from "@/lib/query";
import { distribuzione } from "@/lib/furgone-db";

export const GET = gestito(async (req) => {
  const s = await richiedeRuolo("OPERATORE");
  const articoloId = uuidParam(new URL(req.url), "articoloId");
  if (!articoloId) return errore(400, "Parametro articoloId mancante");
  return ok(await distribuzione(s, articoloId));
});
