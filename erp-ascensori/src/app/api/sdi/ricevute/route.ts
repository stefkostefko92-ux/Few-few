// Импорт на квитанциите от SDI (docs/spec/sdi-ricevute.md). DIREZIONE+.
// Тялото: файловете като текст (XML); до 200, до 1 MB всеки.

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { DIMENSIONE_MASSIMA_RICEVUTA } from "@/lib/sdi/ricevute";
import { importaRicevute } from "@/lib/sdi/ricevute-db";

const schema = z.object({
  files: z
    .array(
      z.object({
        nome: z.string().trim().min(1).max(200),
        contenuto: z.string().max(DIMENSIONE_MASSIMA_RICEVUTA + 1),
      }),
    )
    .min(1)
    .max(200),
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("DIREZIONE");
  const { files } = await corpoValidato(req, schema);
  return ok({ esiti: await importaRicevute(s, files) });
});
