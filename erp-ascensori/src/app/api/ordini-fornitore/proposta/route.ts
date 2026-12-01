// Предложение за поръчка (т. 3): GET — какво е под минимума, по доставчик;
// POST — по една чернова на доставчик.

import { ok, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { creaBozzeDaProposta, leggiProposta } from "@/lib/ordini-fornitore-db";

export const GET = gestito(async () => {
  const s = await richiedeRuolo("RESPONSABILE");
  return ok(await leggiProposta(s));
});

export const POST = gestito(async () => {
  const s = await richiedeRuolo("RESPONSABILE");
  return ok(await creaBozzeDaProposta(s), 201);
});
