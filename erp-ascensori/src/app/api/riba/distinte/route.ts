// Ri.Ba. — дистинтите: списък и нова (docs/spec/riba.md). DIREZIONE+.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { paginazione } from "@/lib/query";
import { filtroTenant } from "@/lib/tenant";
import { creaDistinta } from "@/lib/riba-db";
import { MASSIMO_EFFETTI_DISTINTA } from "@/lib/riba";

const schema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(MASSIMO_EFFETTI_DISTINTA),
});

export const GET = gestito(async (req) => {
  const s = await richiedeRuolo("DIREZIONE");
  const { page, size, skip, take } = paginazione(new URL(req.url));
  const where = filtroTenant(s);
  const [righe, totale] = await Promise.all([
    prisma.distintaRiba.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
      select: {
        id: true,
        numero: true,
        dataCreazione: true,
        numeroEffetti: true,
        totale: true,
        effetti: { select: { stato: true } },
      },
    }),
    prisma.distintaRiba.count({ where }),
  ]);
  return ok({
    righe: righe.map(({ effetti, ...d }) => ({
      ...d,
      pagati: effetti.filter((e) => e.stato === "PAGATO").length,
      insoluti: effetti.filter((e) => e.stato === "INSOLUTO").length,
    })),
    totale,
    page,
    size,
  });
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("DIREZIONE");
  const { ids } = await corpoValidato(req, schema);
  return ok(await creaDistinta(s, ids), 201);
});
