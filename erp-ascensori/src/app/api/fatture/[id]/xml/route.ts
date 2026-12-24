// FatturaPA XML за Sistema di Interscambio.
//
// Две различни неща зад един маршрут:
//   • `?controlla=1` → само проверка на реквизитите (какво липсва, на италиански);
//   • без параметър   → самият файл, ако документът е готов.
//
// Черновата НЕ се изнася: подаден в SDI документ вече е издаден и номерът му е
// изразходван (чл. 21, ал. 2 D.P.R. 633/1972). Излизането от чернова минава
// през прехода на състоянието, който пише в одита — не през бутон „изтегли".

import { gestito, errore, ok } from "@/lib/api";
import { NextResponse } from "next/server";
import { richiedeRuolo } from "@/lib/auth";
import { totaliSdi } from "@/lib/sdi/fatturapa";
import {
  generaFileSdi,
  verificaFileSdi,
  MSG_STORNATA,
} from "@/lib/sdi/esporta";
import { fromCents } from "@/lib/totals";

export const GET = gestito(async (req, ctx) => {
  const s = await richiedeRuolo("DIREZIONE");
  const { id } = await ctx.params;
  const v = await verificaFileSdi(s, id);
  if (!v) return errore(404, "Fattura non trovata");
  if (v.stornata) return errore(409, MSG_STORNATA);
  const { f, problemi, avvisi } = v;
  const t = totaliSdi(f);
  const soloControllo = new URL(req.url).searchParams.get("controlla") === "1";
  if (soloControllo)
    return ok({
      pronta: problemi.length === 0,
      problemi,
      avvisi,
      totali: {
        imponibile: fromCents(t.imponibile),
        imposta: fromCents(t.imposta),
        ritenuta: fromCents(t.ritenuta),
        totaleDocumento: fromCents(t.importoTotaleDocumento),
        daPagare: fromCents(t.importoPagamento),
      },
    });

  if (problemi.length)
    // 422: заявката е разбрана, документът просто още не е годен за подаване.
    return NextResponse.json(
      { error: "Fattura non pronta per lo SdI", problemi, avvisi },
      { status: 422 },
    );

  const { nomeFile, xml } = await generaFileSdi(s, id, f);
  return new NextResponse(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nomeFile}"`,
      "Cache-Control": "private, no-store",
    },
  });
});
