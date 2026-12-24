// PDF на поръчката — това, което се изпраща на доставчика.
import { gestito, errore } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { generaPdf } from "@/lib/pdf/documento";
import { pdfOrdineFornitore } from "@/lib/pdf/carica";
import { rispostaPdf } from "@/lib/pdf/risposta";

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("OPERATORE");
  const { id } = await ctx.params;
  const doc = await pdfOrdineFornitore(id, s.tenantId ?? null);
  if (!doc) return errore(404, "Ordine non trovato");
  return rispostaPdf(await generaPdf(doc), `${doc.numero}.pdf`);
});
