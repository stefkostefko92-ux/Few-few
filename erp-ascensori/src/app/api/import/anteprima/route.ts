// Прегледът на файл за внасяне (CSV или .xlsx) — нищо не се записва.
// ADMIN+. Тялото: `{ entita, nome, contenuto }` (base64, до 2 MB).

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import {
  DIMENSIONE_MASSIMA_IMPORT,
  ENTITA_IMPORTABILI,
} from "@/lib/importazione";
import { anteprimaImport } from "@/lib/import-db";

const schema = z.object({
  entita: z.string(),
  nome: z.string().trim().min(1).max(200),
  // base64 е 4/3 от байтовете
  contenuto: z.string().max(Math.ceil((DIMENSIONE_MASSIMA_IMPORT * 4) / 3) + 4),
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("ADMIN");
  const dichiarata = Number(req.headers.get("content-length") ?? 0);
  if (dichiarata > 2 * DIMENSIONE_MASSIMA_IMPORT)
    throw new ErroreHttp(413, "File troppo grande (massimo 2 MB)");
  const d = await corpoValidato(req, schema);
  const e = ENTITA_IMPORTABILI.find((x) => x === d.entita);
  if (!e) throw new ErroreHttp(400, `Entità non importabile: ${d.entita}`);
  return ok(await anteprimaImport(s, e, d));
});
