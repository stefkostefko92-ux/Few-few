// Ri.Ba. — изходите: по ефект или на пакет (docs/spec/riba.md). DIREZIONE+.
// Всеки ефект — в своя транзакция; вече отбелязан, непознат, сторнирана или
// вече платена фактура → „saltati“ с причината, не грешка за целия пакет.

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { registraEsito } from "@/lib/riba-db";
import { MASSIMO_EFFETTI_DISTINTA } from "@/lib/riba";

const schema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(MASSIMO_EFFETTI_DISTINTA),
  esito: z.enum(["PAGATO", "INSOLUTO"]),
  data: z.coerce
    .date()
    .refine((d) => d.getTime() <= Date.now() + 86_400_000, {
      message: "La data dell'esito non può essere futura",
    })
    .nullish(),
  nota: z.string().trim().max(300).nullish(),
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("DIREZIONE");
  const { ids, esito, data, nota } = await corpoValidato(req, schema);
  let registrati = 0;
  const saltati: { id: string; motivo: string }[] = [];
  for (const id of [...new Set(ids)]) {
    const r = await registraEsito(s, id, esito, { data, nota });
    if (r.ok) registrati++;
    else saltati.push({ id, motivo: r.motivo });
  }
  return ok({ registrati, saltati });
});
