// Проба на връзката с Rilievi: една заявка с ключа на фирмата. ADMIN+.

import { ok, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { verificaCollegamentoRilievi } from "@/lib/rilievi-db";

export const POST = gestito(async () => {
  const s = await richiedeRuolo("ADMIN");
  return ok(await verificaCollegamentoRilievi(s));
});
