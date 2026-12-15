// Шаблонът за внасяне: CSV с BOM и `;`, заглавие + ред пример — както го
// отваря италианският Excel. ADMIN+ (същото като внасянето).

import { NextResponse } from "next/server";
import { gestito } from "@/lib/api";
import { richiedeRuolo, ErroreHttp } from "@/lib/auth";
import { csvModello, ENTITA_IMPORTABILI } from "@/lib/importazione";

export const GET = gestito(async (req) => {
  await richiedeRuolo("ADMIN");
  const entita = new URL(req.url).searchParams.get("entita");
  const e = ENTITA_IMPORTABILI.find((x) => x === entita);
  if (!e) throw new ErroreHttp(400, "Entità non importabile");
  return new NextResponse(csvModello(e), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="modello_${e}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});
