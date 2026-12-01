// Издаване на черновите на пакет (docs/spec/canoni-istat.md, част 1).
// DIREZIONE+, като единичния преход. До 200 на заявка, без повторения; всяка
// фактура — в своя транзакция (`emettiUna`), с общ номер на пакета в одита.

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ok, corpoValidato, gestito } from "@/lib/api";
import { richiedeRuolo } from "@/lib/auth";
import { emettiUna } from "@/lib/emissione-pacchetto";

const schema = z.object({ ids: z.array(z.string().uuid()).min(1).max(200) });

export const POST = gestito(async (req) => {
  const s = await richiedeRuolo("DIREZIONE");
  const { ids } = await corpoValidato(req, schema);
  const lotto = randomUUID();
  const emesse: string[] = [];
  const scartate: { numero: string; motivi: string[] }[] = [];
  const saltate: string[] = [];
  // Последователно: номерата и одитът по фирма се сериализират и без това, а
  // паралелни транзакции биха изяли пула за чужди заявки.
  for (const id of [...new Set(ids)]) {
    const r = await emettiUna(s, id, lotto);
    if (r.esito === "emessa") emesse.push(r.numero);
    else if (r.esito === "scartata")
      scartate.push({ numero: r.numero, motivi: r.motivi });
    else saltate.push(r.numero ?? id);
  }
  return ok({ lotto, emesse, scartate, saltate });
});
