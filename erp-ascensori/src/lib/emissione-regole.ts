// Кога черновата НЕ се издава на пакет, освен реквизитите за SDI
// (docs/spec/canoni-istat.md, част 1) — ЧИСТО.

import { toCents } from "@/lib/totals";

export function motiviBloccanti(f: {
  totaleLordo: { toString(): string };
  condominioId: string | null;
  contratto: { condominioId: string | null } | null;
}): string[] {
  const motivi: string[] = [];
  if (toCents(f.totaleLordo.toString()) <= 0)
    motivi.push("Totale del documento pari a zero o negativo");
  // Черновите отпреди поправката на автоматизма: получател ставаше студиото.
  if (f.contratto?.condominioId && f.condominioId !== f.contratto.condominioId)
    motivi.push(
      "Il destinatario non è il condominio del contratto: la fattura andrebbe allo studio dell'amministratore",
    );
  return motivi;
}
