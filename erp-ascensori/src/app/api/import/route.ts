// Importazione massiva — ADMIN+ (операция с висок ефект, гл. Controlli).
// Екранът „Importa dati“ праща ГОТОВИТЕ редове от прегледа
// (`/api/import/anteprima`); тук всеки минава наново през схемата, връзките
// по фирма и ключовете — дубликатите са „saltate“, не нови записи
// (docs/spec/importazione.md).

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { ENTITA_IMPORTABILI, MASSIMO_RIGHE_IMPORT } from "@/lib/importazione";
import { importa } from "@/lib/import-db";

const schema = z.object({
  entita: z.string(),
  righe: z
    .array(z.record(z.string(), z.unknown()))
    .min(1)
    .max(MASSIMO_RIGHE_IMPORT),
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("ADMIN");
  const { entita, righe } = await corpoValidato(req, schema);
  const e = ENTITA_IMPORTABILI.find((x) => x === entita);
  if (!e) throw new ErroreHttp(400, `Entità non importabile: ${entita}`);
  return ok(await importa(s, e, righe));
});
