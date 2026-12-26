// Смяна на статус на фактура — САМО по позволените преходи.
// Фискален документ не се връща назад: платена не става чернова, сторнирана е финална.
// Логиката е в `cambiaStatoFattura` — същата като при издаването на пакет.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { STATI_FATTURA } from "@/lib/regole-fiscali";
import { cambiaStatoFattura } from "@/lib/fatture-stato";

const schema = z.object({ stato: z.enum(STATI_FATTURA) });

export const PATCH = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("DIREZIONE");
  const { stato } = await corpoValidato(req, schema);
  const { id } = await ctx.params;
  const dopo = await prisma.$transaction((tx) =>
    cambiaStatoFattura(tx, s, id, stato),
  );
  return ok(dopo);
});
