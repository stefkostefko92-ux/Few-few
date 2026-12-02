// Подготовка за периодичната проверка (docs/spec/verifica-periodica.md):
// импиантите с проверка до 90 дни (вкл. просрочените) и шестте точки.
// OPERATORE+; `?impianto=` — за картата на един импиант, извън хоризонта.

import { ok, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { uuidParam } from "@/lib/query";
import { preparazioni } from "@/lib/preparazione-verifica-db";

export const GET = gestito(async (req) => {
  const s = await richiedeRuolo("OPERATORE");
  const impiantoId = uuidParam(new URL(req.url), "impianto");
  return ok({
    righe: await preparazioni(filtroTenant(s), new Date(), impiantoId),
  });
});
