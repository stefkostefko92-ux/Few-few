// Ръчните преходи (т. 1): изпращане и анулиране. PARZIALE/RICEVUTO — само
// през получаване (`/ricevi`).

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { cambiaStatoOrdineFornitore } from "@/lib/ordini-fornitore-db";

const schema = z.object({ stato: z.enum(["INVIATO", "ANNULLATO"]) });

export const PATCH = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const { id } = await ctx.params;
  const { stato } = await corpoValidato(req, schema);
  return ok(await cambiaStatoOrdineFornitore(s, id, stato));
});
