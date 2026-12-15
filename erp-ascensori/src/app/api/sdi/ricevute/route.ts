// Импорт на квитанциите от SDI (docs/spec/sdi-ricevute.md). DIREZIONE+.
// Тялото: файловете като текст (XML); до 50 на заявка (екранът праща на
// порции), до 1 MB всеки. Тяло над тавана → 413 преди четенето му.

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import {
  DIMENSIONE_MASSIMA_RICEVUTA,
  RICEVUTE_PER_RICHIESTA,
} from "@/lib/sdi/ricevute";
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
    .max(RICEVUTE_PER_RICHIESTA),
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("DIREZIONE");
  // JSON удвоява най-много размера (екраниране): над това е злоупотреба.
  const dichiarata = Number(req.headers.get("content-length") ?? 0);
  if (dichiarata > 2 * RICEVUTE_PER_RICHIESTA * DIMENSIONE_MASSIMA_RICEVUTA)
    throw new ErroreHttp(413, "Troppi dati in una richiesta: dividere i file");
  const { files } = await corpoValidato(req, schema);
  return ok({ esiti: await importaRicevute(s, files) });
});
