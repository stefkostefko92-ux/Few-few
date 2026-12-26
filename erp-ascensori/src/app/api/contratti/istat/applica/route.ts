// Прилагане на актуализацията по ISTAT (docs/spec/canoni-istat.md, част 2).
// DIREZIONE+. Всеки договор — в своя транзакция, с условен запис и одит „от →
// до"; една година — една актуализация.

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { applicaIstat } from "@/lib/istat-db";
import { parametri, parametriIstatSchema } from "@/lib/istat-input";

const schema = parametriIstatSchema.extend({
  ids: z.array(z.string().uuid()).min(1).max(500),
});

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("DIREZIONE");
  const d = await corpoValidato(req, schema);
  return ok(await applicaIstat(s, parametri(d), d.ids, randomUUID()));
});
