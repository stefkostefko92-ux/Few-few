// Внасяне на оферта от Rilievi (docs/spec/rilievi.md, етап 2): сървърът тегли
// офертата наново и я записва като „Inviato“ — точно до цент. OPERATORE+,
// като всяка нова оферта.

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { importaPreventivoRilievi } from "@/lib/rilievi-preventivi-db";

const schema = z.object({
  rilieviId: z.string().regex(/^[a-z0-9]{20,40}$/, "Preventivo non valido"),
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("OPERATORE");
  const { rilieviId } = await corpoValidato(req, schema);
  return ok(await importaPreventivoRilievi(s, rilieviId), 201);
});
