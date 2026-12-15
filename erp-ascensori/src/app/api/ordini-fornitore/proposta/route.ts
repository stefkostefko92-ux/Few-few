// Предложение за поръчка (т. 3): GET — какво е под минимума, по доставчик;
// POST — черновите на ВИДЯНОТО (двойките доставчик–артикул от екрана).

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { creaBozzeDaProposta, leggiProposta } from "@/lib/ordini-fornitore-db";

const schema = z.object({
  righe: z
    .array(
      z.object({
        fornitoreId: z.string().uuid(),
        articoloId: z.string().uuid(),
      }),
    )
    .min(1)
    .max(5000),
});

export const GET = gestito(async () => {
  const s = await richiedeRuolo("RESPONSABILE");
  return ok(await leggiProposta(s));
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const { righe } = await corpoValidato(req, schema);
  return ok(await creaBozzeDaProposta(s, righe), 201);
});
