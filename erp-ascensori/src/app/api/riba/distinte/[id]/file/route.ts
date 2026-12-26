// Ri.Ba. — файлът за банката, както е генериран (CBI, 120 знака + CRLF).
// Продуктът не го подава: офисът го качва в портала на банката.

import { NextResponse } from "next/server";
import { gestito, errore } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { fileDistinta } from "@/lib/riba-db";

export const GET = gestito(async (_req, ctx) => {
  const s = await richiedeRuolo("DIREZIONE");
  const { id } = await ctx.params;
  const d = await fileDistinta(s, id);
  if (!d) return errore(404, "Distinta non trovata");
  return new NextResponse(d.contenuto, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=us-ascii",
      "Content-Disposition": `attachment; filename="${d.nomeSupporto}.txt"`,
      "Cache-Control": "no-store",
    },
  });
});
