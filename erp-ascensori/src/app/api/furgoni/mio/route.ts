// „Il mio furgone“: бусът, чийто шофьор е служителят на акаунта. TECNICO+.

import { ok, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { furgoneMio } from "@/lib/furgone-db";

export const GET = gestito(async () => {
  const s = await richiedeRuolo("TECNICO");
  return ok(await furgoneMio(s));
});
