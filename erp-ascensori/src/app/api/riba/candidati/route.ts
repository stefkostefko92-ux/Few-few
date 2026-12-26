// Ri.Ba. — фактурите за дистинтата (docs/spec/riba.md). DIREZIONE+.
// `?scadenzaFino=ГГГГ-ММ-ДД` (по подразбиране след 60 дни).

import { ok, gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { candidatiRiba } from "@/lib/riba-db";

export const GET = gestito(async (req) => {
  const s = await richiedeRuolo("DIREZIONE");
  const v = new URL(req.url).searchParams.get("scadenzaFino");
  let fino = new Date(Date.now() + 60 * 86_400_000);
  if (v) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)))
      throw new ErroreHttp(400, "scadenzaFino: data non valida (AAAA-MM-GG)");
    fino = new Date(`${v}T23:59:59Z`);
  }
  return ok(await candidatiRiba(s, fino));
});
