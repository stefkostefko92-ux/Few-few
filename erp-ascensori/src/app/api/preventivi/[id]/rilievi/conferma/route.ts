// Потвърждението на изхода от Rilievi (docs/spec/rilievi.md, етап 2): приетата
// там става „Approvato“ (RESPONSABILE+, като всяко одобрение), отказаната —
// „Rifiutato“ (OPERATORE+). Сървърът пита Rilievi наново.

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, richiedeSessione } from "@/lib/auth";
import { confermaEsitoRilievi } from "@/lib/rilievi-preventivi-db";

const schema = z.object({ esito: z.enum(["APPROVATO", "RIFIUTATO"]) });

export const POST = gestito(async (req, ctx) => {
  await richiedeSessione();
  const { esito } = await corpoValidato(req, schema);
  const s = await richiedeRuolo(
    esito === "APPROVATO" ? "RESPONSABILE" : "OPERATORE",
  );
  const { id } = await ctx.params;
  return ok(await confermaEsitoRilievi(s, id, esito));
});
