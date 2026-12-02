// Бусовете с обобщение на наличността (docs/spec/magazzino-furgone.md).
// Четене — OPERATORE+.

import { ok, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { elencoFurgoni } from "@/lib/furgone-db";

export const GET = gestito(async () => {
  const s = await richiedeRuolo("OPERATORE");
  return ok({ righe: await elencoFurgoni(s) });
});
