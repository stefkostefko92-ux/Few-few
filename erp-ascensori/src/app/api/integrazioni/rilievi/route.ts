// Връзката с Rilievi Impianti (docs/spec/rilievi.md): стато — OPERATORE+ (за
// бутоните в импианта), префиксът на ключа — само ADMIN+; запис и махане на
// ключа — ADMIN+.

import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { LIVELLO } from "@/lib/roles";
import {
  rimuoviChiaveRilievi,
  salvaChiaveRilievi,
  statoRilievi,
} from "@/lib/rilievi-db";

const schema = z.object({ chiave: z.string().trim().min(1).max(200) });

export const GET = gestito(async () => {
  const s = await richiedeRuolo("OPERATORE");
  return ok(await statoRilievi(s, LIVELLO[s.ruolo] <= LIVELLO.ADMIN));
});

export const PUT = gestito(async (req) => {
  const s = await richiedeRuolo("ADMIN");
  const { chiave } = await corpoValidato(req, schema);
  return ok(await salvaChiaveRilievi(s, chiave));
});

export const DELETE = gestito(async () => {
  const s = await richiedeRuolo("ADMIN");
  return ok(await rimuoviChiaveRilievi(s));
});
