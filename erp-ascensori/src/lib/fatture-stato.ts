// Смяна на статус на фактура — ЕДНО място за единичния преход и за издаването
// на пакет (docs/spec/canoni-istat.md, част 1). Условният запис, събитието за
// webhook и одитът са в ПОДАДЕНАТА транзакция: преход без следа е невъзможен
// (правилото за STATE_CHANGE в CLAUDE.md; досега одитът се пишеше след нея).

import type { Prisma } from "@prisma/client";
import { ErroreHttp, type Sessione } from "@/lib/auth";
import { filtroTenant } from "@/lib/tenant";
import { scriviAudit } from "@/lib/audit";
import { emettiEvento } from "@/lib/webhook/emetti";
import { STATO_LABEL, etichetta } from "@/lib/enum-labels";
import {
  transizioneFatturaAmmessa,
  type StatoFattura,
} from "@/lib/regole-fiscali";

export async function cambiaStatoFattura(
  tx: Prisma.TransactionClient,
  s: Sessione,
  id: string,
  stato: StatoFattura,
  /** Общият номер на пакета, когато преходът е част от издаване на пакет. */
  lotto?: string,
) {
  // с филтъра по фирма — иначе познат UUID сменя статуса на ЧУЖД документ
  const prima = await tx.fattura.findFirst({
    where: { id, ...filtroTenant(s) },
  });
  if (!prima) throw new ErroreHttp(404, "Fattura non trovata");
  const da = prima.stato as StatoFattura;
  if (!transizioneFatturaAmmessa(da, stato))
    throw new ErroreHttp(
      409,
      `Transizione non ammessa: da «${etichetta(STATO_LABEL, da)}» a «${etichetta(STATO_LABEL, stato)}»`,
    );
  // условен запис — пази от състезание между две едновременни промени
  const upd = await tx.fattura.updateMany({
    where: { id, stato: da },
    data: { stato },
  });
  if (upd.count === 0)
    throw new ErroreHttp(
      409,
      "Stato modificato da un'altra operazione: riprovare",
    );
  const dopo = await tx.fattura.findUniqueOrThrow({ where: { id } });
  // Двете състояния, които интересуват външна счетоводна система: издадена и
  // платена. Останалите преходи са наша вътрешна кухня.
  if (stato === "EMESSA" || stato === "PAGATA")
    await emettiEvento(
      stato === "EMESSA" ? "fattura.emessa" : "fattura.pagata",
      {
        id,
        numero: dopo.numero,
        stato,
        totaleLordo: String(dopo.totaleLordo),
      },
      s.tenantId ?? null,
      tx,
    );
  await scriviAudit(
    {
      azione: "STATE_CHANGE",
      entita: "fatture",
      entitaId: id,
      dettagli: {
        valori: { stato: { da, a: stato } },
        ...(lotto ? { lotto } : {}),
      },
      utenteId: s.sub,
      tenantId: s.tenantId,
    },
    tx,
  );
  return dopo;
}
