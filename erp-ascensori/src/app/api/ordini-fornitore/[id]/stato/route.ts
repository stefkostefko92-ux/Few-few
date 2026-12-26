// Ръчните преходи (т. 1): изпращане, анулиране и „Chiudi a saldo“.
// PARZIALE/RICEVUTO — само през получаване (`/ricevi`). `versione` е
// `updatedAt` на показаната поръчка (409 при сменена междувременно).

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { cambiaStatoOrdineFornitore } from "@/lib/ordini-fornitore-db";

const schema = z.object({
  stato: z.enum(["INVIATO", "ANNULLATO", "CHIUSO"]),
  versione: z.string().datetime({ offset: true }).optional(),
  motivo: z.string().trim().max(500).optional(),
});

export const PATCH = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const { id } = await ctx.params;
  const { stato, versione, motivo } = await corpoValidato(req, schema);
  return ok(
    await cambiaStatoOrdineFornitore(s, id, stato, { versione, motivo }),
  );
});
