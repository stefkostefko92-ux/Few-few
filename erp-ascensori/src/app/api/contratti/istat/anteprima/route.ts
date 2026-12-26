// Преглед на актуализацията по ISTAT (docs/spec/canoni-istat.md, част 2) —
// нищо не се записва. DIREZIONE+.

import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { anteprimaIstat } from "@/lib/istat-db";
import { parametri, parametriIstatSchema } from "@/lib/istat-input";

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("DIREZIONE");
  const d = await corpoValidato(req, parametriIstatSchema);
  return ok(await anteprimaIstat(s, parametri(d)));
});
