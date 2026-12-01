// Поръчки към доставчици: списък и нова чернова
// (docs/spec/ordini-fornitore.md). Четене — OPERATORE+, чернова — RESPONSABILE+.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { paginazione, testoParam, enumParam, uuidParam } from "@/lib/query";
import { filtroTenant } from "@/lib/tenant";
import {
  STATI_ORDINE_FORNITORE,
  righeOrdineSchema,
} from "@/lib/ordini-fornitore";
import { creaOrdineFornitore } from "@/lib/ordini-fornitore-db";

const schema = z.object({
  fornitoreId: z.string().uuid(),
  dataPrevista: z.coerce.date().nullish(),
  note: z.string().trim().max(2000).nullish(),
  righe: righeOrdineSchema,
});

export const GET = gestito(async (req) => {
  const s = await richiedeRuolo("OPERATORE");
  const url = new URL(req.url);
  const { page, size, skip, take } = paginazione(url);
  const stato = enumParam(url, "stato", STATI_ORDINE_FORNITORE);
  const fornitoreId = uuidParam(url, "fornitoreId");
  const q = testoParam(url);
  const where = {
    ...filtroTenant(s),
    ...(stato ? { stato } : {}),
    ...(fornitoreId ? { fornitoreId } : {}),
    ...(q
      ? {
          OR: [
            { numero: { contains: q, mode: "insensitive" as const } },
            {
              fornitore: {
                ragioneSociale: { contains: q, mode: "insensitive" as const },
              },
            },
          ],
        }
      : {}),
  };
  const [righe, totale] = await Promise.all([
    prisma.ordineFornitore.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
      include: {
        fornitore: { select: { id: true, ragioneSociale: true } },
        _count: { select: { righe: true } },
      },
    }),
    prisma.ordineFornitore.count({ where }),
  ]);
  return ok({ righe, totale, page, size });
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("RESPONSABILE");
  const d = await corpoValidato(req, schema);
  const o = await creaOrdineFornitore(s, d, d.righe);
  return ok(o, 201);
});
